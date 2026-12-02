// Phase 5A: HTTP contract, authentication/authorization and automatic graph synchronisation through the REAL app,
// services and agent pipeline (fake LLM provider, in-memory storage). No MongoDB, no Groq, no browser.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/app");
const llm = require("../src/services/llm/llm.service");
const repositories = require("../src/services/agents/repositories");
const store = require("../src/services/traceability/trace.store");
const executions = require("../src/services/agents/agent-execution.service");
const knowledgeRepo = require("../src/services/rag/knowledge.repository");
const { createMemoryKnowledgeRepo } = require("./helpers/memory-knowledge-repo");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { createMemoryTraceStore } = require("./helpers/memory-trace-store");
const { installStubs, makeUser, makeProject, tokenFor, routedProvider, phase } = require("./helpers/fixtures");

const owner = makeUser("Owner"), member = makeUser("Member"), stranger = makeUser("Stranger");
const users = [owner, member, stranger];
let project, server, base, mem, ts;

before(async () => { server = createApp().listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());

const allActive = () => ({ methodology: "waterfall", cycle: 1, revision: 1, history: [], phases: [phase("1-1", "Requirements", "active", true), phase("1-2", "System design", "active", true), phase("1-3", "Implementation", "active"), phase("1-4", "Integration testing", "active"), phase("1-5", "Acceptance", "active", true), phase("1-6", "Deployment", "active")] });
beforeEach(() => {
  mem = createMemoryRepos(); ts = createMemoryTraceStore();
  repositories.__use(mem); store.__use(ts); knowledgeRepo.__use(createMemoryKnowledgeRepo()); // empty knowledge base: RAG retrieval is a no-op
  project = makeProject(owner, { memberIds: [member._id], workflow: allActive() });
  installStubs({ users, projects: [project] });
  llm.__setProviderForTests(routedProvider());
});

async function http(path, { method = "GET", body, user = owner } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json() };
}
const P = () => `/projects/${project._id}`;
const T = (p) => `${P()}/traceability/${p}`;
async function produce(agentType, phaseId, type, approve = true) {
  const r = await http(`${P()}/agent-executions`, { method: "POST", body: { agentType, phaseId, input: {} } });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  await executions.idle();
  const ex = (await http(`${P()}/agent-executions/${r.json.data.id}`)).json.data;
  assert.equal(ex.status, "completed", JSON.stringify(ex.error));
  if (approve) assert.equal((await http(`${P()}/artifacts/${type}/versions/${ex.output.version}/approve`, { method: "POST" })).status, 200);
}
async function pipeline() { // code must be approved before the Testing Agent may run (real approval gate); test_suite stays DRAFT
  await http(`${P()}/agent-executions`, { method: "POST", body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  await executions.idle();
  assert.equal((await http(`${P()}/requirements/versions/1/approve`, { method: "POST" })).status, 200);
  await produce("planning", "1-2", "planning");
  await produce("architecture", "1-2", "architecture");
  await produce("code_generation", "1-3", "source_code", true);
  await produce("testing", "1-4", "test_suite", false);
}

// ------------------------------------------------------------------------------------------ auth
test("traceability endpoints require authentication; strangers get 403; members read but cannot sync/rebuild", async () => {
  for (const [method, p] of [["GET", "status"], ["POST", "sync"], ["GET", "graph"], ["GET", "node?nodeKey=x"], ["GET", "impact?nodeKey=x"], ["GET", "coverage"]])
    assert.equal((await http(T(p), { method, user: null, body: method === "POST" ? {} : undefined })).status, 401, p);
  for (const [method, p] of [["GET", "status"], ["POST", "sync"], ["GET", "graph"], ["GET", "coverage"], ["GET", "impact?nodeKey=x"]])
    assert.equal((await http(T(p), { method, user: stranger, body: method === "POST" ? {} : undefined })).status, 403, p);
  assert.equal((await http(T("graph"), { user: member })).status, 200);
  assert.equal((await http(T("coverage"), { user: member })).status, 200);
  assert.equal((await http(T("sync"), { method: "POST", user: member, body: {} })).status, 403);
  assert.equal((await http(T("sync"), { method: "POST", body: { mode: "weird" } })).status, 422);
  assert.equal((await http(T("sync"), { method: "POST", body: { mode: "rebuild" } })).status, 200);
});

test("an empty project returns an empty graph and zeroed coverage (no errors)", async () => {
  const g = (await http(T("graph"))).json.data;
  assert.deepEqual([g.nodes.length, g.edges.length], [0, 0]);
  const c = (await http(T("coverage"))).json.data;
  assert.equal(c.requirements.total, 0); assert.equal(c.requirements.testPercent, null);
  assert.equal((await http(T("impact?entityKey=requirements:FR-001"))).status, 404);
});

test("input validation: bad scope / filters / maxDepth / missing key", async () => {
  assert.equal((await http(T("graph?scope=bogus"))).status, 422);
  assert.equal((await http(T("graph?type=spaceship"))).status, 422);
  assert.equal((await http(T("graph?version=abc"))).status, 422);
  assert.equal((await http(T("impact"))).status, 422);
  assert.equal((await http(T("impact?nodeKey=x&maxDepth=99"))).status, 422);
  assert.equal((await http(T("node"))).status, 422);
});

// ------------------------------------------------------------------------------------------ automatic sync + impact end to end
test("generating and approving artifacts synchronises the graph automatically; impact of a requirement finds linked artifacts", async () => {
  await pipeline();
  const g = (await http(T("graph"))).json.data;
  assert.ok(g.nodes.length > 10 && g.edges.length > 5);
  const st = (code) => g.nodes.find((n) => n.artifactType === code)?.status;
  assert.equal(st("requirements"), "approved"); assert.equal(st("source_code"), "approved"); assert.equal(st("test_suite"), "draft");
  assert.ok(g.facets.phases.includes("implementation") && g.facets.artifactTypes.includes("test_suite"));
  assert.equal((await http(T("graph?scope=approved"))).json.data.nodes.some((n) => n.artifactType === "test_suite"), false, "draft excluded from approved scope");
  assert.equal((await http(T("graph?status=draft"))).json.data.nodes.every((n) => n.status === "draft"), true);

  const r = (await http(T("impact?entityKey=requirements:FR-001"))).json.data;
  const byType = (t) => r.affected.filter((a) => a.node.nodeType === t).map((a) => a.node.itemId);
  assert.ok(byType("task").length >= 1, "planning task");
  assert.ok(byType("component").includes("CMP-002"));
  assert.ok(byType("source_file").includes("backend/src/server.js"));
  assert.ok(byType("test_case").includes("TC-001"));
  assert.ok(!r.affected.some((a) => a.node.itemId === "FR-002"), "unrelated requirement not impacted");
  assert.ok(r.summary.direct > 0 && r.summary.total === r.affected.length);
  assert.equal(r.method.llmUsed, false); assert.equal(r.method.mlModelUsed, false);
  assert.match(r.method.disclosure, /not a prediction from a trained machine-learning model/);
  assert.ok(r.affectedPhases.some((p) => p.phase === "testing"));
  assert.ok(r.recommendations.some((x) => x.action === "retest"));
  const tc = r.affected.find((a) => a.node.itemId === "TC-001");
  assert.ok(tc.path.length >= 1 && tc.path[0].from.startsWith("requirements:FR-001@"));
  // change to the code file reaches the tests that TEST it but not the requirement it implements
  const file = (await http(T("impact?entityKey=source_code:backend/src/server.js"))).json.data;
  assert.ok(file.affected.some((a) => a.node.itemId === "TC-001"));
  assert.ok(!file.affected.some((a) => a.node.itemId === "FR-001"));
  // a ghost file referenced by the model was dropped upstream and never became a node
  assert.ok(!g.nodes.some((n) => n.itemId.includes("ghost")));
});

test("approving an artifact flips its node status without creating duplicates; filters and node details work", async () => {
  await pipeline();
  const before = (await http(T("status"))).json.data.totals;
  assert.equal((await http(`${P()}/artifacts/test_suite/versions/1/approve`, { method: "POST" })).status, 200);
  const g = (await http(T("graph"))).json.data;
  assert.equal(g.nodes.find((n) => n.artifactType === "test_suite").status, "approved");
  assert.deepEqual((await http(T("status"))).json.data.totals, before);

  const f = (await http(T("graph?type=test_case,source_file&phase=testing"))).json.data;
  assert.ok(f.nodes.length >= 1 && f.nodes.every((n) => n.phase === "testing" && n.nodeType === "test_case"));
  assert.ok(f.edges.every((e) => f.nodes.some((n) => n.id === e.source) && f.nodes.some((n) => n.id === e.target)));
  assert.equal((await http(T("graph?version=1"))).json.data.nodes.every((n) => n.version === 1), true);

  const d = (await http(T(`node?nodeKey=${encodeURIComponent("requirements:FR-001@v1")}`))).json.data;
  assert.ok(d.incoming.length >= 2); assert.ok(d.incoming[0].provenance.artifactType); assert.ok(d.incoming[0].evidence.field);
  assert.equal(d.versions[0].version, 1);
  assert.equal((await http(T("node?nodeKey=nope@v1"))).status, 404);
});

test("coverage endpoint reports real counts consistent with the graph", async () => {
  await pipeline();
  const c = (await http(T("coverage"))).json.data;
  const g = (await http(T("graph"))).json.data;
  assert.equal(c.totals.nodes, g.nodes.length); assert.equal(c.totals.edges, g.edges.length);
  assert.equal(c.requirements.total, g.nodes.filter((n) => n.nodeType === "requirement").length);
  assert.equal(c.requirements.withTest + c.requirements.missingTest, c.requirements.total);
  assert.equal(c.requirements.withImplementation + c.requirements.missingImplementation, c.requirements.total);
  assert.ok(c.requirements.withTest >= 1 && c.requirements.withImplementation >= 1);
});

test("an existing project with stored artifacts but NO graph is backfilled on first read (no regeneration needed)", async () => {
  await pipeline();
  ts._data.nodes.length = 0; ts._data.edges.length = 0; ts._data.syncs.length = 0; // simulate a project created before Phase 5A
  const g = (await http(T("graph"))).json.data;
  assert.ok(g.nodes.length > 10 && g.edges.length > 5);
  const rb = (await http(T("sync"), { method: "POST", body: { mode: "rebuild" } })).json.data;
  assert.equal(rb.mode, "rebuild"); assert.ok(rb.versionsSynced >= 5);
});

test("projects never see each other's graph", async () => {
  await pipeline();
  const other = makeProject(owner, { workflow: allActive() });
  installStubs({ users, projects: [project, other] });
  const g = (await http(`/projects/${other._id}/traceability/graph`)).json.data;
  assert.equal(g.nodes.length, 0);
  assert.equal((await http(`/projects/${other._id}/traceability/impact?nodeKey=${encodeURIComponent("requirements:FR-001@v1")}`)).status, 404);
});

test("approved upstream + DRAFT code only (AgroCare-like): impact still finds real links; no tests means no test links; approved scope hides the draft", async () => {
  await http(`${P()}/agent-executions`, { method: "POST", body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  await executions.idle();
  await http(`${P()}/requirements/versions/1/approve`, { method: "POST" });
  await produce("planning", "1-2", "planning");
  await produce("architecture", "1-2", "architecture");
  await produce("code_generation", "1-3", "source_code", false); // draft
  const r = (await http(T("impact?entityKey=requirements:FR-001"))).json.data;
  const kinds = new Set(r.affected.map((a) => a.node.nodeType));
  assert.ok(kinds.has("task") && kinds.has("component") && kinds.has("source_file"));
  assert.ok(!kinds.has("test_case"), "no test links are invented when no tests exist");
  assert.equal(r.affected.find((a) => a.node.nodeType === "source_file").node.status, "draft");
  const approved = (await http(T("impact?entityKey=requirements:FR-001&scope=approved"))).json.data;
  assert.ok(!approved.affected.some((a) => a.node.nodeType === "source_file"));
  const c = (await http(T("coverage"))).json.data;
  assert.ok(c.requirements.withImplementation >= 1); assert.equal(c.requirements.withTest, 0);
});
