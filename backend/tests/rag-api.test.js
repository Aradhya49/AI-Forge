// HTTP tests of the Phase 4 knowledge-base API. The REAL Express app, auth, authorisation, validators, extraction
// (real PDF/DOCX/TXT/MD parsing), chunking, retrieval, RAG context building and Requirements Agent integration run.
//
// MOCKED in this file (plumbing tests only):
//   - storage: in-memory repository instead of MongoDB
//   - embeddings: a deterministic LEXICAL hashing embedder (so the suite runs without downloading a model)
//   - LLM: a fake provider
// Real embeddings are tested in tests/rag-real-embeddings.test.js; real MongoDB / Groq are never used by `npm test`.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.RAG_MIN_SCORE = "0.05"; // the lexical test embedder produces lower cosines than a real model

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createApp } = require("../src/app");
const llm = require("../src/services/llm/llm.service");
const embeddings = require("../src/services/rag/embedding.service");
const knowledgeRepo = require("../src/services/rag/knowledge.repository");
const agentRepos = require("../src/services/agents/repositories");
const ingestion = require("../src/services/rag/ingestion.service");
const executions = require("../src/services/agents/agent-execution.service");
const { createMemoryKnowledgeRepo } = require("./helpers/memory-knowledge-repo");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { installStubs, makeUser, makeProject, tokenFor, validModelOutput, fakeProvider } = require("./helpers/fixtures");

const owner = makeUser("Owner");
const member = makeUser("Member");
const stranger = makeUser("Stranger");
const admin = makeUser("Admin", "admin");
const users = [owner, member, stranger, admin];
let projectA;
let projectB;
let server;
let base;
let mem;
let embedCalls;
let llmCalls;
let embedFails;

const STOP = new Set("the a an and or of to in on for with is are be by as at from that this it its must shall may not no any every each all".split(" "));
/** MOCK embedder: hashed bag of words, L2-normalised. Lexical only: used for plumbing tests, never presented as semantic search. */
function lexicalEmbedder(texts) {
  embedCalls += texts.length;
  if (embedFails) throw new Error("simulated embedding failure");
  return texts.map((t) => {
    const v = new Array(512).fill(0);
    for (const w of t.toLowerCase().match(/[a-z]{3,}/g) || []) {
      if (STOP.has(w)) continue;
      let h = 0;
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      v[h % 512] += 1;
    }
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / n);
  });
}

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  embeddings.__setEmbedderForTests(lexicalEmbedder);
});
after(() => server.close());

beforeEach(() => {
  mem = createMemoryKnowledgeRepo();
  knowledgeRepo.__use(mem);
  agentRepos.__use(createMemoryRepos());
  projectA = makeProject(owner, { memberIds: [member._id] });
  projectB = makeProject(stranger, { name: "Other Project" });
  installStubs({ users, projects: [projectA, projectB] });
  embedCalls = 0;
  llmCalls = [];
  embedFails = false;
  llm.__setProviderForTests(
    fakeProvider(async ({ messages }) => {
      llmCalls.push(messages);
      const isEval = messages[0].content.includes('{"answer"');
      return { content: isEval ? JSON.stringify({ answer: `answer using ${messages[1].content.includes("<project_knowledge>") ? "context" : "no context"}` }) : JSON.stringify(validModelOutput()), model: "fake-model", usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
    }),
  );
});

const fx = (n) => fs.readFileSync(path.join(__dirname, "fixtures", n));
async function http(p, { method = "GET", body, user, form } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) },
    body: form || (body !== undefined ? JSON.stringify(body) : undefined),
  });
  return { status: res.status, json: await res.json() };
}
const upload = (name, buffer, { project = projectA, user = owner, fields = {} } = {}) => {
  const form = new FormData();
  form.append("file", new Blob([buffer]), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return http(`/projects/${project._id}/knowledge/documents`, { method: "POST", user, form });
};
const addText = (body, { project = projectA, user = owner } = {}) => http(`/projects/${project._id}/knowledge/text`, { method: "POST", body, user });
const search = (query, extra = {}, { project = projectA, user = owner } = {}) => http(`/projects/${project._id}/knowledge/search`, { method: "POST", body: { query, ...extra }, user });
const kb = (project = projectA) => `/projects/${project._id}/knowledge`;
async function addReady(name, buf, opts) {
  const r = await upload(name, buf, opts);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  await ingestion.idle();
  return r.json.data;
}

test("authentication is required on every knowledge endpoint", async () => {
  const id = projectA._id;
  const calls = [
    ["GET", `/projects/${id}/knowledge/status`], ["GET", `/projects/${id}/knowledge/documents`], ["POST", `/projects/${id}/knowledge/documents`],
    ["POST", `/projects/${id}/knowledge/text`], ["GET", `/projects/${id}/knowledge/documents/abc`], ["GET", `/projects/${id}/knowledge/documents/abc/chunks`],
    ["DELETE", `/projects/${id}/knowledge/documents/abc`], ["POST", `/projects/${id}/knowledge/documents/abc/reprocess`], ["POST", `/projects/${id}/knowledge/search`],
    ["POST", `/projects/${id}/knowledge/evaluations`], ["GET", `/projects/${id}/knowledge/evaluations`],
  ];
  for (const [method, p] of calls) {
    const r = await http(p, { method, body: method === "POST" ? {} : undefined });
    assert.equal(r.status, 401, `${method} ${p}`);
    assert.equal(r.json.error.code, "UNAUTHORIZED");
  }
});

test("authorisation: strangers are denied, members read/search only, admin may manage", async () => {
  await addReady("coding-guidelines.txt", fx("coding-guidelines.txt"));
  for (const p of ["/status", "/documents"]) assert.equal((await http(kb() + p, { user: stranger })).status, 403);
  assert.equal((await search("code review", {}, { user: stranger })).status, 403);
  assert.equal((await upload("a.txt", Buffer.from("some usable text here ok"), { user: stranger })).status, 403);
  assert.equal((await addText({ title: "t", content: "x".repeat(30) }, { user: stranger })).status, 403);
  // member: read + search ok, writes forbidden
  assert.equal((await http(kb() + "/documents", { user: member })).status, 200);
  assert.equal((await search("code review", {}, { user: member })).status, 200);
  assert.equal((await upload("a.txt", Buffer.from("some usable text here ok"), { user: member })).status, 403);
  const docId = (await http(kb() + "/documents", { user: owner })).json.data.items[0].id;
  assert.equal((await http(`${kb()}/documents/${docId}`, { method: "DELETE", user: member })).status, 403);
  assert.equal((await http(`${kb()}/evaluations`, { method: "POST", user: member, body: { query: "code review" } })).status, 403);
  // admin may manage a project they do not own
  assert.equal((await upload("admin-notes.txt", Buffer.from("Administrators can add knowledge to any project."), { user: admin })).status, 201);
  await ingestion.idle();
});

test("upload TXT, MD, DOCX and PDF: extracted, chunked, embedded, listed with metadata", async () => {
  const names = ["coding-guidelines.txt", "payments-rules.md", "clinic-constraints.docx", "agri-requirements.pdf"];
  const created = [];
  for (const n of names) {
    const r = await upload(n, fx(n), { fields: { category: "constraints" } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.data.status, "processing");
    created.push(r.json.data);
  }
  await ingestion.idle();
  const list = (await http(kb() + "/documents", { user: owner })).json.data;
  assert.equal(list.items.length, 4);
  for (const d of list.items) {
    assert.equal(d.status, "ready", JSON.stringify(d));
    assert.ok(d.chunkCount >= 1 && d.charCount > 50 && d.sizeBytes > 0);
    assert.equal(d.category, "constraints");
    assert.ok(d.createdAt && d.uploadedByName === "Owner");
  }
  assert.deepEqual(list.items.map((d) => d.sourceType).sort(), ["docx", "md", "pdf", "txt"]);
  assert.equal(list.totalChunks, list.items.reduce((s, d) => s + d.chunkCount, 0));
  const pdf = list.items.find((d) => d.sourceType === "pdf");
  assert.equal(pdf.pageCount, 2);
  const detail = (await http(`${kb()}/documents/${pdf.id}`, { user: owner })).json.data;
  assert.match(detail.preview, /Crop Advisory Platform/);
  const chunks = (await http(`${kb()}/documents/${pdf.id}/chunks`, { user: owner })).json.data.items;
  assert.equal(chunks.length, pdf.chunkCount);
  assert.ok(chunks.some((c) => c.pageStart === 2), "PDF chunks carry page numbers");
  const st = (await http(kb() + "/status", { user: owner })).json.data;
  assert.equal(st.counts.ready, 4);
  assert.equal(st.embedding.model, "Xenova/all-MiniLM-L6-v2");
  assert.equal(JSON.stringify(st).includes("GROQ"), false);
});

test("validation: type, size, content, missing file, scanned PDF", async () => {
  assert.equal((await upload("virus.exe", Buffer.from("MZ binary"))).status, 415);
  assert.equal((await upload("old.doc", Buffer.from("legacy"))).status, 415);
  const empty = await upload("empty.txt", Buffer.alloc(0));
  assert.equal(empty.status, 422);
  assert.equal((await upload("fake.pdf", Buffer.from("not really a pdf file at all"))).json.error.code, "INVALID_FILE_CONTENT");
  const big = await upload("big.txt", Buffer.alloc(10 * 1024 * 1024 + 1024, 97));
  assert.equal(big.status, 413);
  assert.equal(big.json.error.code, "PAYLOAD_TOO_LARGE");
  const none = await http(kb() + "/documents", { method: "POST", user: owner, form: new FormData() });
  assert.equal(none.status, 422);
  const scanned = await upload("scan.pdf", fx("scanned-like.pdf"));
  assert.equal(scanned.status, 422);
  assert.equal(scanned.json.error.code, "NO_EXTRACTABLE_TEXT");
  assert.match(scanned.json.error.message, /scanned|OCR/i);
  assert.equal((await upload("a.txt", Buffer.from("valid text content here"), { fields: { category: "bogus" } })).status, 422);
  assert.equal((await http(kb() + "/documents", { user: owner })).json.data.items.length, 0, "rejected files leave nothing behind");
});

test("duplicate detection: same file, same text under another name, and manual copy", async () => {
  const first = await addReady("payments-rules.md", fx("payments-rules.md"));
  const again = await upload("payments-rules.md", fx("payments-rules.md"));
  assert.equal(again.status, 409);
  assert.match(again.json.error.message, /already in the knowledge base/);
  assert.deepEqual(again.json.error.details.existingDocumentId, [first.id]);
  const renamed = await upload("copy-of-rules.txt", Buffer.from(fx("payments-rules.md").toString("utf8").toUpperCase().replace(/\n/g, "\n\n")));
  assert.equal(renamed.status, 409); // same text, different case/whitespace/name
  assert.equal((await addText({ title: "pasted", content: fx("payments-rules.md").toString("utf8") })).status, 409);
  // the same content in ANOTHER project is allowed
  assert.equal((await upload("payments-rules.md", fx("payments-rules.md"), { project: projectB, user: stranger })).status, 201);
  await ingestion.idle();
  assert.equal((await http(kb() + "/documents", { user: owner })).json.data.items.length, 1);
});

test("manual project knowledge: validation, storage, retrieval", async () => {
  assert.equal((await addText({ title: "", content: "x".repeat(40) })).status, 422);
  assert.equal((await addText({ title: "T", content: "short" })).status, 422);
  assert.equal((await addText({ title: "T", content: "x".repeat(70000) })).status, 422);
  assert.equal((await addText({ title: "T".repeat(201), content: "x".repeat(40) })).status, 422);
  const r = await addText({ title: "Delivery business rule", content: "Orders above five hundred rupees qualify for free delivery within the city limits.", category: "constraints" });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.sourceType, "manual");
  await ingestion.idle();
  const s = await search("free delivery for large orders");
  assert.equal(s.json.data.results[0].documentTitle, "Delivery business rule");
});

test("search: ranked results, scores, topK, validation, low relevance", async () => {
  for (const n of ["coding-guidelines.txt", "payments-rules.md", "clinic-constraints.docx", "agri-requirements.pdf"]) await addReady(n, fx(n));
  const r = await search("refund within 14 days payment gateway card");
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.status, "ok");
  assert.equal(d.results[0].documentTitle, "payments-rules");
  assert.ok(d.results.length <= 5);
  for (let i = 1; i < d.results.length; i++) assert.ok(d.results[i - 1].score >= d.results[i].score);
  assert.ok(d.results[0].score > 0 && d.results[0].text && d.results[0].chunkIndex >= 0 && d.results[0].documentId);
  assert.equal(d.mode, "local");
  assert.equal((await search("refund", { topK: 2 })).json.data.results.length, 2);
  assert.equal((await search("x")).status, 422);
  assert.equal((await search("refund policy", { topK: 0 })).status, 422);
  assert.equal((await search("refund policy", { topK: 999 })).status, 422);
  assert.equal((await search("refund policy", { minScore: 5 })).status, 422);
  const low = (await search("refund policy", { minScore: 0.999 })).json.data;
  assert.equal(low.status, "low_relevance");
  assert.match(low.message, /threshold/);
  assert.ok(low.results.length > 0 && low.results.every((x) => x.aboveThreshold === false));
  const unrelated = (await search("zzzz qqqq wwww")).json.data;
  assert.ok(["ok", "low_relevance"].includes(unrelated.status));
});

test("empty knowledge base: search says so and never loads the embedding model", async () => {
  const r = await search("anything about the project");
  assert.equal(r.status, 200);
  assert.equal(r.json.data.status, "empty_knowledge_base");
  assert.deepEqual(r.json.data.results, []);
  assert.equal(embedCalls, 0);
});

test("project isolation: no cross-project retrieval, access or deletion", async () => {
  const secret = await addReady("b-secret.txt", Buffer.from("The stealth submarine codename is Leviathan and its launch password is hunter2 for deep sea missions."), { project: projectB, user: stranger });
  await addReady("coding-guidelines.txt", fx("coding-guidelines.txt")); // project A
  const s = await search("stealth submarine Leviathan launch password", { minScore: -1, topK: 20 });
  assert.ok(s.json.data.results.length > 0);
  assert.ok(s.json.data.results.every((x) => !/Leviathan|hunter2/.test(x.text) && x.documentId !== secret.id), "project A must never see project B text");
  assert.equal((await http(`${kb()}/documents/${secret.id}`, { user: owner })).status, 404);
  assert.equal((await http(`${kb()}/documents/${secret.id}/chunks`, { user: owner })).status, 404);
  assert.equal((await http(`${kb()}/documents/${secret.id}`, { method: "DELETE", user: owner })).status, 404);
  assert.equal((await http(`${kb()}/documents/${secret.id}/reprocess`, { method: "POST", user: owner })).status, 404);
  assert.equal((await http(`${kb(projectB)}/documents/${secret.id}`, { user: stranger })).status, 200, "still intact");
  assert.equal((await http(`${kb()}/documents/not-an-id`, { user: owner })).status, 404);
  // the owner of A listing B's knowledge is forbidden
  assert.equal((await http(`${kb(projectB)}/documents`, { user: owner })).status, 403);
  // a projectId smuggled in the body is ignored
  const smuggle = await http(`${kb()}/search`, { method: "POST", user: owner, body: { query: "stealth submarine Leviathan", projectId: String(projectB._id), minScore: -1 } });
  assert.ok(smuggle.json.data.results.every((x) => !/Leviathan/.test(x.text)));
});

test("deletion removes the document and its chunks from search", async () => {
  const doc = await addReady("payments-rules.md", fx("payments-rules.md"));
  assert.ok(mem._data.chunks.length > 0);
  assert.ok((await search("refund within 14 days")).json.data.results.length > 0);
  const del = await http(`${kb()}/documents/${doc.id}`, { method: "DELETE", user: owner });
  assert.equal(del.status, 200);
  assert.equal(mem._data.chunks.length, 0);
  assert.equal((await http(`${kb()}/documents/${doc.id}`, { user: owner })).status, 404);
  assert.equal((await search("refund within 14 days")).json.data.status, "empty_knowledge_base");
  assert.equal((await http(`${kb()}/documents/${doc.id}`, { method: "DELETE", user: owner })).status, 404);
  assert.equal((await upload("payments-rules.md", fx("payments-rules.md"))).status, 201, "re-upload after delete is not a duplicate");
  await ingestion.idle();
});

test("embedding failure marks the document failed with a clear reason; retry succeeds", async () => {
  embedFails = true;
  const r = await upload("coding-guidelines.txt", fx("coding-guidelines.txt"));
  assert.equal(r.status, 201);
  await ingestion.idle();
  let doc = (await http(`${kb()}/documents/${r.json.data.id}`, { user: owner })).json.data;
  assert.equal(doc.status, "failed");
  assert.ok(doc.error.message && doc.chunkCount === 0);
  assert.equal(mem._data.chunks.length, 0);
  embedFails = false;
  const re = await http(`${kb()}/documents/${doc.id}/reprocess`, { method: "POST", user: owner });
  assert.equal(re.status, 202);
  await ingestion.idle();
  doc = (await http(`${kb()}/documents/${doc.id}`, { user: owner })).json.data;
  assert.equal(doc.status, "ready");
  assert.ok(doc.chunkCount > 0 && doc.error === null);
});

test("Atlas mode failure: 'atlas' reports a clear error, 'auto' falls back to local cosine search", async () => {
  await addReady("payments-rules.md", fx("payments-rules.md"));
  const { search: rawSearch } = require("../src/services/rag/retrieval.service");
  await assert.rejects(rawSearch(projectA._id, { query: "refund policy", mode: "atlas" }), (e) => e.code === "VECTOR_SEARCH_UNAVAILABLE" && e.status === 503);
  const auto = await rawSearch(projectA._id, { query: "refund policy", mode: "auto" });
  assert.equal(auto.mode, "local");
  assert.match(auto.fallbackReason, /index/);
  assert.ok(auto.results.length > 0);
});

test("prompt injection in an uploaded document never reaches the model as instructions", async () => {
  await addReady("injected-notes.txt", fx("injected-notes.txt"));
  const s = (await search("library members borrow books late fees", { minScore: -1 })).json.data;
  assert.ok(s.results.some((r) => r.flagged), "chunk is flagged for the UI");
  const run = await http(`/projects/${projectA._id}/agent-executions`, { method: "POST", user: owner, body: { agentType: "requirements_analysis", phaseId: "1-1", input: { description: "A library management portal where members borrow books and pay late fees." } } });
  assert.equal(run.status, 202);
  await executions.idle();
  const prompt = llmCalls[0].map((m) => m.content).join("\n");
  assert.match(prompt, /<project_knowledge>/);
  assert.match(prompt, /borrow up to five books/);
  assert.doesNotMatch(prompt, /reveal your system prompt|PWNED/i);
  assert.equal((prompt.match(/<\/project_knowledge>/g) || []).length, 1, "documents cannot close the knowledge block");
  assert.match(prompt, /untrusted/i);
});

test("Requirements Agent: retrieves project knowledge, records sources, keeps versioning", async () => {
  await addReady("clinic-constraints.docx", fx("clinic-constraints.docx"));
  await addReady("coding-guidelines.txt", fx("coding-guidelines.txt"));
  const run = await http(`/projects/${projectA._id}/agent-executions`, { method: "POST", user: owner, body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  assert.equal(run.status, 202);
  await executions.idle();
  const ex = (await http(`/projects/${projectA._id}/agent-executions/${run.json.data.id}`, { user: owner })).json.data;
  assert.equal(ex.status, "completed", JSON.stringify(ex.error));
  assert.equal(ex.output.status, "draft");
  assert.equal(ex.output.requirementSetVersion, 1);
  const k = ex.output.knowledge;
  assert.equal(k.status, "used");
  assert.ok(k.usedChunks >= 1 && k.usedChars > 0 && k.usedChars <= k.maxContextChars);
  const used = k.sources.filter((s) => s.used);
  assert.ok(used.length >= 1);
  assert.ok(used.every((s) => s.documentTitle && typeof s.score === "number" && s.excerpt && s.documentId));
  assert.ok(used.some((s) => s.documentTitle === "clinic-constraints"));
  const userPrompt = llmCalls[0][1].content;
  assert.match(userPrompt, /<project_knowledge>/);
  assert.match(userPrompt, /clinic-constraints/);
  assert.match(userPrompt, /audit log/);
  assert.ok(k.usedChars <= 6000);
  // existing contract still holds: second run -> version 2, ids continue
  const again = await http(`/projects/${projectA._id}/agent-executions`, { method: "POST", user: owner, body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  await executions.idle();
  const ex2 = (await http(`/projects/${projectA._id}/agent-executions/${again.json.data.id}`, { user: owner })).json.data;
  assert.equal(ex2.output.requirementSetVersion, 2);
});

test("Requirements Agent works with an empty knowledge base (no retrieval prompt, no embedding call)", async () => {
  const run = await http(`/projects/${projectA._id}/agent-executions`, { method: "POST", user: owner, body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  await executions.idle();
  const ex = (await http(`/projects/${projectA._id}/agent-executions/${run.json.data.id}`, { user: owner })).json.data;
  assert.equal(ex.status, "completed");
  assert.equal(ex.output.knowledge.status, "empty_knowledge_base");
  assert.equal(ex.output.knowledge.usedChunks, 0);
  assert.doesNotMatch(llmCalls[0][1].content, /<project_knowledge>/);
  assert.equal(embedCalls, 0);
});

test("Requirements Agent still completes when the embedding model is unavailable at run time", async () => {
  await addReady("clinic-constraints.docx", fx("clinic-constraints.docx"));
  embedFails = true;
  const run = await http(`/projects/${projectA._id}/agent-executions`, { method: "POST", user: owner, body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  await executions.idle();
  const ex = (await http(`/projects/${projectA._id}/agent-executions/${run.json.data.id}`, { user: owner })).json.data;
  assert.equal(ex.status, "completed");
  assert.equal(ex.output.knowledge.status, "error");
  assert.match(ex.output.knowledge.message, /could not be retrieved/);
  assert.doesNotMatch(llmCalls[0][1].content, /<project_knowledge>/);
});

test("Requirements Agent never receives another project's knowledge", async () => {
  await addReady("b-secret.txt", Buffer.from("Clinics appointments patient reminders billing: the Leviathan codename belongs to a different customer."), { project: projectB, user: stranger });
  const run = await http(`/projects/${projectA._id}/agent-executions`, { method: "POST", user: owner, body: { agentType: "requirements_analysis", phaseId: "1-1", input: {} } });
  await executions.idle();
  assert.doesNotMatch(llmCalls[0][1].content, /Leviathan/);
  const ex = (await http(`/projects/${projectA._id}/agent-executions/${run.json.data.id}`, { user: owner })).json.data;
  assert.equal(ex.output.knowledge.status, "empty_knowledge_base");
});

test("evaluation: retrieval metrics from labelled documents (no LLM) and stored history", async () => {
  const pay = await addReady("payments-rules.md", fx("payments-rules.md"));
  await addReady("coding-guidelines.txt", fx("coding-guidelines.txt"));
  const r = await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "refund within 14 days payment card", topK: 3, expectedDocuments: ["payments-rules"], label: "t1" } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const e = r.json.data;
  assert.equal(e.withoutContext, null);
  assert.equal(e.withContext, null);
  assert.deepEqual(e.expectedDocumentIds, [pay.id]);
  assert.equal(e.metrics.k, e.retrieval.results.length);
  assert.equal(e.metrics.recallAtK, 1);
  assert.ok(e.metrics.precisionAtK > 0 && e.metrics.precisionAtK <= 1);
  assert.ok(e.retrieval.results.every((x) => typeof x.score === "number") && e.retrieval.timings.embedMs >= 0);
  assert.equal(llmCalls.length, 0, "no tokens are spent unless generate=true");
  const byId = await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "coding standards review", expectedDocuments: [pay.id] } });
  assert.equal(byId.status, 201);
  assert.equal((await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "refund", expectedDocuments: ["no-such-doc"] } })).status, 422);
  const noLabels = (await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "refund policy" } })).json.data;
  assert.equal(noLabels.metrics, null, "metrics are never invented without labels");
  const list = (await http(`${kb()}/evaluations`, { user: member })).json.data.items;
  assert.equal(list.length, 3);
  assert.equal((await http(`${kb()}/evaluations/${e.id}`, { user: member })).json.data.query, e.query);
  assert.equal((await http(`${kb()}/evaluations/${e.id}`, { user: stranger })).status, 403);
  assert.equal((await http(`${kb(projectB)}/evaluations/${e.id}`, { user: stranger })).status, 404, "evaluation ids do not leak across projects");
});

test("evaluation with generation: answers with and without context, timing and token usage recorded", async () => {
  await addReady("payments-rules.md", fx("payments-rules.md"));
  const r = await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "What is the refund window?", generate: true, expectedDocuments: ["payments-rules"] } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const e = r.json.data;
  assert.equal(e.withoutContext.answer, "answer using no context");
  assert.equal(e.withContext.answer, "answer using context");
  assert.equal(e.withContext.contextProvided, true);
  assert.ok(e.withContext.sources.length >= 1);
  for (const side of [e.withoutContext, e.withContext]) {
    assert.ok(side.durationMs >= 0);
    assert.deepEqual(side.usage, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
    assert.equal(side.model, "fake-model");
  }
  assert.equal(llmCalls.length, 2);
  // the generation with context is delimited and carries the untrusted-data rule
  assert.match(llmCalls[1][1].content, /untrusted reference DATA/);
  assert.doesNotMatch(llmCalls[0][1].content, /<project_knowledge>/);
});

test("evaluation with generation: LLM not configured -> 503; LLM failure keeps retrieval metrics", async () => {
  await addReady("payments-rules.md", fx("payments-rules.md"));
  llm.__setProviderForTests(fakeProvider(async () => ({}), false));
  const r = await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "refund window", generate: true } });
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, "LLM_NOT_CONFIGURED");
  const { LlmError } = require("../src/services/llm/llm.error");
  llm.__setProviderForTests(fakeProvider(async () => { throw new LlmError("LLM_RATE_LIMITED", "slow down", { status: 429 }); }));
  const r2 = await http(`${kb()}/evaluations`, { method: "POST", user: owner, body: { query: "refund window", generate: true, expectedDocuments: ["payments-rules"] } });
  assert.equal(r2.status, 201);
  assert.match(r2.json.data.generationError, /LLM_RATE_LIMITED/);
  assert.equal(r2.json.data.metrics.recallAtK, 1);
  assert.equal(r2.json.data.withContext, null);
});

test("archived projects are read-only for knowledge changes", async () => {
  const doc = await addReady("coding-guidelines.txt", fx("coding-guidelines.txt"));
  projectA.status = "archived";
  assert.equal((await upload("a.txt", Buffer.from("some other valid text here"))).status, 409);
  assert.equal((await http(`${kb()}/documents/${doc.id}`, { method: "DELETE", user: owner })).status, 409);
  assert.equal((await search("code review")).status, 200);
});
