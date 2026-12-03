// Phase 7A.1 tests: read-only software testing view (real Express app/auth; in-memory repos + trace store; no MongoDB/network).
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/app");
const repositories = require("../src/services/agents/repositories");
const store = require("../src/services/traceability/trace.store");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { createMemoryTraceStore } = require("./helpers/memory-trace-store");
const { installStubs, makeUser, makeProject, tokenFor } = require("./helpers/fixtures");

const owner = makeUser("Owner"), member = makeUser("Member"), stranger = makeUser("Stranger");
let project, other, server, base, pid, repos;
before(async () => { server = createApp().listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());

const reqContent = (ids) => ({ functionalRequirements: ids.filter((i) => i.startsWith("FR")).map((id) => ({ id, title: `T ${id}` })), nonFunctionalRequirements: ids.filter((i) => i.startsWith("NFR")).map((id) => ({ id, title: `T ${id}` })) });
const tc = (id, type, requirementIds, priority = "high") => ({ id, title: id, type, priority, expected: "ok", requirementIds, steps: [], preconditions: [] });
const addReq = (p, version, ids, status = "approved") => repos.requirements.insert({ projectId: p, version, status, content: reqContent(ids), contentHash: "h" + version });
const addArt = (p, type, version, content, extra = {}) => repos.artifacts.insert({ projectId: p, type, version, status: "approved", content, contentHash: "h" + type + version, references: [], links: [], ...extra });
const suite = (cases, execution) => ({ summary: "s", strategy: "s", files: [], cases, execution: execution || { status: "not_executed", results: null, note: "n" } });

beforeEach(() => {
  repos = createMemoryRepos(); repositories.__use(repos); store.__use(createMemoryTraceStore());
  project = makeProject(owner, { memberIds: [member._id] }); other = makeProject(stranger); pid = String(project._id);
  installStubs({ users: [owner, member, stranger], projects: [project, other] });
});

async function http(path, { user = owner } = {}) {
  const res = await fetch(base + path, { headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {} });
  return { status: res.status, json: await res.json() };
}
const U = (s = "") => `/projects/${pid}/testing${s}`;

test("empty project: no fabricated data, missing artifacts reported", async () => {
  const r = await http(U());
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.equal(d.latest, null); assert.equal(d.summary.totalTestCases, 0);
  assert.equal(d.requirementCoverage.percentage, null); assert.equal(d.measuredCodeCoverage, null);
  assert.equal(d.execution.status, "not_executed");
  assert.deepEqual(d.missingArtifacts.map((m) => m.type), ["test_suite", "requirements", "architecture", "source_code"]);
});

test("generated cases, categories, never-executed status, coverage and uncovered requirements", async () => {
  await addReq(pid, 1, ["FR-1", "FR-2", "NFR-1", "FR-3"]);
  await addArt(pid, "test_suite", 1, suite([tc("TC-1", "unit", ["FR-1"]), tc("TC-2", "negative", ["FR-1", "NFR-1"], "low"), tc("TC-3", "unit", ["FR-99"]), tc("TC-4", "unit", [])]));
  const d = (await http(U())).json.data;
  assert.equal(d.summary.totalTestCases, 4);
  assert.equal(d.summary.byCategory.unit, 3); assert.equal(d.summary.byCategory.negative, 1); assert.equal(d.summary.byCategory.functional, 0);
  assert.deepEqual(d.summary.byExecutionStatus, { not_executed: 4, passed: 0, failed: 0, skipped: 0 });
  assert.equal(d.execution.executedTests, 0); assert.equal(d.measuredCodeCoverage, null);
  assert.equal(d.requirementCoverage.requirementsCovered, 2); assert.equal(d.requirementCoverage.requirementsInScope, 4); assert.equal(d.requirementCoverage.percentage, 50);
  assert.equal(d.versions.length, 1);

  const c = (await http(U("/cases?type=negative"))).json.data;
  assert.equal(c.total, 1); assert.equal(c.cases[0].expected, "ok"); assert.equal(c.cases[0].priority, "low"); assert.equal(c.cases[0].executionStatus, "not_executed"); assert.equal(c.generatedNotExecuted, true);
  assert.equal((await http(U("/cases?requirementId=FR-1"))).json.data.total, 2);
  assert.equal((await http(U("/cases?type=bogus"))).status, 422);

  const t = (await http(U("/traceability"))).json.data;
  assert.deepEqual(t.requirementsWithoutTests.map((x) => x.requirementId).sort(), ["FR-2", "FR-3"]);
  assert.deepEqual(t.testCasesWithoutRequirement, ["TC-4"]); assert.deepEqual(t.unknownRequirementIds, ["FR-99"]);
  assert.deepEqual(t.requirementLinks.find((l) => l.requirementId === "FR-1").testCaseIds, ["TC-1", "TC-2"]);
});

test("a fabricated pass in stored content is ignored unless a real results array names the case", async () => {
  await addReq(pid, 1, ["FR-1"]);
  await addArt(pid, "test_suite", 1, suite([tc("TC-1", "unit", ["FR-1"]), tc("TC-2", "unit", ["FR-1"]), tc("TC-3", "unit", ["FR-1"])], { status: "passed", results: null }));
  assert.equal((await http(U())).json.data.summary.byExecutionStatus.passed, 0);
  repos._data.arts.length = 0;
  await addArt(pid, "test_suite", 1, suite([tc("TC-1", "unit", ["FR-1"]), tc("TC-2", "unit", ["FR-1"]), tc("TC-3", "unit", ["FR-1"])], { status: "executed", results: [{ caseId: "TC-1", status: "passed" }, { caseId: "TC-2", status: "weird" }] }));
  const s = (await http(U())).json.data.summary.byExecutionStatus;
  assert.deepEqual([s.passed, s.not_executed], [1, 2]);
});

test("stale test suite and unapproved suite are identified", async () => {
  await addReq(pid, 1, ["FR-1"]); await addReq(pid, 2, ["FR-1"]);
  await addArt(pid, "test_suite", 1, suite([tc("TC-1", "unit", ["FR-1"])]), { status: "draft", references: [{ kind: "requirements", artifactType: "requirements", artifactId: "x", version: 1, itemIds: [] }] });
  const d = (await http(U())).json.data;
  assert.equal(d.stale.isStale, true); assert.deepEqual(d.stale.reasons, [{ artifactType: "requirements", usedVersion: 1, currentApprovedVersion: 2 }]);
  assert.equal(d.approvedVersion, null);
  assert.ok(d.missingArtifacts.some((m) => m.type === "test_suite" && /not been approved/.test(m.reason)));
  assert.equal(d.consistency.available, true);
});

test("auth and project isolation", async () => {
  await addReq(pid, 1, ["FR-1"]);
  assert.equal((await http(U(), { user: null })).status, 401);
  assert.equal((await http(U(), { user: stranger })).status, 403);
  assert.equal((await http(U("/cases"), { user: stranger })).status, 403);
  assert.equal((await http(U("/traceability"), { user: stranger })).status, 403);
  assert.equal((await http(U(), { user: member })).status, 200);
  assert.equal((await http(`/projects/${other._id}/testing`)).status, 403);
});
