/** Phase 9A: project-scoped research evaluation (experiment lifecycle, summary, export). Reuses Phase 4 RAG, Phase 5 traceability and ml-service reports. */
const ApiError = require("../../utils/ApiError");
const { parseObjectId } = require("../../utils/validators");
const { loadReadable, loadManageable } = require("../project.service");
const repo = require("./research.repository");
const ragExp = require("./rag-experiment");
const impactExp = require("./impact-experiment");
const mlReports = require("./ml-reports.service");

const KINDS = { rag: { type: "rag_effectiveness", mod: ragExp }, impact: { type: "change_impact", mod: impactExp } };
const kindOf = (k) => KINDS[k] || (() => { throw ApiError.notFound("Unknown experiment kind."); })();

const dto = (d, { full = true } = {}) => ({
  id: String(d._id), projectId: String(d.projectId), type: d.type, status: d.status, title: d.title, createdByName: d.createdByName,
  createdAt: d.createdAt, runAt: d.runAt || null, error: d.error || null, definition: d.definition, aggregate: d.aggregate || null,
  ...(full ? { results: d.results || null } : {}),
});

async function load(project, kind, id) {
  let oid;
  try { oid = parseObjectId(id); } catch { throw ApiError.notFound("Experiment not found."); }
  const doc = await repo.findById(oid);
  if (!doc || String(doc.projectId) !== String(project._id) || doc.type !== kindOf(kind).type) throw ApiError.notFound("Experiment not found.");
  return doc;
}

/** Records a PENDING experiment (nothing is measured until it is run). Owner/admin only because running costs LLM tokens. */
async function define(user, projectId, kind, body = {}) {
  const k = kindOf(kind);
  const project = await loadManageable(projectId, user);
  const definition = k.mod.validateDefinition(body);
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
  const doc = await repo.insert({ projectId: project._id, createdBy: user._id, createdByName: user.name, type: k.type, status: "pending", title, definition });
  if (body.run === true) return run(user, projectId, kind, String(doc._id));
  return dto(doc);
}

async function run(user, projectId, kind, id) {
  const k = kindOf(kind);
  const project = await loadManageable(projectId, user);
  const doc = await load(project, kind, id);
  if (doc.status === "completed") throw ApiError.conflict("This experiment is already completed; results are immutable. Define a new experiment to repeat it.");
  try {
    const out = kind === "impact" ? await k.mod.run(user, project, doc.definition) : await k.mod.run(project, doc.definition);
    return dto(await repo.update(doc._id, { status: "completed", results: out.results, aggregate: out.aggregate, runAt: new Date(), error: undefined }));
  } catch (e) {
    // Failure is recorded as failed (never partial or invented results) and can be re-run.
    const saved = await repo.update(doc._id, { status: "failed", runAt: new Date(), error: `${e.code || "ERROR"}: ${String(e.message).slice(0, 300)}` });
    if (e instanceof ApiError || e.code) throw e;
    return dto(saved);
  }
}

async function list(user, projectId, kind, { limit } = {}) {
  const k = kindOf(kind);
  const project = await loadReadable(projectId, user);
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  return { items: (await repo.listByProject(project._id, 100)).filter((d) => d.type === k.type).slice(0, n).map((d) => dto(d, { full: false })) };
}

async function get(user, projectId, kind, id) {
  const project = await loadReadable(projectId, user);
  return dto(await load(project, kind, id));
}

const METHODOLOGY = {
  mlExperiments: "Offline experiments run by ml-service/training scripts; this API only reads their JSON reports. Models are compared against a naive baseline (median / majority) on held-out data. Nothing is retrained or recomputed here.",
  ragEffectiveness: "Manually defined questions with expected facts. The same LLM (same prompt, temperature 0.2) answers each question without context and with project RAG context retrieved by the Phase 4 pipeline. Factual coverage = share of expected facts found in the answer (normalised text match). Latency and token usage are measured; retrieved evidence is stored.",
  changeImpact: "Manually defined changed requirements with ground-truth affected artifacts. LLM-only (candidate artifact list, no relationships) is compared with the rule-based Phase 5 traceability traversal. Precision, recall and F1 are computed on artifact keys against the ground truth; micro and macro averages are reported.",
};
const LIMITATIONS = [
  "Experiments use small, manually defined sets (max 5 cases each) to limit Groq usage; results are descriptive, not statistically significant.",
  "RAG factual coverage is a lexical match and can miss correct paraphrases.",
  "LLM output is non-deterministic; a repeated run may differ.",
  "Change-impact validity depends on the manually labelled ground truth and on the stored traceability graph.",
  "ML reports reflect the training-time datasets only (Deep-SE story points, NASA JM1); they are advisory and may not transfer to this project.",
];

async function summary(user, projectId) {
  const project = await loadReadable(projectId, user);
  const ml = (await mlReports.results(user, String(project._id))).items;
  const docs = await repo.listByProject(project._id, 100);
  const by = (type) => docs.filter((d) => d.type === type);
  const section = (type) => {
    const all = by(type);
    const completed = all.filter((d) => d.status === "completed");
    return { completed: completed.length, pending: all.filter((d) => d.status === "pending").length, failed: all.filter((d) => d.status === "failed").length, latestCompletedAggregate: completed[0]?.aggregate || null, latestCompletedId: completed[0] ? String(completed[0]._id) : null };
  };
  const rag = section("rag_effectiveness"), impact = section("change_impact");
  return {
    projectId: String(project._id),
    methodology: METHODOLOGY, limitations: LIMITATIONS,
    mlExperiments: ml.map((m) => ({ id: m.id, task: m.task, status: m.status, dataset: m.dataset?.name, selectedModel: m.selectedModel, testComparison: m.comparison?.testDelta || null })),
    ragEffectiveness: { ...rag, status: rag.completed ? "completed" : "pending (no experiment has been run yet)" },
    changeImpact: { ...impact, status: impact.completed ? "completed" : "pending (no experiment has been run yet)" },
    history: docs.map((d) => dto(d, { full: false })).map(({ id, type, status, title, createdAt, runAt, error }) => ({ id, type, status, title, createdAt, runAt, error })),
  };
}

const csvCell = (v) => {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" || typeof v === "boolean" ? String(v) : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const HEADER = ["section", "experiment_id", "status", "case", "method", "metric", "value"];

function flatten(prefix, obj, out) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(`${prefix}${k}.`, v, out);
    else if (typeof v === "number") out.push([`${prefix}${k}`, v]);
  }
}

async function exportAll(user, projectId, format = "json") {
  if (!["json", "csv"].includes(format)) throw ApiError.validation({ format: ["format must be json or csv"] });
  const project = await loadReadable(projectId, user);
  const s = await summary(user, String(project._id));
  const ml = (await mlReports.results(user, String(project._id))).items;
  const docs = (await repo.listByProject(project._id, 100)).reverse().map((d) => dto(d));
  if (format === "json") return { format, filename: `research-${project._id}.json`, contentType: "application/json", body: JSON.stringify({ exportedAt: new Date().toISOString(), summary: s, mlExperiments: ml, experiments: docs }, null, 2) };
  const rows = [];
  for (const m of ml) {
    if (m.status !== "completed") { rows.push(["ml", m.id, m.status, "", "", "", ""]); continue; }
    for (const r of m.comparison.rows) { const flat = []; flatten("", r.metrics, flat); for (const [metric, value] of flat) rows.push(["ml", m.id, "completed", r.split, `${r.role}:${r.model}`, metric, value]); }
  }
  for (const d of docs) {
    const sec = d.type === "rag_effectiveness" ? "rag" : "impact";
    if (d.status !== "completed") { rows.push([sec, d.id, d.status, "", "", "", ""]); continue; }
    (d.results || []).forEach((r, i) => {
      if (r.skipped) { rows.push([sec, d.id, "completed", i + 1, "", "skipped", r.reason]); return; }
      for (const m of sec === "rag" ? ["withoutRag", "withRag"] : ["llmOnly", "graphAssisted"]) {
        const flat = [];
        if (sec === "rag") { flat.push(["factual_coverage", r[m].factualCoverage.coverage], ["latency_ms", r[m].latencyMs]); } else flatten("", { precision: r[m].metrics.precision, recall: r[m].metrics.recall, f1: r[m].metrics.f1 }, flat);
        for (const [metric, value] of flat) rows.push([sec, d.id, "completed", i + 1, m, metric, value]);
      }
    });
    const flat = []; flatten("", d.aggregate, flat);
    for (const [metric, value] of flat) rows.push([sec, d.id, "completed", "aggregate", "", metric, value]);
  }
  const body = [HEADER, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
  return { format, filename: `research-${project._id}.csv`, contentType: "text/csv; charset=utf-8", body };
}

module.exports = { define, run, list, get, summary, exportAll };
