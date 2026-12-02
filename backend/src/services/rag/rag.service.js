/**
 * Reusable RAG service for agents and the UI.
 *
 *   retrieveForUser(user, projectId, query, opts)   verifies project access, retrieves, returns results + bounded context
 *   getGroundingContext(project, opts)              for code that already holds an authorised project (agents)
 *   renderKnowledgeBlock(items)                     prompt text that labels retrieved passages as untrusted data
 *
 * Future agents (planning, architecture, code generation, testing, security, documentation, DevOps) only need:
 *   const g = await ragService.getGroundingContext(ctx.projectDoc, { query });
 *   prompt += ragService.renderKnowledgeBlock(g.items);   // and store g.trace in the execution output
 */
const rag = require("../../config/rag.config");
const { loadReadable } = require("../project.service");
const { search } = require("./retrieval.service");
const { sanitizeChunkText, renderKnowledgeBlock } = require("./prompt-guard");

const excerpt = (t, n = 240) => (t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t);

/**
 * Turns ranked results into prompt items, bounded by maxContextChars. Only passages at or above the relevance threshold
 * are used; text is sanitised against embedded instructions. Returns { items, usedChars, truncated }.
 */
function assembleContext(results, { maxChars = rag.maxContextChars } = {}) {
  const items = [];
  let used = 0;
  let truncated = false;
  for (const r of results) {
    if (!r.aboveThreshold) continue;
    const { text, flagged } = sanitizeChunkText(r.text);
    const page = r.pageStart ? `, page ${r.pageStart}` : "";
    const source = `${r.documentTitle}${page}, section ${r.chunkIndex + 1}, relevance ${r.score.toFixed(2)}`;
    const room = maxChars - used - source.length - 12;
    if (room < 150 && items.length) {
      truncated = true;
      break;
    }
    let body = text;
    let cut = false;
    if (body.length > room) {
      body = `${body.slice(0, Math.max(room, 0)).replace(/\s+\S*$/, "")}…`;
      cut = true;
      truncated = true;
    }
    items.push({ source, text: body, documentId: r.documentId, documentTitle: r.documentTitle, chunkIndex: r.chunkIndex, pageStart: r.pageStart, score: r.score, flagged: flagged || r.flagged, truncated: cut, chunkId: r.chunkId });
    used += source.length + body.length + 12;
    if (cut) break;
  }
  return { items, usedChars: used, truncated };
}

/** Compact, storable description of a retrieval (kept in AgentExecution.output.knowledge and evaluation records). */
function buildTrace({ result, context, status, message, ms }) {
  const usedIds = new Set((context ? context.items : []).map((i) => i.chunkId));
  return {
    status, // "used" | "empty_knowledge_base" | "low_relevance" | "error" | "disabled"
    message: message || result?.message || null,
    query: result ? result.query.slice(0, 300) : null,
    mode: result?.mode || null,
    embeddingModel: result?.embeddingModel || null,
    topK: result?.topK ?? null,
    minScore: result?.minScore ?? null,
    maxContextChars: rag.maxContextChars,
    usedChunks: context ? context.items.length : 0,
    usedChars: context ? context.usedChars : 0,
    contextTruncated: context ? context.truncated : false,
    retrievalMs: ms ?? null,
    sources: (result ? result.results : []).map((r) => ({
      documentId: r.documentId,
      documentTitle: r.documentTitle,
      chunkIndex: r.chunkIndex,
      pageStart: r.pageStart,
      score: r.score,
      used: usedIds.has(r.chunkId),
      flagged: r.flagged,
      excerpt: excerpt(r.text),
    })),
  };
}

/** For code that already holds an authorised project document. Throws on embedding/DB failure; callers decide whether that is fatal. */
async function getGroundingContext(project, opts) {
  const started = Date.now();
  const result = await search(project._id, opts);
  const context = assembleContext(result.results, { maxChars: opts.maxContextChars });
  const status = result.status === "ok" && context.items.length ? "used" : result.status === "ok" ? "low_relevance" : result.status;
  return { status, items: context.items, result, trace: buildTrace({ result, context, status, ms: Date.now() - started }) };
}

/** Verifies that `user` may read the project, then retrieves. */
async function retrieveForUser(user, projectId, query, opts = {}) {
  const project = await loadReadable(projectId, user);
  return getGroundingContext(project, { ...opts, query });
}

module.exports = { getGroundingContext, retrieveForUser, assembleContext, buildTrace, renderKnowledgeBlock };
