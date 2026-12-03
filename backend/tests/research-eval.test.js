// Phase 9A tests: research evaluation backend. REAL Express app, auth, authorisation, validators, ML report reader, RAG retrieval,
// traceability graph / what-if and metric calculation run. MOCKED here (plumbing only): MongoDB (in-memory repos), the embedder
// (lexical hashing) and the LLM (fake provider). Mock LLM answers are test fixtures, NOT experiment results.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.RAG_MIN_SCORE = "0.05";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { randomBytes } = require("crypto");
const { createApp } = require("../src/app");
const llm = require("../src/services/llm/llm.service");
const embeddings = require("../src/services/rag/embedding.service");
const knowledgeRepo = require("../src/services/rag/knowledge.repository");
const agentRepos = require("../src/services/agents/repositories");
const store = require("../src/services/traceability/trace.store");
const researchRepo = require("../src/services/research/research.repository");
const { createMemoryKnowledgeRepo } = require("./helpers/memory-knowledge-repo");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { createMemoryTraceStore } = require("./helpers/memory-trace-store");
const { installStubs, makeUser, makeProject, tokenFor, fakeProvider } = require("./helpers/fixtures");
const { score } = require("../src/services/research/impact-experiment");
const { coverage } = require("../src/services/research/rag-experiment");

const owner = makeUser("Owner"), member = makeUser("Member"), stranger = makeUser("Stranger");
let project, server, base, mem, ts, llmCalls, experiments;

function memoryResearchRepo() {
  const docs = [];
  return {
    async insert(d) { const x = { ...structuredClone(d), _id: randomBytes(12).toString("hex"), createdAt: new Date(), updatedAt: new Date() }; docs.push(x); return structuredClone(x); },
    async update(id, p) { const x = docs.find((d) => String(d._id) === String(id)); Object.assign(x, structuredClone(p)); return structuredClone(x); },
    async findById(id) { const x = docs.find((d) => String(d._id) === String(id)); return x ? structuredClone(x) : null; },
    async listByProject(pid) { return docs.filter((d) => String(d.projectId) === String(pid)).sort((a, b) => b.createdAt - a.createdAt).map((d) => structuredClone(d)); },
  };
}

function lexicalEmbedder(texts) {
  return texts.map((t) => {
    const v = new Array(512).fill(0);
    for (const w of t.toLowerCase().match(/[a-z]{3,}/g) || []) { let h = 0; for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0; v[h % 512] += 1; }
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / n);
  });
}

before(async () => { server = createApp().listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; embeddings.__setEmbedderForTests(lexicalEmbedder); });
after(() => server.close());

const ART = { task: "planning", source_file: "source_code" };
const node = (nodeType, itemId, version) => ({ nodeKey: `${ART[nodeType]}:${itemId}@v${version}`, entityKey: `${ART[nodeType]}:${itemId}`, itemId, nodeType, artifactType: ART[nodeType], version, status: "approved", phase: "x", phaseName: "", title: itemId, attributes: {} });
let en = 0;
const edge = (s, tKey, tEntity, tv) => ({ edgeKey: `e${++en}`, sourceKey: s.nodeKey, targetKey: tKey, targetEntityKey: tEntity, type: "IMPLEMENTS", origin: "explicit", inferenceRule: "", sourceVersion: s.version, targetVersion: tv, provenance: { artifactType: s.artifactType }, evidence: { field: "requirementIds" } });

beforeEach(async () => {
  mem = createMemoryKnowledgeRepo(); knowledgeRepo.__use(mem);
  agentRepos.__use(createMemoryRepos());
  ts = createMemoryTraceStore(); store.__use(ts);
  experiments = memoryResearchRepo(); researchRepo.__use(experiments);
  project = makeProject(owner, { memberIds: [member._id] });
  installStubs({ users: [owner, member, stranger], projects: [project, makeProject(stranger)] });
  const pid = String(project._id);
  await agentRepos.requirements.insert({ projectId: project._id, version: 1, status: "draft", source: "user_edit", content: { summary: "s", functionalRequirements: [{ id: "FR-001", title: "Login", description: "d", priority: "must" }], userStories: [] }, counters: {}, contentHash: "h1" });
  const t1 = node("task", "T-1", 1), f1 = node("source_file", "a.js", 1), t2 = node("task", "T-2", 1);
  await ts.nodes.upsertMany(pid, [t1, f1, t2]);
  await ts.edges.upsertMany(pid, [edge(t1, "requirements:FR-001@v1", "requirements:FR-001", 1), edge(f1, t1.nodeKey, "planning:T-1", 1)]);
  llmCalls = [];
  llm.__setProviderForTests(fakeProvider(async ({ messages }) => {
    llmCalls.push(messages);
    const sys = messages[0].content;
    const content = sys.includes('"affected"') ? JSON.stringify({ affected: ["planning:T-1", "planning:T-2", "planning:GHOST"] }) : JSON.stringify({ answer: messages[1].content.includes("<project_knowledge>") ? "Refunds are allowed within 14 days." : "I do not know." });
    return { content, model: "fake-model", usage: { total_tokens: 15 } };
  }));
});

async function http(p, { method = "GET", body, user = owner, raw = false } = {}) {
  const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, json: raw ? null : await res.json(), res };
}
const R = (s) => `/projects/${project._id}/research${s}`;

test("authentication and project authorisation are enforced", async () => {
  for (const [m, p] of [["GET", "/ml/results"], ["GET", "/summary"], ["GET", "/export"], ["POST", "/rag/experiments"], ["POST", "/impact/experiments"], ["GET", "/rag/experiments"]]) {
    assert.equal((await http(R(p), { method: m, user: null, body: m === "POST" ? {} : undefined })).status, 401, p);
  }
  assert.equal((await http(R("/summary"), { user: stranger })).status, 403);
  assert.equal((await http(R("/ml/results"), { user: stranger })).status, 403);
  // members read, but cannot define experiments (they cost LLM tokens)
  assert.equal((await http(R("/summary"), { user: member })).status, 200);
  const body = { cases: [{ question: "What is the refund window?", expectedFacts: ["14 days"] }] };
  assert.equal((await http(R("/rag/experiments"), { method: "POST", body, user: member })).status, 403);
  assert.equal((await http(R("/rag/experiments"), { method: "POST", body, user: stranger })).status, 403);
});

test("ML results come from the real reports on disk (no invented values)", async () => {
  const r = await http(R("/ml/results"));
  assert.equal(r.status, 200);
  const dir = path.resolve(__dirname, "../../ml-service/reports");
  const defect = JSON.parse(fs.readFileSync(path.join(dir, "defect_metrics.json"), "utf8"));
  const v2 = JSON.parse(fs.readFileSync(path.join(dir, "effort_experiment_v2.json"), "utf8"));
  const d = r.json.data.defectPrediction[0], e2 = r.json.data.effortEstimation.find((x) => x.id === "effort_v2");
  assert.equal(d.status, "completed");
  assert.equal(d.dataset.name, "NASA PROMISE JM1");
  assert.deepEqual(d.metrics.test, defect.test_results);
  assert.equal(d.comparison.testDelta.baseline, defect.test_baseline.f1);
  assert.equal(d.comparison.testDelta.selectedBeatsBaseline, true);
  assert.ok(d.limitations.length && d.preprocessing.length && d.trainedModels.includes("Random Forest"));
  assert.deepEqual(e2.metrics.test, v2.test_results);
  assert.equal(e2.comparison.testDelta.metric, "MAE");
  assert.equal(e2.comparison.testDelta.difference, Math.round((v2.test_results.MAE - v2.test_baseline.MAE) * 10000) / 10000);
  const v1 = r.json.data.effortEstimation.find((x) => x.id === "effort_v1");
  assert.equal(v1.comparison.testDelta.selectedBeatsBaseline, null); // v1 selected the baseline itself: honest
  assert.equal((await http(R("/ml/results/nope"))).status, 404);
  process.env.ML_REPORTS_DIR = path.join(__dirname, "no-such-dir");
  try { assert.equal((await http(R("/ml/results/defect_v1"))).json.data.status, "missing"); } finally { delete process.env.ML_REPORTS_DIR; }
});

test("RAG experiment: validation, pending then completed, evidence, coverage, latency, immutability", async () => {
  await http(`/projects/${project._id}/knowledge/text`, { method: "POST", body: { title: "Refund policy", content: "Customers may request a refund within 14 days of purchase. Refunds are paid to the original payment method." } });
  await require("../src/services/rag/ingestion.service").idle();
  assert.equal((await http(R("/rag/experiments"), { method: "POST", body: { cases: [] } })).status, 422);
  assert.equal((await http(R("/rag/experiments"), { method: "POST", body: { cases: [{ question: "What is the refund window?" }] } })).status, 422);
  const def = await http(R("/rag/experiments"), { method: "POST", body: { title: "t", cases: [{ question: "What is the refund window for purchases?", expectedFacts: ["14 days", "original payment method"] }] } });
  assert.equal(def.status, 201);
  assert.equal(def.json.data.status, "pending");
  assert.equal(def.json.data.results, null);
  assert.equal(llmCalls.length, 0); // defining costs nothing
  const id = def.json.data.id;
  const run = await http(R(`/rag/experiments/${id}/run`), { method: "POST" });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const d = run.json.data, c = d.results[0];
  assert.equal(d.status, "completed");
  assert.equal(llmCalls.length, 2); // exactly 2 LLM calls for 1 case
  assert.ok(c.retrieval.evidence.length >= 1 && c.retrieval.evidence[0].documentTitle === "Refund policy");
  assert.equal(c.withoutRag.factualCoverage.found, 0);
  assert.equal(c.withRag.factualCoverage.found, 0 + 1); // "14 days" is in the (fixture) answer, the second fact is not
  assert.equal(c.withRag.factualCoverage.coverage, 0.5);
  assert.equal(c.coverageDifference, 0.5);
  assert.equal(typeof c.withRag.latencyMs, "number");
  assert.equal(d.aggregate.meanCoverageDifference, 0.5);
  assert.equal((await http(R(`/rag/experiments/${id}/run`), { method: "POST" })).status, 409);
  assert.equal((await http(R(`/rag/experiments/${id}`), { user: member })).status, 200);
  assert.equal((await http(R(`/rag/experiments/${id}`), { user: stranger })).status, 403);
  assert.equal((await http(R(`/impact/experiments/${id}`))).status, 404); // kind-scoped
  assert.equal((await http(R("/rag/experiments"))).json.data.items.length, 1);
});

test("RAG run failure is recorded as failed without invented results", async () => {
  llm.__setProviderForTests(fakeProvider(async () => { throw new Error("boom"); }));
  const id = (await http(R("/rag/experiments"), { method: "POST", body: { cases: [{ question: "What is the refund window?", expectedFacts: ["14 days"] }] } })).json.data.id;
  await http(R(`/rag/experiments/${id}/run`), { method: "POST" });
  const got = (await http(R(`/rag/experiments/${id}`))).json.data;
  assert.equal(got.status, "failed");
  assert.equal(got.results, null);
  assert.ok(got.error);
});

test("coverage and P/R/F1 calculations", () => {
  assert.equal(coverage("Refund in 14 DAYS.", ["14 days", "x|paid back"]).coverage, 0.5);
  const s = score(["a", "b", "c"], ["a", "b", "d", "e"]);
  assert.deepEqual([s.truePositives, s.falsePositives, s.falseNegatives, s.precision, s.recall], [2, 1, 2, 0.6667, 0.5]);
  assert.equal(s.f1, 0.5714);
  assert.equal(score([], ["a"]).f1, 0);
});

test("change-impact experiment: LLM-only vs graph-assisted with precision/recall/F1", async () => {
  const body = { title: "FR-001 change", cases: [{ requirementId: "FR-001", changeType: "modified", groundTruth: ["planning:T-1", "source_code:a.js"] }] };
  assert.equal((await http(R("/impact/experiments"), { method: "POST", body: { cases: [{ requirementId: "bad", groundTruth: ["planning:T-1"] }] } })).status, 422);
  const run = await http(R("/impact/experiments"), { method: "POST", body: { ...body, run: true } });
  assert.equal(run.status, 201, JSON.stringify(run.json));
  const d = run.json.data, c = d.results[0];
  assert.equal(d.status, "completed");
  assert.equal(llmCalls.length, 1);
  // graph-assisted finds both ground-truth artifacts via real traversal
  assert.deepEqual([c.graphAssisted.metrics.precision, c.graphAssisted.metrics.recall, c.graphAssisted.metrics.f1], [1, 1, 1]);
  assert.equal(c.graphAssisted.usedLlm, false);
  // fake LLM returned T-1, T-2 and a hallucinated key: TP=1 FP=2 FN=1
  assert.deepEqual(c.llmOnly.unknownKeysReturned, ["planning:GHOST"]);
  assert.deepEqual([c.llmOnly.metrics.truePositives, c.llmOnly.metrics.falsePositives, c.llmOnly.metrics.falseNegatives], [1, 2, 1]);
  assert.equal(c.llmOnly.metrics.precision, 0.3333);
  assert.equal(d.aggregate.graphAssisted.micro.f1, 1);
  assert.equal(d.aggregate.llmOnly.micro.recall, 0.5);
  // unknown requirement is skipped, not scored; all-skipped is an error
  const bad = await http(R("/impact/experiments"), { method: "POST", body: { cases: [{ requirementId: "FR-999", groundTruth: ["planning:T-1"] }], run: true } });
  assert.equal(bad.status, 422);
});

test("summary separates completed from pending; JSON and CSV export", async () => {
  let s = (await http(R("/summary"))).json.data;
  assert.match(s.ragEffectiveness.status, /^pending/);
  assert.match(s.changeImpact.status, /^pending/);
  assert.equal(s.mlExperiments.length, 3);
  assert.ok(s.methodology.ragEffectiveness && s.limitations.length);
  await http(R("/rag/experiments"), { method: "POST", body: { cases: [{ question: "What is the refund window?", expectedFacts: ["14 days"] }] } }); // stays pending
  await http(R("/impact/experiments"), { method: "POST", body: { cases: [{ requirementId: "FR-001", groundTruth: ["planning:T-1"] }], run: true } });
  s = (await http(R("/summary"))).json.data;
  assert.equal(s.ragEffectiveness.pending, 1);
  assert.equal(s.ragEffectiveness.completed, 0);
  assert.equal(s.changeImpact.status, "completed");
  assert.equal(s.history.length, 2);
  const j = await http(R("/export?format=json"));
  assert.equal(j.status, 200);
  assert.ok(j.res.headers.get("content-disposition").includes("research-"));
  assert.equal(j.json.experiments.length, 2);
  const csv = await http(R("/export?format=csv"), { raw: true });
  const text = await csv.res.text();
  assert.match(csv.res.headers.get("content-type"), /text\/csv/);
  assert.ok(text.startsWith("section,experiment_id,status,case,method,metric,value"));
  assert.ok(text.includes("ml,defect_v1,completed,test,trained (selected):Random Forest,f1,0.4495"));
  assert.ok(/rag,[a-f0-9]+,pending,,,,\n/.test(text));
  assert.ok(/impact,[a-f0-9]+,completed,1,graphAssisted,f1,0.6667/.test(text));
  assert.equal((await http(R("/export?format=xml"))).status, 422);
  assert.equal((await http(R("/export"), { user: stranger })).status, 403);
});
