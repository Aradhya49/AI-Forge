// Phase 5B.2 tests: advanced change impact (real Express app/auth/authorization; in-memory repos + trace store; no MongoDB/network).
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

const fr = (id, title, extra = {}) => ({ id, title, description: `${title} desc`, priority: "must", ...extra });
const content = (frs) => ({ summary: "s", functionalRequirements: frs, userStories: [] });
const owner = makeUser("Owner"), member = makeUser("Member"), stranger = makeUser("Stranger");
let project, mem, ts, server, base;

before(async () => { server = createApp().listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());

const ART = { task: "planning", source_file: "source_code", test_case: "test_suite" };
const node = (nodeType, itemId, version) => ({ nodeKey: `${ART[nodeType]}:${itemId}@v${version}`, entityKey: `${ART[nodeType]}:${itemId}`, itemId, nodeType, artifactType: ART[nodeType], version, status: "approved", phase: "x", phaseName: "", title: itemId, attributes: {} });
let n = 0;
const edge = (s, type, tKey, tEntity, tVersion, origin = "explicit") => ({ edgeKey: `e${++n}`, sourceKey: s.nodeKey, targetKey: tKey, targetEntityKey: tEntity, type, origin, inferenceRule: origin === "inferred" ? "rule" : "", sourceVersion: s.version, targetVersion: tVersion, provenance: { artifactType: s.artifactType }, evidence: { field: "requirementIds" } });

beforeEach(async () => {
  mem = createMemoryRepos(); ts = createMemoryTraceStore();
  repositories.__use(mem); store.__use(ts);
  project = makeProject(owner, { memberIds: [member._id] });
  installStubs({ users: [owner, member, stranger], projects: [project, makeProject(stranger)] });
  const seed = (version, c) => mem.requirements.insert({ projectId: project._id, version, status: "draft", source: "user_edit", content: c, counters: {}, contentHash: `h${version}` });
  await seed(1, content([fr("FR-001", "Login"), fr("FR-002", "Old"), fr("FR-004", "Same")]));
  await seed(2, content([fr("FR-001", "Login v2"), fr("FR-003", "New"), fr("FR-004", "Same")]));
  const pid = String(project._id);
  const t1 = node("task", "T-1", 1), t1b = node("task", "T-1", 2), f1 = node("source_file", "a.js", 1), tc1 = node("test_case", "TC-1", 1), tc2 = node("test_case", "TC-2", 1);
  await ts.nodes.upsertMany(pid, [t1, t1b, f1, tc1, tc2]);
  await ts.edges.upsertMany(pid, [
    edge(t1, "IMPLEMENTS", "requirements:FR-001@v1", "requirements:FR-001", 1),
    edge(t1b, "IMPLEMENTS", "requirements:FR-001@v2", "requirements:FR-001", 2),
    edge(t1, "IMPLEMENTS", "requirements:FR-002@v1", "requirements:FR-002", 1),
    edge(f1, "IMPLEMENTS", t1.nodeKey, "planning:T-1", 1),
    edge(tc1, "VALIDATES", "requirements:FR-001@v1", "requirements:FR-001", 1, "inferred"),
    edge(tc2, "VALIDATES", "requirements:FR-002@v1", "requirements:FR-002", 1),
  ]);
});

async function http(path, { method = "GET", body, user = owner } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json() };
}
const CI = (q) => `/projects/${project._id}/traceability/change-impact${q}`;
const WI = () => `/projects/${project._id}/traceability/what-if`;

test("change-impact: all changed requirements, direct/indirect, severity, paths, evidence, dedupe", async () => {
  const r = await http(CI("?from=1&to=2"));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.deepEqual(d.requirements.map((x) => `${x.requirementId}:${x.changeType}`), ["FR-003:added", "FR-001:modified", "FR-002:removed"]);
  assert.equal(d.summary.changedRequirements, 3);
  const fr1 = d.requirements.find((x) => x.requirementId === "FR-001");
  const t = fr1.impact.affected.find((a) => a.node.itemId === "T-1");
  assert.equal(fr1.impact.affected.filter((a) => a.entityKey === "planning:T-1").length, 1, "T-1 v1+v2 deduplicated");
  assert.deepEqual(t.artifactVersionsAffected, [1, 2]);
  assert.deepEqual(t.requirementVersionBasis, ["from", "to"]);
  assert.equal(t.impactType, "direct"); assert.equal(t.severity, "high");
  const file = fr1.impact.affected.find((a) => a.node.itemId === "a.js");
  assert.equal(file.impactType, "indirect"); assert.equal(file.path.length, 2);
  assert.equal(file.path[0].evidence.evidence.field, "requirementIds");
  const tc = fr1.impact.affected.find((a) => a.node.itemId === "TC-1");
  assert.equal(tc.severity, "low", "inferred edge downgrades medium to low");
  assert.ok(tc.rules.includes("R5"));
  // cross-requirement dedupe: T-1 is affected by FR-001 and FR-002 but listed once with both causes
  const t1 = d.affectedArtifacts.filter((a) => a.entityKey === "planning:T-1");
  assert.equal(t1.length, 1);
  assert.deepEqual(t1[0].causedBy.map((c) => c.requirementId).sort(), ["FR-001", "FR-002"]);
  assert.equal(new Set(d.affectedArtifacts.map((a) => a.entityKey)).size, d.affectedArtifacts.length);
  assert.equal(d.method.llmUsed, false);
});

test("change-impact: removed requirement uses history and uplifts severity; added requirement reports gaps without inventing links", async () => {
  const d = (await http(CI("?from=1&to=2"))).json.data;
  const rm = d.requirements.find((x) => x.requirementId === "FR-002");
  assert.equal(rm.historical, true);
  assert.deepEqual(rm.startNodes, ["requirements:FR-002@v1"]);
  assert.ok(rm.impact.affected.some((a) => a.node.itemId === "TC-2"));
  assert.equal(rm.impact.affected.find((a) => a.node.itemId === "TC-2").severity, "high"); // medium (VALIDATES) + C1
  assert.ok(rm.impact.affected.find((a) => a.node.itemId === "TC-2").rules.includes("C1"));
  const add = d.requirements.find((x) => x.requirementId === "FR-003");
  assert.equal(add.changeType, "added");
  assert.equal(add.impact.affected.length, 0);
  assert.equal(add.missingTraceability, true);
  assert.deepEqual(add.traceability.gaps, ["no_design_or_plan_link", "no_implementation_link", "no_test_link"]);
  assert.deepEqual(d.summary.requirementsWithoutTraceability, ["FR-003"]);
  assert.ok(!d.affectedArtifacts.some((a) => a.causedBy.some((c) => c.requirementId === "FR-003")));
});

test("change-impact: single requirement filter, validation, authorization", async () => {
  const one = (await http(CI("?from=1&to=2&requirementId=FR-001"))).json.data;
  assert.deepEqual(one.requirements.map((x) => x.requirementId), ["FR-001"]);
  const nc = (await http(CI("?from=1&to=2&requirementId=FR-004,FR-001"))).json.data;
  assert.deepEqual(nc.requestedButNotChanged, ["FR-004"]);
  assert.equal((await http(CI("?from=1&to=2&requirementId=bad id"))).status, 422);
  assert.equal((await http(CI("?from=1&to=2&maxDepth=99"))).status, 422);
  assert.equal((await http(CI("?from=1"))).status, 422);
  assert.equal((await http(CI("?from=1&to=9"))).status, 404);
  assert.equal((await http(CI("?from=1&to=2"), { user: null })).status, 401);
  assert.equal((await http(CI("?from=1&to=2"), { user: stranger })).status, 403);
  assert.equal((await http(CI("?from=1&to=2"), { user: member })).status, 200);
  const shallow = (await http(CI("?from=1&to=2&requirementId=FR-001&maxDepth=1"))).json.data;
  assert.ok(!shallow.requirements[0].impact.affected.some((a) => a.node.itemId === "a.js"));
});

test("what-if: read-only hypothetical modify/remove with validation", async () => {
  await http(CI("?from=1&to=2")); // first read lets the derived graph finish its idempotent backfill (same as every Phase 5A read endpoint)
  const snapshot = JSON.stringify([ts._data.nodes, ts._data.edges, mem.requirements]);
  const r = await http(WI(), { method: "POST", body: { requirementIds: ["FR-001", "FR-404"], changeType: "removed" } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.equal(d.hypothetical, true); assert.equal(d.persisted, false);
  assert.deepEqual(d.notFound, ["FR-404"]);
  assert.equal(d.affectedArtifacts.find((a) => a.node.itemId === "TC-1").severity, "medium"); // inferred low + removal uplift
  const hist = (await http(WI(), { method: "POST", body: { requirementIds: ["FR-002"], scope: "all" } })).json.data;
  assert.ok(hist.affectedArtifacts.some((a) => a.node.itemId === "TC-2"), "scope=all reaches historical relationships");
  const m = (await http(WI(), { method: "POST", body: { requirementIds: ["FR-001"] }, user: member })).json.data;
  assert.equal(m.changeType, "modified");
  assert.ok(m.affectedArtifacts.some((a) => a.node.itemId === "T-1"));
  assert.equal(JSON.stringify([ts._data.nodes, ts._data.edges, mem.requirements]), snapshot, "nothing was written");
  assert.equal((await http(WI(), { method: "POST", body: {} })).status, 422);
  assert.equal((await http(WI(), { method: "POST", body: { requirementIds: ["FR-001"], changeType: "nuke" } })).status, 422);
  assert.equal((await http(WI(), { method: "POST", body: { requirementIds: ["FR-001"], scope: "x" } })).status, 422);
  assert.equal((await http(WI(), { method: "POST", body: { requirementIds: ["FR-001"] }, user: stranger })).status, 403);
  assert.equal((await http(WI(), { method: "POST", body: { requirementIds: ["FR-001"] }, user: null })).status, 401);
});
