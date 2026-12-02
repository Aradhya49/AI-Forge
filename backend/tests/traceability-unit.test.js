// Phase 5A: graph construction, backfill, versions, duplicates, isolation, invalid references, impact traversal, coverage.
// Pure functions run directly; sync runs against in-memory repositories (no MongoDB, no LLM).
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";

const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const repositories = require("../src/services/agents/repositories");
const store = require("../src/services/traceability/trace.store");
const sync = require("../src/services/traceability/trace.sync.service");
const G = require("../src/services/traceability/trace.graph");
const X = require("../src/services/traceability/trace.extractor");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { createMemoryTraceStore } = require("./helpers/memory-trace-store");

let mem, ts;
const P1 = "a".repeat(24), P2 = "b".repeat(24);
beforeEach(() => { mem = createMemoryRepos(); ts = createMemoryTraceStore(); repositories.__use(mem); store.__use(ts); });

// ---- builders for stored artifacts (shape identical to what the real services persist)
const ref = (artifactType, version) => ({ kind: artifactType === "requirements" ? "requirements" : "artifact", artifactType, artifactId: "x", version, itemIds: [] });
const reqContent = () => ({
  functionalRequirements: [{ id: "FR-001", title: "Upload image", priority: "must" }, { id: "FR-002", title: "Send reminder", priority: "should" }, { id: "FR-003", title: "Export report", priority: "could" }],
  nonFunctionalRequirements: [{ id: "NFR-001", category: "Security", description: "Encrypt", priority: "must" }],
  userStories: [{ id: "US-001", role: "farmer", goal: "upload a photo", requirementIds: ["FR-001"] }],
  acceptanceCriteria: [{ id: "AC-001", targetId: "FR-001", given: "a photo", when: "uploaded", then: "it is stored" }],
});
const addReq = (projectId, version, status = "approved", content = reqContent()) => mem.requirements.insert({ projectId, version, status, content, contentHash: `h-r${version}` });
const addArt = (projectId, type, version, content, references = [], status = "approved") => mem.artifacts.insert({ projectId, type, version, status, content, references, links: [], contentHash: `h-${type}${version}`, source: "ai", sourceAgent: type });
const planning = () => ({ tasks: [{ id: "T-001", title: "Upload API", requirementIds: ["FR-001", "FR-404"] }, { id: "T-002", title: "Reminder job", requirementIds: ["FR-002"], dependsOn: ["T-001"] }] });
const arch = () => ({
  components: [{ id: "CMP-001", name: "Web", type: "frontend", dependsOn: ["CMP-002"], requirementIds: ["FR-001"] }, { id: "CMP-002", name: "API", type: "backend", requirementIds: ["FR-001", "FR-002"] }],
  dataModel: [{ id: "ENT-001", name: "Photo", fields: [] }],
  apiEndpoints: [{ id: "API-001", method: "POST", path: "/photos", componentId: "CMP-002", requirementIds: ["FR-001"] }],
});
const code = () => ({ files: [{ path: "src/upload.js", requirementIds: ["FR-001"], componentIds: ["CMP-002"], content: "x" }, { path: "src/orphan.js", content: "y" }] });
const tests = () => ({
  files: [{ path: "tests/upload.test.js", content: "t" }],
  cases: [{ id: "TC-001", title: "Upload works", requirementIds: ["FR-001"], codeFilePaths: ["src/upload.js", "src/ghost.js"], testFilePath: "tests/upload.test.js" }],
});
const security = () => ({ findings: [{ id: "SEC-001", title: "No size limit", severity: "High", affected: [{ kind: "file", ref: "src/upload.js", referenceExists: true }, { kind: "file", ref: "src/ghost.js", referenceExists: false }] }] });
const docs = () => ({ files: [{ path: "README.md", kind: "readme", content: "Upload is requirement FR-001 and lives in src/upload.js. Not mentioned: FR-0011." }] });
const devops = () => ({ files: [{ path: "Dockerfile", kind: "dockerfile", content: "COPY src/upload.js /app/src/upload.js" }] });

async function seed(projectId = P1) {
  await addReq(projectId, 1);
  await addArt(projectId, "planning", 1, planning(), [ref("requirements", 1)]);
  await addArt(projectId, "architecture", 1, arch(), [ref("requirements", 1)]);
  await addArt(projectId, "source_code", 1, code(), [ref("requirements", 1), ref("architecture", 1)], "draft");
  await addArt(projectId, "test_suite", 1, tests(), [ref("requirements", 1), ref("source_code", 1)], "draft");
  await addArt(projectId, "security_report", 1, security(), [ref("source_code", 1)], "draft");
  await addArt(projectId, "documentation", 1, docs(), [ref("requirements", 1), ref("source_code", 1)], "draft");
  await addArt(projectId, "devops_config", 1, devops(), [ref("source_code", 1)], "draft");
}
const graphOf = async (projectId = P1, scope = "current") => G.buildScope(await ts.nodes.listByProject(projectId), await ts.edges.listByProject(projectId), scope);
const edge = (g, s, type, t) => g.edges.find((e) => e.source.startsWith(s + "@") && e.type === type && e.target.startsWith(t + "@"));

// ------------------------------------------------------------------------------------------ construction + backfill
test("backfill builds typed nodes and relationships from already-stored artifacts", async () => {
  await seed();
  const r = await sync.backfill(P1);
  assert.equal(r.versionsSynced, 8);
  const g = await graphOf();
  const types = new Set(g.nodes.map((n) => n.nodeType));
  for (const t of ["requirement", "user_story", "acceptance_criterion", "task", "component", "data_entity", "api_endpoint", "source_file", "test_case", "test_file", "security_finding", "documentation", "deployment_artifact"]) assert.ok(types.has(t), t);
  assert.ok(edge(g, "planning:T-001", "IMPLEMENTS", "requirements:FR-001"));
  assert.ok(edge(g, "architecture:CMP-002", "IMPLEMENTS", "requirements:FR-001"));
  assert.ok(edge(g, "architecture:CMP-001", "DEPENDS_ON", "architecture:CMP-002"));
  assert.ok(edge(g, "architecture:API-001", "DEPENDS_ON", "architecture:CMP-002"));
  assert.ok(edge(g, "source_code:src/upload.js", "IMPLEMENTS", "architecture:CMP-002"), "code -> component across artifacts");
  assert.ok(edge(g, "test_suite:TC-001", "VALIDATES", "requirements:FR-001"));
  assert.ok(edge(g, "test_suite:TC-001", "TESTS", "source_code:src/upload.js"));
  assert.ok(edge(g, "test_suite:tests/upload.test.js", "IMPLEMENTS", "test_suite:TC-001"));
  assert.ok(edge(g, "requirements:AC-001", "VALIDATES", "requirements:FR-001"));
  assert.ok(edge(g, "requirements:US-001", "DERIVED_FROM", "requirements:FR-001"));
  assert.ok(edge(g, "security_report:SEC-001", "AFFECTS", "source_code:src/upload.js"));
  const e = edge(g, "planning:T-001", "IMPLEMENTS", "requirements:FR-001");
  assert.equal(e.origin, "explicit");
  assert.equal(e.provenance.artifactType, "planning");
  assert.equal(e.evidence.field, "requirementIds");
  assert.equal(e.sourceVersion, 1);
});

test("unverifiable links are NOT fabricated: unknown ids, ghost files and phantom references are skipped and reported", async () => {
  await seed();
  const r = await sync.backfill(P1);
  const g = await graphOf();
  assert.ok(!g.nodes.some((n) => n.itemId === "FR-404" || n.itemId === "src/ghost.js"));
  assert.ok(!g.edges.some((e) => e.target.includes("FR-404") || e.target.includes("ghost")));
  assert.ok(r.skipped.unresolved_target >= 2, JSON.stringify(r.skipped)); // FR-404, src/ghost.js
});

test("documentation / deployment links are inferred only from exact id or path mentions and are labelled inferred", async () => {
  await seed();
  await sync.backfill(P1);
  const g = await graphOf();
  const d = edge(g, "documentation:README.md", "DOCUMENTS", "requirements:FR-001");
  assert.ok(d); assert.equal(d.origin, "inferred"); assert.equal(d.inferenceRule, "exact_text_mention"); assert.match(d.evidence.excerpt, /FR-001/);
  assert.ok(edge(g, "documentation:README.md", "DOCUMENTS", "source_code:src/upload.js"));
  assert.ok(!edge(g, "documentation:README.md", "DOCUMENTS", "requirements:FR-002"));
  assert.ok(!g.edges.some((e) => e.target.includes("FR-001") && e.source.includes("README") && e.id.includes("FR-0011")));
  const dep = edge(g, "devops_config:Dockerfile", "DEPLOYS", "source_code:src/upload.js");
  assert.ok(dep); assert.equal(dep.origin, "inferred");
});

test("a link whose upstream version was not recorded is inferred and labelled; with no match it is skipped", async () => {
  await addReq(P1, 1);
  await addArt(P1, "planning", 1, planning(), []); // no references recorded
  await sync.backfill(P1);
  const g = await graphOf();
  const e = edge(g, "planning:T-001", "IMPLEMENTS", "requirements:FR-001");
  assert.equal(e.origin, "inferred"); assert.equal(e.inferenceRule, "target_version_not_recorded"); assert.match(e.evidence.note, /did not record/);
});

// ------------------------------------------------------------------------------------------ versions
test("versions are preserved; draft and approved are distinguished; statuses follow approval", async () => {
  await seed();
  await sync.backfill(P1);
  let nodes = await ts.nodes.listByProject(P1);
  assert.equal(nodes.find((n) => n.nodeKey === "source_code:src/upload.js@v1").status, "draft");
  assert.equal(nodes.find((n) => n.nodeKey === "requirements:FR-001@v1").status, "approved");
  // new requirements version v2 (draft) supersedes nothing approved; approve it -> v1 superseded
  await addReq(P1, 2, "draft", { ...reqContent(), functionalRequirements: [{ id: "FR-001", title: "Upload image v2" }] });
  await sync.syncAfterChange(P1, "requirements");
  nodes = await ts.nodes.listByProject(P1);
  assert.ok(nodes.find((n) => n.nodeKey === "requirements:FR-001@v1"), "history kept");
  assert.equal(nodes.find((n) => n.nodeKey === "requirements:FR-001@v2").status, "draft");
  await mem.requirements.approve(P1, 2, {}); await mem.requirements.supersedeOtherApproved(P1, 2);
  await sync.syncAfterChange(P1, "requirements");
  nodes = await ts.nodes.listByProject(P1);
  assert.equal(nodes.find((n) => n.nodeKey === "requirements:FR-001@v1").status, "superseded");
  assert.equal(nodes.find((n) => n.nodeKey === "requirements:FR-001@v2").status, "approved");
  // scopes
  assert.ok((await graphOf(P1, "all")).nodes.some((n) => n.version === 1 && n.artifactType === "requirements"));
  const cur = await graphOf(P1, "current");
  assert.equal(cur.nodes.filter((n) => n.artifactType === "requirements").every((n) => n.version === 2), true);
  const appr = await graphOf(P1, "approved");
  assert.ok(!appr.nodes.some((n) => n.artifactType === "source_code"), "drafts excluded from the approved scope");
});

test("edges keep the recorded target version; projected edges onto a newer version are flagged versionMismatch", async () => {
  await seed();
  await addReq(P1, 2, "approved", reqContent()); await mem.requirements.supersedeOtherApproved(P1, 2);
  await sync.backfill(P1);
  const g = await graphOf(P1, "current");
  const e = edge(g, "planning:T-001", "IMPLEMENTS", "requirements:FR-001");
  assert.equal(e.targetVersion, 1); assert.equal(e.resolvedTargetVersion, 2); assert.equal(e.versionMismatch, true);
  const all = await graphOf(P1, "all");
  assert.equal(edge(all, "planning:T-001", "IMPLEMENTS", "requirements:FR-001").targetVersion, 1);
});

// ------------------------------------------------------------------------------------------ duplicates / isolation / validation
test("syncing repeatedly never duplicates nodes or edges; rebuild reproduces the same graph", async () => {
  await seed();
  await sync.backfill(P1);
  const n1 = ts._data.nodes.length, e1 = ts._data.edges.length;
  await sync.backfill(P1); await sync.backfill(P1);
  await sync.syncVersion(P1, "planning", 1);
  assert.equal(ts._data.nodes.length, n1); assert.equal(ts._data.edges.length, e1);
  assert.equal(new Set(ts._data.edges.map((e) => e.edgeKey)).size, e1);
  await sync.rebuild(P1);
  assert.equal(ts._data.nodes.length, n1); assert.equal(ts._data.edges.length, e1);
});

test("projects are isolated: the same ids in two projects never connect, and rebuild only touches one project", async () => {
  await seed(P1); await seed(P2);
  await sync.backfill(P1); await sync.backfill(P2);
  const e1 = (await ts.edges.listByProject(P1)).length;
  assert.equal(e1, (await ts.edges.listByProject(P2)).length);
  const nodeKeys1 = new Set((await ts.nodes.listByProject(P1)).map((n) => n.nodeKey));
  for (const e of await ts.edges.listByProject(P1)) assert.ok(nodeKeys1.has(e.sourceKey) && nodeKeys1.has(e.targetKey));
  await sync.rebuild(P1);
  assert.equal((await ts.edges.listByProject(P2)).length, e1);
  // only project 2 has an extra requirement
  await addReq(P2, 2, "draft", { functionalRequirements: [{ id: "FR-777", title: "Only in P2" }] });
  await sync.backfill(P2);
  assert.ok(!(await ts.nodes.listByProject(P1)).some((n) => n.itemId === "FR-777"));
});

test("validateEdges rejects cross-project, missing-endpoint, self-loop, unknown-type and duplicate edges", async () => {
  await seed(P1); await seed(P2);
  await sync.backfill(P1); await sync.backfill(P2);
  const n1 = (await ts.nodes.listByProject(P1)).find((n) => n.nodeKey === "planning:T-001@v1");
  const t2 = (await ts.nodes.listByProject(P2)).find((n) => n.nodeKey === "requirements:FR-001@v1");
  const t1 = (await ts.nodes.listByProject(P1)).find((n) => n.nodeKey === "requirements:FR-001@v1");
  const mk = (s, t, type = "IMPLEMENTS") => ({ edgeKey: X.edgeKeyOf(s, type, t), sourceKey: s, targetKey: t, type });
  const skipped = {};
  // a node key that exists ONLY in project 2 must be invalid when checking project 1
  await ts.nodes.upsertMany(P2, [{ nodeKey: "requirements:FR-777@v1" }]);
  const ok = await sync.validateEdges(P1, [
    mk(n1.nodeKey, t1.nodeKey), mk(n1.nodeKey, t1.nodeKey), mk(n1.nodeKey, "requirements:FR-777@v1"), mk(n1.nodeKey, "nope@v1"), mk(n1.nodeKey, n1.nodeKey), mk(n1.nodeKey, t1.nodeKey, "LOVES"),
  ], skipped);
  assert.equal(ok.length, 1);
  assert.deepEqual(skipped, { duplicate: 1, invalid_endpoint: 2, self_loop: 1, invalid_edge_type: 1 });
  assert.ok(t2);
});

// ------------------------------------------------------------------------------------------ impact analysis (pure)
const N = (id, extra = {}) => ({ nodeKey: `${id}@v1`, entityKey: id, itemId: id, nodeType: "task", artifactType: "planning", version: 1, status: "approved", phase: "planning", title: id, attributes: {}, ...extra });
const E = (s, type, t, origin = "explicit") => ({ edgeKey: `${s}|${type}|${t}`, sourceKey: `${s}@v1`, targetKey: `${t}@v1`, sourceEntityKey: s, targetEntityKey: t, type, origin, sourceVersion: 1, targetVersion: 1, provenance: {}, evidence: {} });
const mini = (ids, es) => G.buildScope(ids.map((i) => (typeof i === "string" ? N(i) : N(i.id, i))), es, "all");

test("impact flows from the changed target to everything that relies on it (direction), direct vs indirect, with paths", () => {
  // TC VALIDATES FR ; FILE IMPLEMENTS FR ; TC TESTS FILE ; DOC DOCUMENTS FILE
  const g = mini([{ id: "FR", nodeType: "requirement" }, { id: "FILE", nodeType: "source_file", artifactType: "source_code", phase: "implementation" }, { id: "TC", nodeType: "test_case", artifactType: "test_suite", phase: "testing" }, { id: "DOC", nodeType: "documentation", artifactType: "documentation", phase: "documentation" }, "UNRELATED"],
    [E("TC", "VALIDATES", "FR"), E("FILE", "IMPLEMENTS", "FR"), E("TC", "TESTS", "FILE"), E("DOC", "DOCUMENTS", "FILE")]);
  const r = G.analyzeImpact(g, "FR@v1");
  const by = Object.fromEntries(r.affected.map((a) => [a.node.itemId, a]));
  assert.deepEqual(Object.keys(by).sort(), ["DOC", "FILE", "TC"]);
  assert.equal(by.FILE.impactType, "direct"); assert.equal(by.TC.impactType, "direct"); assert.equal(by.DOC.impactType, "indirect");
  assert.equal(by.DOC.depth, 2);
  assert.deepEqual(by.DOC.path.map((s) => s.relation), ["FILE IMPLEMENTS FR", "DOC DOCUMENTS FILE"]);
  assert.equal(by.TC.shortestPathCount, 1);
  // upstream things are NOT impacted by a change to a downstream node
  const up = G.analyzeImpact(g, "FILE@v1");
  assert.deepEqual(up.affected.map((a) => a.node.itemId).sort(), ["DOC", "TC"]);
  assert.ok(!up.affected.some((a) => a.node.itemId === "FR"));
  // leaf: nothing downstream
  assert.equal(G.analyzeImpact(g, "DOC@v1").summary.total, 0);
  assert.equal(G.analyzeImpact(g, "DOC@v1").summary.severity, "none");
  assert.equal(G.analyzeImpact(g, "missing@v1"), null);
});

test("circular dependencies terminate, are reported, and duplicate paths are counted once", () => {
  const cyc = mini(["A", "B", "C", "D"], [E("B", "DEPENDS_ON", "A"), E("C", "DEPENDS_ON", "B"), E("B", "DEPENDS_ON", "C"), E("A", "DEPENDS_ON", "C"), E("D", "DEPENDS_ON", "B"), E("D", "DEPENDS_ON", "C")]);
  const r = G.analyzeImpact(cyc, "A@v1");
  assert.equal(new Set(r.affected.map((a) => a.node.id)).size, r.affected.length, "each node once");
  assert.deepEqual(r.affected.map((a) => a.node.itemId).sort(), ["B", "C", "D"]);
  assert.ok(r.circularDependencies.length >= 1);
  assert.ok(r.circularDependencies[0].includes("B") && r.circularDependencies[0].includes("C"));
  // diamond: two shortest paths to D
  const dia = mini(["R", "X", "Y", "Z"], [E("X", "DEPENDS_ON", "R"), E("Y", "DEPENDS_ON", "R"), E("Z", "DEPENDS_ON", "X"), E("Z", "DEPENDS_ON", "Y")]);
  const d = G.analyzeImpact(dia, "R@v1");
  assert.equal(d.affected.filter((a) => a.node.itemId === "Z").length, 1);
  assert.equal(d.affected.find((a) => a.node.itemId === "Z").shortestPathCount, 2);
  // self reference is ignored safely
  assert.equal(G.analyzeImpact(mini(["S"], [E("S", "DEPENDS_ON", "S")]), "S@v1").summary.total, 0);
});

test("edges pointing at missing nodes are ignored safely; maxDepth truncates", () => {
  const g = mini(["A", "B"], [E("B", "DEPENDS_ON", "A"), E("B", "DEPENDS_ON", "GONE"), E("GHOST", "DEPENDS_ON", "A")]);
  assert.equal(g.edges.length, 1);
  assert.equal(G.analyzeImpact(g, "A@v1").summary.total, 1);
  const chain = mini(["A", "B", "C", "D"], [E("B", "DEPENDS_ON", "A"), E("C", "DEPENDS_ON", "B"), E("D", "DEPENDS_ON", "C")]);
  const r = G.analyzeImpact(chain, "A@v1", { maxDepth: 2 });
  assert.equal(r.summary.total, 2); assert.equal(r.truncated, true);
});

test("severity is rule-based and transparent: hard direct = high, inferred downgrades, distance lowers", () => {
  const g = mini(["R", "I", "V", "L", "M", "F"], [E("I", "IMPLEMENTS", "R"), E("V", "VALIDATES", "R"), E("L", "DOCUMENTS", "R", "inferred"), E("M", "DEPENDS_ON", "I"), E("F", "DEPENDS_ON", "M")]);
  const r = G.analyzeImpact(g, "R@v1");
  const s = Object.fromEntries(r.affected.map((a) => [a.node.itemId, a]));
  assert.equal(s.I.severity, "high"); assert.deepEqual(s.I.rules, ["R1"]);
  assert.equal(s.V.severity, "medium"); assert.deepEqual(s.V.rules, ["R2"]);
  assert.equal(s.L.severity, "low"); assert.deepEqual(s.L.rules, ["R2", "R5"]);
  assert.equal(s.M.severity, "medium"); assert.deepEqual(s.M.rules, ["R3"]);
  assert.equal(s.F.severity, "low"); assert.deepEqual(s.F.rules, ["R4"]);
  assert.equal(r.summary.severity, "high");
  const rec = G.recommendActions(r.affected);
  assert.ok(rec.length >= 1 && rec.every((x) => ["review", "regenerate", "retest"].includes(x.action)));
});

// ------------------------------------------------------------------------------------------ coverage
test("coverage metrics are computed from stored nodes and edges with explicit denominators", async () => {
  await seed();
  await sync.backfill(P1);
  const c = G.computeCoverage(await graphOf());
  const R = c.requirements;
  assert.equal(R.total, 4); // FR-001..003 + NFR-001
  assert.equal(R.withImplementation, 1); // only FR-001 has a source file
  assert.equal(R.withTest, 1);
  assert.equal(R.missingImplementation, 3); assert.equal(R.missingTest, 3); assert.equal(R.missingBoth, 3);
  assert.equal(R.implementationPercent, 25); assert.equal(R.testPercent, 25);
  assert.equal(R.withDesignOrPlan, 2); // FR-001 and FR-002 (tasks/components)
  const total = (await graphOf()).nodes.length;
  assert.equal(c.totals.nodes, total);
  assert.equal(Object.values(c.nodesByType).reduce((a, b) => a + b, 0), total);
  assert.equal(Object.values(c.edgesByType).reduce((a, b) => a + b, 0), c.totals.edges);
  assert.ok(c.orphans.items.some((n) => n.itemId === "src/orphan.js"));
  assert.ok(c.orphans.count >= 1);
  assert.match(c.definitions.test, /not mean tests were executed/);
});

test("coverage on an empty project is zeroed with null percentages", () => {
  const c = G.computeCoverage(G.buildScope([], [], "current"));
  assert.equal(c.totals.nodes, 0); assert.equal(c.requirements.total, 0); assert.equal(c.requirements.implementationPercent, null); assert.equal(c.orphans.percent, null);
});
