/**
 * Phase 7A.1 - read-only Software Testing view. Reuses the Testing Agent's stored `test_suite` artifacts,
 * the requirements store and the Phase 5B.3 consistency analysis. Nothing is generated, executed or modified.
 * Generated cases are NOT executed tests: status is always "not_executed" and measured code coverage is always null.
 */
const ApiError = require("../../utils/ApiError");
const repos = require("../agents/repositories");
const { loadReadable } = require("../project.service");
const { toArtifactSummaryDTO } = require("../agents/specialized/artifact.serializers");

const TEST_TYPES = ["functional", "unit", "integration", "edge_case", "negative", "security", "performance", "other"];
const PRIORITIES = ["high", "medium", "low"];
const UPSTREAM = ["requirements", "architecture", "source_code"];
const NOT_EXECUTED_NOTE = "Generated test cases have not been executed by AI-Forge. No pass/fail results or measured code coverage exist.";

const reqItems = (content) => [...(content?.functionalRequirements || []), ...(content?.nonFunctionalRequirements || [])].filter((r) => r && r.id);

/** Requirements the tests should cover: the approved set if any, otherwise the latest draft. */
async function loadRequirements(pid) {
  const [approved, latest] = await Promise.all([repos.requirements.latestApproved(pid), repos.requirements.latest(pid)]);
  const doc = approved || latest;
  return { doc, approvedVersion: approved ? approved.version : null, items: doc ? reqItems(doc.content) : [] };
}

async function loadSuite(pid) {
  const [latest, approved, versions] = await Promise.all([repos.artifacts.latest(pid, "test_suite"), repos.artifacts.latestApproved(pid, "test_suite"), repos.artifacts.listSummaries(pid, "test_suite")]);
  return { latest, approved, versions };
}

/** Execution is server-controlled: only an explicit executed status with a results array counts; otherwise not executed. */
function executionOf(content) {
  const e = content?.execution;
  const executed = !!e && e.status !== "not_executed" && Array.isArray(e.results);
  return { executed, status: executed ? String(e.status) : "not_executed", results: executed ? e.results : [], note: executed ? e.note || "" : NOT_EXECUTED_NOTE };
}
function caseStatus(exec, c) {
  if (!exec.executed) return "not_executed";
  const r = exec.results.find((x) => x && x.caseId === c.id);
  return r && ["passed", "failed", "skipped"].includes(r.status) ? r.status : "not_executed";
}

const toCase = (c, exec) => ({
  id: c.id, title: c.title, type: c.type, priority: c.priority, description: c.description || "",
  preconditions: c.preconditions || [], steps: c.steps || [], expected: c.expected,
  requirementIds: c.requirementIds || [], codeFilePaths: c.codeFilePaths || [], testFilePath: c.testFilePath || null,
  automated: !!c.automated, executionStatus: caseStatus(exec, c),
});

const countBy = (arr, keyFn, keys = []) => {
  const o = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const x of arr) o[keyFn(x)] = (o[keyFn(x)] || 0) + 1;
  return o;
};

function computeTraceability(cases, reqs) {
  const known = new Map(reqs.map((r) => [r.id, r]));
  const byReq = new Map(reqs.map((r) => [r.id, []]));
  const unknown = new Set();
  for (const c of cases) for (const id of c.requirementIds) (byReq.has(id) ? byReq.get(id).push(c.id) : unknown.add(id));
  const links = [...byReq].map(([id, tests]) => ({ requirementId: id, title: known.get(id).title || "", testCaseIds: tests }));
  const uncovered = links.filter((l) => !l.testCaseIds.length).map((l) => ({ requirementId: l.requirementId, title: l.title }));
  const total = reqs.length;
  return {
    requirementLinks: links,
    testCasesWithoutRequirement: cases.filter((c) => !c.requirementIds.length).map((c) => c.id),
    unknownRequirementIds: [...unknown],
    requirementsWithoutTests: uncovered,
    coverage: { requirementsInScope: total, requirementsCovered: total - uncovered.length, percentage: total ? Math.round(((total - uncovered.length) / total) * 1000) / 10 : null, basis: "requirement links of generated test cases (not code coverage)" },
  };
}

async function staleness(pid, suite, reqApprovedVersion) {
  if (!suite) return [];
  const approved = await repos.artifacts.approvedPerType(pid);
  const cur = Object.fromEntries(approved.map((d) => [d.type, d.version]));
  if (reqApprovedVersion) cur.requirements = reqApprovedVersion;
  return (suite.references || []).filter((r) => cur[r.artifactType] && cur[r.artifactType] > r.version).map((r) => ({ artifactType: r.artifactType, usedVersion: r.version, currentApprovedVersion: cur[r.artifactType] }));
}

/** Reuses the existing consistency analysis; only test-related findings are returned. Failure never breaks the endpoint. */
async function consistencyFindings(user, projectId) {
  try {
    const r = await require("../traceability/trace.consistency").analyze(user, projectId);
    const rel = (f) => f.type === "requirement_without_test" || f.artifact?.artifactType === "test_suite";
    return { available: true, findings: r.findings.filter(rel) };
  } catch (e) {
    return { available: false, findings: [] };
  }
}

async function build(user, projectId) {
  const project = await loadReadable(projectId, user);
  const pid = project._id;
  const [req, { latest, approved, versions }] = await Promise.all([loadRequirements(pid), loadSuite(pid)]);
  const content = latest?.content || null;
  const exec = executionOf(content);
  const cases = (content?.cases || []).map((c) => toCase(c, exec));
  const [stale, src, arch] = await Promise.all([staleness(pid, latest, req.approvedVersion), repos.artifacts.latest(pid, "source_code"), repos.artifacts.latest(pid, "architecture")]);
  return { project, pid, req, latest, approved, versions, content, exec, cases, stale, upstreamPresent: { requirements: !!req.doc, architecture: !!arch, source_code: !!src } };
}

/** GET /projects/:id/testing - artifacts, versions, summary counts, coverage, missing and stale. */
async function overview(user, projectId) {
  const b = await build(user, projectId);
  const trace = computeTraceability(b.cases, b.req.items);
  const missing = [];
  if (!b.latest) missing.push({ type: "test_suite", reason: "No test suite has been generated yet. Run the Testing Agent." });
  else if (!b.approved) missing.push({ type: "test_suite", reason: "The latest test suite has not been approved." });
  for (const t of UPSTREAM) if (!b.upstreamPresent[t]) missing.push({ type: t, reason: `No ${t} artifact exists; tests may lack their input.` });
  const stale = b.stale.length > 0;
  return {
    projectId: String(b.pid),
    latest: b.latest ? { ...toArtifactSummaryDTO(b.latest), counts: { cases: b.cases.length, testFiles: (b.content.files || []).length } } : null,
    approvedVersion: b.approved ? b.approved.version : null,
    versions: b.versions.map(toArtifactSummaryDTO),
    summary: {
      totalTestCases: b.cases.length,
      byCategory: countBy(b.cases, (c) => c.type, TEST_TYPES),
      byPriority: countBy(b.cases, (c) => c.priority, PRIORITIES),
      byExecutionStatus: countBy(b.cases, (c) => c.executionStatus, ["not_executed", "passed", "failed", "skipped"]),
    },
    execution: { status: b.exec.status, executedTests: b.cases.filter((c) => c.executionStatus !== "not_executed").length, note: b.exec.note },
    measuredCodeCoverage: null,
    requirementCoverage: trace.coverage,
    missingArtifacts: missing,
    stale: { isStale: stale, reasons: b.stale },
    consistency: await consistencyFindings(user, projectId),
  };
}

/** GET /projects/:id/testing/cases?type=&priority=&requirementId= */
async function listCases(user, projectId, q = {}) {
  const b = await build(user, projectId);
  for (const [k, allowed] of [["type", TEST_TYPES], ["priority", PRIORITIES]]) if (q[k] !== undefined && !allowed.includes(q[k])) throw ApiError.validation({ [k]: [`${k} must be one of ${allowed.join(", ")}`] });
  const items = b.cases.filter((c) => (!q.type || c.type === q.type) && (!q.priority || c.priority === q.priority) && (!q.requirementId || c.requirementIds.includes(String(q.requirementId))));
  return { projectId: String(b.pid), version: b.latest ? b.latest.version : null, status: b.latest ? b.latest.status : null, generatedNotExecuted: !b.exec.executed, execution: { status: b.exec.status, note: b.exec.note }, total: items.length, cases: items };
}

/** GET /projects/:id/testing/traceability */
async function traceability(user, projectId) {
  const b = await build(user, projectId);
  return { projectId: String(b.pid), testSuiteVersion: b.latest ? b.latest.version : null, requirementsVersion: b.req.doc ? b.req.doc.version : null, requirementsApproved: b.req.approvedVersion !== null, ...computeTraceability(b.cases, b.req.items) };
}

module.exports = { overview, listCases, traceability, computeTraceability };
