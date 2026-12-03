/**
 * Phase 9A: RAG effectiveness experiment. For each manually defined question the SAME LLM answers twice
 * (without context / with project RAG context, reusing the Phase 4 retrieval + prompts). Measured: latency, token usage,
 * retrieved evidence, and factual coverage = share of manually defined expected facts found in the answer.
 * Coverage is a transparent normalised text match (a fact may list alternatives separated by "|"); it is not a semantic judge.
 */
const ApiError = require("../../utils/ApiError");
const llm = require("../llm/llm.service");
const rag = require("../rag/rag.service");
const evalSvc = require("../rag/evaluation.service");

const MAX_CASES = 5, MAX_FACTS = 10;
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9%.\s-]+/g, " ").replace(/\s+/g, " ").trim();
const r4 = (n) => Math.round(n * 10000) / 10000;

function validateDefinition(body) {
  const cases = body && body.cases;
  if (!Array.isArray(cases) || !cases.length || cases.length > MAX_CASES) throw ApiError.validation({ cases: [`Provide 1 to ${MAX_CASES} cases (keeps Groq usage small: 2 LLM calls per case)`] });
  return {
    topK: Number.isInteger(body.topK) && body.topK >= 1 && body.topK <= 10 ? body.topK : undefined,
    cases: cases.map((c, i) => {
      const q = typeof c?.question === "string" ? c.question.trim() : "";
      const facts = Array.isArray(c?.expectedFacts) ? c.expectedFacts.map((f) => (typeof f === "string" ? f.trim() : "")).filter(Boolean) : [];
      if (q.length < 5 || q.length > 500) throw ApiError.validation({ cases: [`Case ${i + 1}: question must be 5-500 characters`] });
      if (!facts.length || facts.length > MAX_FACTS || facts.some((f) => f.length > 200)) throw ApiError.validation({ cases: [`Case ${i + 1}: expectedFacts must list 1-${MAX_FACTS} facts (max 200 characters each)`] });
      return { question: q, expectedFacts: facts };
    }),
  };
}

function coverage(answer, facts) {
  const a = norm(answer || "");
  const perFact = facts.map((f) => ({ fact: f, found: f.split("|").map(norm).filter(Boolean).some((alt) => a.includes(alt)) }));
  const found = perFact.filter((x) => x.found).length;
  return { found, total: facts.length, coverage: r4(found / facts.length), perFact };
}

const side = (g) => ({ answer: g.answer, latencyMs: g.durationMs, usage: g.usage, model: g.model, provider: g.provider });

async function run(project, def) {
  llm.assertConfigured();
  const results = [];
  for (const c of def.cases) {
    const ctx = await rag.getGroundingContext(project, { query: c.question, topK: def.topK });
    const without = await evalSvc.generate(evalSvc.SYSTEM_BASE, `Question: ${c.question}`);
    const block = rag.renderKnowledgeBlock(ctx.items);
    const withCtx = await evalSvc.generate(evalSvc.SYSTEM_RAG, `${block ? `${block}\n\n` : ""}Question: ${c.question}`);
    const cw = coverage(without.answer, c.expectedFacts), cr = coverage(withCtx.answer, c.expectedFacts);
    results.push({
      question: c.question, expectedFacts: c.expectedFacts,
      retrieval: { status: ctx.status, timings: ctx.result.timings, evidence: ctx.items.map((i) => ({ documentId: i.documentId, documentTitle: i.documentTitle, chunkIndex: i.chunkIndex, score: i.score, excerpt: i.text.slice(0, 300) })) },
      withoutRag: { ...side(without), factualCoverage: cw },
      withRag: { ...side(withCtx), contextProvided: ctx.items.length > 0, factualCoverage: cr },
      coverageDifference: r4(cr.coverage - cw.coverage),
    });
  }
  const mean = (f) => r4(results.reduce((s, r) => s + f(r), 0) / results.length);
  return {
    results,
    aggregate: {
      cases: results.length,
      meanCoverageWithoutRag: mean((r) => r.withoutRag.factualCoverage.coverage),
      meanCoverageWithRag: mean((r) => r.withRag.factualCoverage.coverage),
      meanCoverageDifference: mean((r) => r.coverageDifference),
      meanLatencyMsWithoutRag: Math.round(mean((r) => r.withoutRag.latencyMs)),
      meanLatencyMsWithRag: Math.round(mean((r) => r.withRag.latencyMs)),
      casesWhereRagCoveredMore: results.filter((r) => r.coverageDifference > 0).length,
      casesWhereRagCoveredLess: results.filter((r) => r.coverageDifference < 0).length,
      note: "Descriptive results from this small manually defined set only; not a statistical claim.",
    },
  };
}

module.exports = { validateDefinition, run, coverage };
