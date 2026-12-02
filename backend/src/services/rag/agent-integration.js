/**
 * Connects the knowledge base to the existing agent framework WITHOUT modifying the framework.
 * It registers a knowledge provider through the Phase 3A seam (`registerKnowledgeProvider` in agents/context.service.js);
 * every agent whose prompt renders `ctx.knowledge` then receives retrieved project passages.
 *
 * The provider never fails an agent run: with an empty knowledge base, low relevance, a disabled feature or an
 * unavailable embedding model the run simply continues without project knowledge, and the reason is recorded in a trace.
 *
 * The trace is kept in a WeakMap keyed by the run's `input` object (the same object reaches both the provider and the
 * agent), and agents persist it with takeTrace(ctx.input) into execution.output.knowledge.
 */
const rag = require("../../config/rag.config");
const { registerKnowledgeProvider } = require("../agents/context.service");
const { getGroundingContext, buildTrace } = require("./rag.service");

const traces = new WeakMap();

function buildAgentQuery(project, input = {}) {
  return [project.name, input.description || project.description, input.additionalInput]
    .filter((s) => typeof s === "string" && s.trim())
    .join(". ")
    .replace(/\s+/g, " ")
    .slice(0, 1500);
}

async function knowledgeProvider({ project, input }) {
  const remember = (trace) => {
    if (input && typeof input === "object") traces.set(input, trace);
  };
  if (!rag.agentsUseKnowledge) {
    remember(buildTrace({ status: "disabled", message: "Knowledge retrieval for agents is disabled (RAG_AGENTS_ENABLED=false)." }));
    return [];
  }
  const query = buildAgentQuery(project, input);
  if (query.length < 2) return [];
  try {
    const g = await getGroundingContext(project, { query });
    remember(g.trace);
    return g.items.map(({ source, text, documentId, documentTitle, chunkIndex, score }) => ({ source, text, documentId, documentTitle, chunkIndex, score }));
  } catch (error) {
    console.error("[rag] retrieval failed; continuing without project knowledge:", error.message);
    remember(buildTrace({ status: "error", message: `Project knowledge could not be retrieved: ${String(error.message).slice(0, 200)}` }));
    return [];
  }
}

let registered = false;
function register() {
  if (registered) return;
  registered = true;
  registerKnowledgeProvider(knowledgeProvider);
}

/** Returns (and forgets) the retrieval trace recorded for this run input, or null. */
function takeTrace(input) {
  if (!input || typeof input !== "object") return null;
  const t = traces.get(input) || null;
  traces.delete(input);
  return t;
}

register();

module.exports = { takeTrace, knowledgeProvider, buildAgentQuery, register };
