/**
 * Phase 9A: change-impact experiment. Same manually defined change, two predictors, scored against manually defined ground truth:
 *  - llm_only: the LLM sees the project description and a candidate artifact list (ids + titles, NO relationships) and picks affected ones.
 *  - graph_assisted: the existing Phase 5B.2 rule-based traceability traversal (what-if), no LLM.
 * Precision/recall/F1 are computed over artifact entity keys (e.g. "planning:T-1"). Hallucinated ids count as false positives.
 */
const ApiError = require("../../utils/ApiError");
const llm = require("../llm/llm.service");
const store = require("../traceability/trace.store");
const G = require("../traceability/trace.graph");
const changeImpact = require("../traceability/trace.change-impact");

const MAX_CASES = 5, MAX_TRUTH = 40, MAX_CANDIDATES = 120;
const KEY_RE = /^[A-Za-z_]+:[^\s]{1,120}$/;
const r4 = (n) => Math.round(n * 10000) / 10000;

function validateDefinition(body) {
  const cases = body && body.cases;
  if (!Array.isArray(cases) || !cases.length || cases.length > MAX_CASES) throw ApiError.validation({ cases: [`Provide 1 to ${MAX_CASES} cases (1 LLM call per case)`] });
  return {
    cases: cases.map((c, i) => {
      const id = typeof c?.requirementId === "string" ? c.requirementId.trim() : "";
      const changeType = c?.changeType === undefined ? "modified" : c.changeType;
      const truth = Array.isArray(c?.groundTruth) ? [...new Set(c.groundTruth.map((x) => (typeof x === "string" ? x.trim() : "")))] : [];
      if (!/^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,6}$/.test(id)) throw ApiError.validation({ cases: [`Case ${i + 1}: requirementId like FR-001 is required`] });
      if (!["modified", "removed"].includes(changeType)) throw ApiError.validation({ cases: [`Case ${i + 1}: changeType must be modified or removed`] });
      if (!truth.length || truth.length > MAX_TRUTH || truth.some((t) => !KEY_RE.test(t))) throw ApiError.validation({ cases: [`Case ${i + 1}: groundTruth must list 1-${MAX_TRUTH} artifact keys such as "planning:T-1" or "source_code:src/a.js"`] });
      const description = typeof c.changeDescription === "string" ? c.changeDescription.trim().slice(0, 500) : "";
      return { requirementId: id, changeType, groundTruth: truth, changeDescription: description };
    }),
  };
}

function score(predicted, truth) {
  const p = new Set(predicted), t = new Set(truth);
  const tp = [...p].filter((x) => t.has(x)).length;
  const fp = p.size - tp, fn = t.size - tp;
  const precision = p.size ? tp / p.size : 0, recall = t.size ? tp / t.size : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { predictedCount: p.size, truePositives: tp, falsePositives: fp, falseNegatives: fn, precision: r4(precision), recall: r4(recall), f1: r4(f1), missed: [...t].filter((x) => !p.has(x)), spurious: [...p].filter((x) => !t.has(x)) };
}

const SYSTEM = 'You are a software-engineering assistant doing change-impact analysis. Given a changed requirement and a list of project artifacts, return the artifacts you believe are affected. Respond with ONE JSON object: {"affected": ["<artifact key>", ...]} using only keys from the list. No other text.';

async function llmOnly(project, c, candidates) {
  const started = Date.now();
  const list = candidates.map((n) => `${n.entityKey} | ${n.nodeType} | ${String(n.title || "").slice(0, 80)}`).join("\n");
  const user = `Project: ${project.name}\n${String(project.description || "").slice(0, 400)}\n\nChange: requirement ${c.requirementId} was ${c.changeType}.${c.changeDescription ? ` Details: ${c.changeDescription}` : ""}\n\nArtifacts (key | type | title):\n${list}`;
  const { data, meta } = await llm.generateJson({
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
    validate: (p) => (p && Array.isArray(p.affected) && p.affected.every((x) => typeof x === "string") ? { ok: true, value: [...new Set(p.affected.map((x) => x.trim()))] } : { ok: false, errors: ['"affected" must be a list of strings'] }),
    maxTokens: 1500, temperature: 0,
  });
  return { predicted: data, latencyMs: Date.now() - started, usage: meta.usage || null, model: meta.model, provider: meta.provider, candidateCount: candidates.length };
}

async function graphAssisted(user, project, c) {
  const started = Date.now();
  const r = await changeImpact.whatIf(user, String(project._id), { requirementIds: [c.requirementId], changeType: c.changeType, scope: "current" });
  if (r.notFound.length) return { notFound: true };
  return { predicted: r.affectedArtifacts.map((a) => a.entityKey), latencyMs: Date.now() - started, usedLlm: false, severity: r.summary.severity };
}

async function run(user, project, def) {
  llm.assertConfigured();
  const pid = String(project._id);
  const [nodes, edges] = await Promise.all([store.nodes.listByProject(pid), store.edges.listByProject(pid)]);
  const current = G.buildScope(nodes, edges, "current").nodes;
  const results = [];
  for (const c of def.cases) {
    const reqKey = `requirements:${c.requirementId}`;
    const universe = current.filter((n) => n.entityKey !== reqKey);
    const candidates = universe.slice(0, MAX_CANDIDATES);
    const inGraph = new Set(current.map((n) => n.entityKey));
    const base = { requirementId: c.requirementId, changeType: c.changeType, groundTruth: c.groundTruth, groundTruthNotInGraph: c.groundTruth.filter((t) => !inGraph.has(t)), candidateTruncated: universe.length > candidates.length };
    const graph = await graphAssisted(user, project, c);
    if (graph.notFound) { results.push({ ...base, skipped: true, reason: "Requirement not found in the traceability graph; not scored." }); continue; }
    const l = await llmOnly(project, c, candidates);
    const known = new Set(universe.map((n) => n.entityKey));
    results.push({
      ...base,
      llmOnly: { ...l, unknownKeysReturned: l.predicted.filter((k) => !known.has(k)), metrics: score(l.predicted, c.groundTruth) },
      graphAssisted: { ...graph, metrics: score(graph.predicted, c.groundTruth) },
    });
  }
  const scored = results.filter((r) => !r.skipped);
  const agg = (key) => {
    const m = scored.map((r) => r[key].metrics);
    const tp = m.reduce((s, x) => s + x.truePositives, 0), fp = m.reduce((s, x) => s + x.falsePositives, 0), fn = m.reduce((s, x) => s + x.falseNegatives, 0);
    const P = tp + fp ? tp / (tp + fp) : 0, R = tp + fn ? tp / (tp + fn) : 0;
    const mean = (f) => (m.length ? r4(m.reduce((s, x) => s + x[f], 0) / m.length) : null);
    return { micro: { precision: r4(P), recall: r4(R), f1: r4(P + R ? (2 * P * R) / (P + R) : 0) }, macro: { precision: mean("precision"), recall: mean("recall"), f1: mean("f1") } };
  };
  if (!scored.length) throw ApiError.validation({ cases: ["No case could be scored: none of the requirements exist in the traceability graph."] });
  return { results, aggregate: { casesScored: scored.length, casesSkipped: results.length - scored.length, llmOnly: agg("llmOnly"), graphAssisted: agg("graphAssisted"), note: "Computed on this small manually labelled set only; ground truth quality determines validity." } };
}

module.exports = { validateDefinition, run, score };
