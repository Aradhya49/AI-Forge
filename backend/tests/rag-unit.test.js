// Pure unit tests (no database, no network, no embedding model): cleaning, chunking, extraction, prompt guard, vector math, metrics.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { cleanText, contentHash } = require("../src/services/rag/text-clean");
const { chunkText } = require("../src/services/rag/chunker");
const { validateFile, extractText } = require("../src/services/rag/extract.service");
const { sanitizeChunkText, renderKnowledgeBlock, looksLikeInjection } = require("../src/services/rag/prompt-guard");
const { cosine, topK } = require("../src/services/rag/vector-math");
const { computeMetrics } = require("../src/services/rag/evaluation.service");
const { assembleContext } = require("../src/services/rag/rag.service");

const fx = (n) => fs.readFileSync(path.join(__dirname, "fixtures", n));
const file = (name, buffer) => ({ originalname: name, buffer });

test("cleanText: line endings, hyphenation, control chars, blank runs", () => {
  assert.equal(cleanText("exam-\nple\r\n\r\n\r\n\r\nnext\u0000 line  "), "example\n\nnext line");
  assert.equal(cleanText("a\nb", { joinWrappedLines: false }), "a\nb");
  assert.equal(cleanText("the quick\nbrown fox.\nNew sentence", { joinWrappedLines: true }), "the quick brown fox.\nNew sentence");
});

test("contentHash ignores case and whitespace but not content", () => {
  assert.equal(contentHash("Hello   World\n"), contentHash("hello world"));
  assert.notEqual(contentHash("hello world"), contentHash("hello worlds"));
});

test("chunker: bounded size, exact offsets, overlap, full coverage", () => {
  const sentences = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} describes requirement ${i} of the system in some detail.`);
  const text = sentences.join(" ");
  const chunks = chunkText(text, { size: 300, overlap: 80 });
  assert.ok(chunks.length > 5);
  for (const c of chunks) {
    assert.ok(c.text.length <= 300, `chunk ${c.index} is ${c.text.length} chars`);
    assert.equal(c.text, text.slice(c.charStart, c.charEnd));
  }
  assert.equal(chunks[0].charStart, 0);
  assert.equal(chunks.at(-1).charEnd, text.length);
  let overlapping = 0;
  for (let i = 1; i < chunks.length; i++) {
    assert.ok(chunks[i].charStart > chunks[i - 1].charStart, "must make progress");
    assert.ok(chunks[i].charStart <= chunks[i - 1].charEnd, "no gaps between chunks");
    if (chunks[i].charStart < chunks[i - 1].charEnd) overlapping++;
  }
  assert.ok(overlapping >= chunks.length - 2, "consecutive chunks overlap");
});

test("chunker: respects paragraphs, splits one huge unpunctuated line, empty input", () => {
  const paras = chunkText("First paragraph about login.\n\nSecond paragraph about billing.", { size: 40, overlap: 0 });
  assert.equal(paras.length, 2);
  assert.equal(paras[0].text, "First paragraph about login.");
  const long = chunkText("word ".repeat(1000), { size: 200, overlap: 20 });
  assert.ok(long.length >= 25 && long.every((c) => c.text.length <= 200));
  assert.deepEqual(chunkText("   \n  "), []);
  assert.equal(chunkText("x".repeat(1000), { size: 200, overlap: 0 }).length, 5); // token longer than size is hard-cut
});

test("chunker: stops early beyond maxChunks (caller rejects oversized documents)", () => {
  assert.ok(chunkText("word ".repeat(5000), { size: 200, overlap: 0, maxChunks: 10 }).length > 10);
});

test("extract: txt, md, docx and text PDF (with page numbers)", async () => {
  const t = validateFile(file("coding-guidelines.txt", fx("coding-guidelines.txt")));
  assert.equal(t.sourceType, "txt");
  assert.match((await extractText(fx("coding-guidelines.txt"), "txt")).text, /ESLint/);
  assert.match((await extractText(fx("payments-rules.md"), "md")).text, /PCI-DSS/);
  assert.match((await extractText(fx("clinic-constraints.docx"), "docx")).text, /audit log/);
  const pdf = await extractText(fx("agri-requirements.pdf"), "pdf");
  assert.match(pdf.text, /smallholder farmers/);
  assert.equal(pdf.pageCount, 2);
  assert.deepEqual(pdf.pageOffsets.map((o) => o.page), [1, 2]);
  assert.ok(pdf.text.indexOf("3. Constraints") >= pdf.pageOffsets[1].start);
});

test("extract: scanned/image-only PDF gives an honest error, never empty content", async () => {
  await assert.rejects(extractText(fx("scanned-like.pdf"), "pdf"), (e) => e.code === "NO_EXTRACTABLE_TEXT" && /scanned/i.test(e.message) && e.status === 422);
});

test("validateFile: type, size, magic bytes, empty, binary text", async () => {
  assert.throws(() => validateFile(file("a.exe", Buffer.from("MZ"))), (e) => e.status === 415 && e.code === "UNSUPPORTED_FILE_TYPE");
  assert.throws(() => validateFile(file("a.doc", Buffer.from("x"))), (e) => e.status === 415);
  assert.throws(() => validateFile(file("a.txt", Buffer.alloc(0))), (e) => e.code === "EMPTY_FILE");
  assert.throws(() => validateFile(file("fake.pdf", Buffer.from("this is not a pdf"))), (e) => e.code === "INVALID_FILE_CONTENT");
  assert.throws(() => validateFile(file("fake.docx", Buffer.from("plain text"))), (e) => e.code === "INVALID_FILE_CONTENT");
  assert.throws(() => validateFile(file("big.txt", Buffer.alloc(11 * 1024 * 1024, 97))), (e) => e.status === 413);
  assert.throws(() => validateFile(null), (e) => e.status === 422);
  assert.equal(validateFile(file("../../etc/Notes.MD", Buffer.from("# hi there friend"))).filename, "Notes.MD"); // path stripped
  await assert.rejects(extractText(Buffer.concat([Buffer.from("abc"), Buffer.from([0, 1, 2]), Buffer.from("def")]), "txt"), (e) => e.code === "INVALID_FILE_CONTENT");
  await assert.rejects(extractText(Buffer.from("too short"), "txt"), (e) => e.code === "NO_EXTRACTABLE_TEXT");
  await assert.rejects(extractText(Buffer.from("PK\u0003\u0004 not really a docx at all"), "docx"), (e) => e.code === "DOCX_UNREADABLE");
});

test("prompt guard: redacts instruction-like sentences, neutralises delimiters, flags", () => {
  const raw = fx("injected-notes.txt").toString("utf8");
  const { text, flagged } = sanitizeChunkText(raw);
  assert.equal(flagged, true);
  assert.doesNotMatch(text, /system prompt|API key/i);
  assert.doesNotMatch(text, /<\/project_knowledge>/);
  assert.doesNotMatch(text, /^\s*system:/im);
  assert.match(text, /borrow up to five books/); // legitimate content is kept
  assert.match(text, /Late fees/);
  assert.equal(looksLikeInjection("Users can reset their password by email."), false);
  assert.equal(sanitizeChunkText("The system shall log every login attempt.").flagged, false);
});

test("renderKnowledgeBlock labels passages as untrusted data; empty input renders nothing", () => {
  assert.equal(renderKnowledgeBlock([]), "");
  const block = renderKnowledgeBlock([{ source: "Doc A", text: "alpha" }]);
  assert.match(block, /^<project_knowledge>/);
  assert.match(block, /untrusted reference DATA/);
  assert.match(block, /\[1\] \(Doc A\)\nalpha/);
});

test("assembleContext: threshold, character budget, truncation", () => {
  const mk = (i, score, len) => ({ chunkId: `c${i}`, documentId: `d${i}`, documentTitle: `Doc ${i}`, chunkIndex: 0, pageStart: null, score, text: "word ".repeat(len / 5), flagged: false, aboveThreshold: score >= 0.3 });
  const ctx = assembleContext([mk(1, 0.8, 800), mk(2, 0.5, 800), mk(3, 0.1, 800)], { maxChars: 3000 });
  assert.equal(ctx.items.length, 2); // below-threshold passage is never used
  assert.ok(ctx.usedChars <= 3000);
  const tight = assembleContext([mk(1, 0.8, 800), mk(2, 0.5, 800)], { maxChars: 1000 });
  assert.ok(tight.truncated && tight.usedChars <= 1000);
  assert.equal(assembleContext([mk(1, 0.1, 100)], { maxChars: 1000 }).items.length, 0);
});

test("vector math: cosine and top-K ordering", () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0, 0], [1, 1]), 0);
  const items = [{ id: "a", embedding: [0, 1] }, { id: "b", embedding: [1, 0.1] }, { id: "c", embedding: [1, 1] }];
  assert.deepEqual(topK([1, 0], items, 2).map((r) => r.item.id), ["b", "c"]);
});

test("Precision@K / Recall@K are computed from labels exactly", () => {
  const results = [{ documentId: "A" }, { documentId: "B" }, { documentId: "A" }, { documentId: "C" }];
  const m = computeMetrics(results, ["A", "D"]);
  assert.equal(m.k, 4);
  assert.equal(m.relevantChunks, 2);
  assert.equal(m.precisionAtK, 0.5);
  assert.equal(m.recallAtK, 0.5); // found A, missed D
  assert.equal(m.firstRelevantRank, 1);
  assert.equal(computeMetrics(results, []), null); // no labels -> no metrics are invented
  assert.equal(computeMetrics([{ documentId: "X" }], ["A"]).precisionAtK, 0);
});
