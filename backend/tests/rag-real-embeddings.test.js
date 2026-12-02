// REAL embedding model test (Transformers.js + ONNX Runtime, all-MiniLM-L6-v2). Real PDF/DOCX/TXT/MD parsing and real cosine retrieval.
// Still in-memory storage (no MongoDB) and a fake LLM. Skipped unless explicitly enabled, so `npm test` never triggers a model download:
//   PowerShell:  $env:RAG_TEST_REAL_EMBEDDINGS="1"; npm test -- tests/rag-real-embeddings.test.js
//   (needs the model: run `npm run rag:warmup` once, or set RAG_LOCAL_MODEL_PATH to a folder that already contains it)
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
const enabled = process.env.RAG_TEST_REAL_EMBEDDINGS === "1";

const { test, before, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const skip = enabled ? false : "set RAG_TEST_REAL_EMBEDDINGS=1 to run (needs the embedding model)";
let ingestion, ragService, retrieval, knowledgeRepo, embeddings, mem, createMemoryKnowledgeRepo, evaluation;
const fx = (n) => fs.readFileSync(path.join(__dirname, "fixtures", n));
const owner = { _id: "a".repeat(24), name: "Owner", role: "developer" };
const projA = { _id: "b".repeat(24), name: "Proj A", ownerId: owner._id, memberIds: [], status: "active" };
const projB = { _id: "c".repeat(24), name: "Proj B", ownerId: owner._id, memberIds: [], status: "active" };

before(async () => {
  if (!enabled) return;
  ingestion = require("../src/services/rag/ingestion.service");
  ragService = require("../src/services/rag/rag.service");
  retrieval = require("../src/services/rag/retrieval.service");
  knowledgeRepo = require("../src/services/rag/knowledge.repository");
  embeddings = require("../src/services/rag/embedding.service");
  evaluation = require("../src/services/rag/evaluation.service");
  ({ createMemoryKnowledgeRepo } = require("./helpers/memory-knowledge-repo"));
  const Project = require("../src/models/Project");
  Project.findById = (id) => { const p = [projA, projB].find((x) => String(x._id) === String(id)); return Promise.resolve(p || null); };
});

beforeEach(() => {
  if (!enabled) return;
  mem = createMemoryKnowledgeRepo();
  knowledgeRepo.__use(mem);
});

async function loadCorpus() {
  const files = ["agri-requirements.pdf", "clinic-constraints.docx", "payments-rules.md", "coding-guidelines.txt"];
  const ids = {};
  for (const f of files) {
    const doc = await ingestion.addFile(owner, projA._id, { originalname: f, buffer: fx(f) });
    ids[f] = doc.id;
  }
  await ingestion.idle();
  for (const f of files) assert.equal((await knowledgeRepo.documents.findById(ids[f])).status, "ready", f);
  return ids;
}

test("real model produces 384-d unit vectors and ranks paraphrases above unrelated text", { skip }, async () => {
  const [a, b, c] = await embeddings.embedTexts(["Farmers photograph sick leaves to find plant diseases", "Crop infection detection from pictures of foliage", "Quarterly invoice tax calculation"]);
  assert.equal(a.length, 384);
  assert.ok(Math.abs(Math.sqrt(a.reduce((s, x) => s + x * x, 0)) - 1) < 1e-3);
  const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
  assert.ok(dot(a, b) > 0.4, `paraphrase similarity ${dot(a, b)}`);
  assert.ok(dot(a, b) > dot(a, c) + 0.2, "paraphrase must beat unrelated text by a clear margin");
});

test("semantic retrieval finds the right document WITHOUT shared keywords", { skip }, async () => {
  const ids = await loadCorpus();
  const cases = [
    ["How should we protect sensitive medical information from unauthorised staff?", "clinic-constraints.docx"],
    ["What happens if a customer wants their money back?", "payments-rules.md"],
    ["identifying crop sickness from pictures taken by growers with unreliable internet", "agri-requirements.pdf"],
    ["rules for reviewing and merging developer contributions", "coding-guidelines.txt"],
  ];
  const rows = [];
  for (const [q, expected] of cases) {
    const r = await retrieval.search(projA._id, { query: q, topK: 3, minScore: 0.2 });
    rows.push({ q, top: r.results[0].documentId === ids[expected], score: r.results[0].score, ms: r.timings.embedMs + r.timings.searchMs });
    assert.equal(r.results[0].documentId, ids[expected], `"${q}" -> wrong top document (scores ${r.results.map((x) => x.score)})`);
    assert.ok(r.results[0].score >= 0.2 && r.status === "ok");
  }
  console.log("      real-embedding top-1 results:", JSON.stringify(rows.map((x) => ({ score: x.score, ms: x.ms }))));
});

test("real-embedding Precision@K / Recall@K on a small labelled set (measured, not estimated)", { skip }, async () => {
  const ids = await loadCorpus();
  const labelled = [
    ["protect patient data", "clinic-constraints.docx"], ["refund rules", "payments-rules.md"], ["pesticide advice for farmers", "agri-requirements.pdf"],
    ["code review process", "coding-guidelines.txt"], ["double booking of doctors", "clinic-constraints.docx"], ["currency and invoices", "payments-rules.md"],
  ];
  let p = 0, r = 0;
  for (const [q, f] of labelled) {
    const res = await retrieval.search(projA._id, { query: q, topK: 3, minScore: -1 });
    const m = evaluation.computeMetrics(res.results, [ids[f]]);
    p += m.precisionAtK; r += m.recallAtK;
  }
  const meanP = p / labelled.length, meanR = r / labelled.length;
  console.log(`      mean Precision@3 = ${meanP.toFixed(3)}, mean Recall@3 = ${meanR.toFixed(3)} over ${labelled.length} labelled queries (tiny corpus: indicative only)`);
  assert.ok(meanR >= 0.8, `Recall@3 ${meanR}`);
});

test("real embeddings: empty KB skips the model, low relevance is reported, projects are isolated", { skip }, async () => {
  const empty = await retrieval.search(projB._id, { query: "anything about payments" });
  assert.equal(empty.status, "empty_knowledge_base");
  await loadCorpus(); // project A only
  const b = await retrieval.search(projB._id, { query: "refund policy for payments" });
  assert.equal(b.status, "empty_knowledge_base", "project B must not see project A's documents");
  const off = await retrieval.search(projA._id, { query: "quantum chromodynamics of neutron stars", topK: 3 });
  assert.equal(off.status, "low_relevance");
  const g = await ragService.getGroundingContext({ _id: projA._id }, { query: "quantum chromodynamics of neutron stars", topK: 3 });
  assert.equal(g.items.length, 0, "low-relevance passages are never sent to the LLM");
  assert.equal(g.trace.status, "low_relevance");
});
