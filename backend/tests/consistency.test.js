// Phase 5B.3 tests: cross-SDLC consistency monitoring (real Express app/auth; in-memory repos + trace store; no MongoDB/network).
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
let project, ts, server, base, pid;
before(async () => { server = createApp().listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());

const ART = { requirement: "requirements", task: "planning", source_file: "source_code", test_case: "test_suite", component: "architecture" };
const node = (nodeType, itemId, version) => ({ nodeKey: `${ART[nodeType]}:${itemId}@v${version}`, entityKey: `${ART[nodeType]}:${itemId}`, itemId, nodeType, artifactType: ART[nodeType], version, status: "approved", phase: "x", phaseName: "", title: itemId, attributes: {} });
let n = 0;
const edge = (s, type, t) => ({ edgeKey: `e${++n}`, sourceKey: s.nodeKey, targetKey: typeof t === "string" ? t : t.nodeKey, sourceEntityKey: s.entityKey, targetEntityKey: typeof t === "string" ? t.split("@")[0] : t.entityKey, type, origin: "explicit", inferenceRule: "", sourceArtifactType: s.artifactType, sourceVersion: s.version, targetArtifactType: "x", targetVersion: typeof t === "string" ? Number(t.split("@v")[1]) : t.version, provenance: {}, evidence: { field: "requirementIds" } });

beforeEach(async () => {
  ts = createMemoryTraceStore();
  repositories.__use(createMemoryRepos()); store.__use(ts);
  project = makeProject(owner, { memberIds: [member._id] }); pid = String(project._id);
  installStubs({ users: [owner, member, stranger], projects: [project, makeProject(stranger)] });
  const r1 = node("requirement", "FR-001", 1), r1b = node("requirement", "FR-001", 2), r2 = node("requirement", "FR-002", 1), r3b = node("requirement", "FR-003", 2);
  const t1 = node("task", "T-1", 1), f1 = node("source_file", "a.js", 1), tc1 = node("test_case", "TC-1", 1), orphan = node("component", "CMP-9", 1);
  const ca = node("component", "CMP-A", 1), cb = node("component", "CMP-B", 1);
  await ts.nodes.upsertMany(pid, [r1, r1b, r2, r3b, t1, f1, tc1, orphan, ca, cb]);
  await ts.edges.upsertMany(pid, [
    edge(t1, "IMPLEMENTS", "requirements:FR-001@v1"),   // stale (FR-001 now v2)
    edge(t1, "IMPLEMENTS", "requirements:FR-002@v1"),   // removed requirement (not in v2)
    edge(t1, "IMPLEMENTS", "requirements:FR-099@v1"),   // unknown requirement
    edge(f1, "IMPLEMENTS", "planning:T-1@v9"),          // invalid reference (no such node)
    edge(f1, "IMPLEMENTS", "requirements:FR-001@v2"),
    edge(tc1, "VALIDATES", "requirements:FR-001@v2"),
    edge(ca, "DEPENDS_ON", cb), edge(cb, "DEPENDS_ON", ca), // cycle
  ]);
});

async function http(path, { user = owner, method = "GET" } = {}) {
  const res = await fetch(base + path, { method, headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {} });
  return { status: res.status, json: await res.json() };
}
const URL_ = () => `/projects/${project._id}/traceability/consistency`;
const of = (d, type) => d.findings.filter((f) => f.type === type);

test("consistency: detects all finding types with evidence, severity and corrective action", async () => {
  const r = await http(URL_());
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  const stale = of(d, "stale_downstream_artifact");
  assert.equal(stale.length, 1);
  assert.equal(stale[0].artifact.itemId, "T-1"); assert.equal(stale[0].evidence.referencedVersion, 1); assert.equal(stale[0].evidence.latestUpstreamVersion, 2);
  assert.equal(stale[0].severity, "high"); assert.equal(stale[0].classification, "confirmed_inconsistency");
  assert.ok(stale[0].recommendedAction);
  assert.equal(of(d, "reference_to_removed_requirement")[0].evidence.referenced, "requirements:FR-002");
  assert.equal(of(d, "reference_to_unknown_requirement")[0].evidence.referenced, "requirements:FR-099");
  assert.equal(of(d, "invalid_artifact_reference")[0].evidence.referenced, "planning:T-1@v9");
  assert.equal(of(d, "circular_dependency").length, 1);
  assert.equal(of(d, "circular_dependency")[0].evidence.length, 2);
  // gaps: FR-001 has impl+test; FR-003 has neither; classified as missing traceability, not inconsistency
  const noImpl = of(d, "requirement_without_implementation").map((f) => f.artifact.itemId);
  assert.deepEqual(noImpl, ["FR-003"]);
  assert.deepEqual(of(d, "requirement_without_test").map((f) => f.artifact.itemId), ["FR-003"]);
  assert.equal(of(d, "requirement_without_test")[0].classification, "missing_traceability");
  assert.deepEqual(of(d, "unlinked_artifact").map((f) => f.artifact.itemId), ["CMP-9"]);
  assert.equal(of(d, "missing_upstream_artifact").length, 0);
  // summary
  assert.equal(d.summary.totalFindings, d.findings.length);
  assert.equal(d.summary.bySeverity.high + d.summary.bySeverity.medium + d.summary.bySeverity.low, d.findings.length);
  assert.equal(d.summary.byClassification.confirmed_inconsistency + d.summary.byClassification.missing_traceability, d.findings.length);
  assert.equal(d.summary.overallSeverity, "high"); assert.equal(d.summary.consistent, false);
  assert.equal(d.readOnly, true); assert.equal(d.method.llmUsed, false);
});

test("consistency: missing requirements artifact and orphan downstream node are reported as missing upstream", async () => {
  await ts.nodes.deleteByProject(pid); await ts.edges.deleteByProject(pid);
  const f = node("source_file", "b.js", 1), t = node("task", "T-2", 1);
  await ts.nodes.upsertMany(pid, [f, t]);
  await ts.edges.upsertMany(pid, [edge(f, "IMPLEMENTS", t)]);
  const d = (await http(URL_())).json.data;
  const mu = of(d, "missing_upstream_artifact");
  assert.ok(mu.some((x) => x.severity === "high" && x.evidence.missing === "requirements"));
  assert.ok(mu.some((x) => x.artifact.itemId === "T-2" && x.classification === "missing_traceability"));
  assert.equal(d.summary.consistent, true, "only gaps, no confirmed inconsistency");
});

test("consistency: read-only, project scoped and authorized", async () => {
  const before = JSON.stringify([ts._data.nodes, ts._data.edges]);
  assert.equal((await http(URL_(), { user: member })).status, 200);
  assert.equal(JSON.stringify([ts._data.nodes, ts._data.edges]), before, "graph unchanged");
  assert.ok([403, 404].includes((await http(URL_(), { user: stranger })).status));
  assert.equal((await http(URL_(), { user: null })).status, 401);
  assert.equal((await http(URL_(), { method: "POST" })).status === 200, false);
});
