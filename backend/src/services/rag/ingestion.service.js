const ApiError = require("../../utils/ApiError");
const { parseObjectId } = require("../../utils/validators");
const { loadReadable, loadManageable } = require("../project.service");
const rag = require("../../config/rag.config");
const repo = require("./knowledge.repository");
const embeddings = require("./embedding.service");
const { validateFile, extractText, MIME } = require("./extract.service");
const { cleanText, contentHash, bufferHash } = require("./text-clean");
const { chunkText } = require("./chunker");
const { looksLikeInjection } = require("./prompt-guard");
const { toDocumentDTO, toChunkDTO } = require("./serializers");

const CATEGORIES = ["requirements", "client", "research", "technical", "architecture", "guidelines", "constraints", "other"];
const isDuplicateKey = (e) => e && (e.code === 11000 || e.code === "E11000");

/** Background processing jobs by document id (tests and shutdown code can await them). */
const inflight = new Map();
const idle = () => Promise.all([...inflight.values()]);

function parseDocId(id) {
  try {
    return parseObjectId(id);
  } catch {
    throw ApiError.notFound("Document not found.");
  }
}

async function loadDoc(project, docId, opts) {
  const doc = await repo.documents.findById(parseDocId(docId), opts);
  // A document id from another project is reported as "not found" (never reveals that it exists).
  if (!doc || String(doc.projectId) !== String(project._id)) throw ApiError.notFound("Document not found.");
  return doc;
}

function cleanTitle(raw, fallback) {
  const t = typeof raw === "string" ? raw.trim() : "";
  if (t.length > 200) throw ApiError.validation({ title: ["title must be at most 200 characters"] });
  return t || fallback;
}
function cleanCategory(raw) {
  if (raw === undefined || raw === null || raw === "") return "other";
  if (!CATEGORIES.includes(raw)) throw ApiError.validation({ category: [`category must be one of: ${CATEGORIES.join(", ")}`] });
  return raw;
}

async function guardNew(project) {
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
  if ((await repo.documents.countByProject(project._id)) >= rag.maxDocsPerProject) {
    throw ApiError.conflict(`This project already has ${rag.maxDocsPerProject} documents (the limit). Delete some before adding more.`);
  }
}

async function rejectDuplicate(projectId, hashes) {
  const existing = await repo.documents.findByHash(projectId, hashes);
  if (existing) {
    throw ApiError.conflict(`This content is already in the knowledge base as "${existing.title}".`, {
      existingDocumentId: [String(existing._id)],
    });
  }
}

async function createDocument(user, project, fields, extracted) {
  const text = extracted.text;
  const doc = {
    projectId: project._id,
    uploadedBy: user._id,
    uploadedByName: user.name,
    ...fields,
    charCount: text.length,
    pageCount: extracted.pageCount,
    status: "processing",
    contentHash: contentHash(text),
    preview: text.slice(0, 2000),
    text,
    pageOffsets: extracted.pageOffsets,
  };
  await rejectDuplicate(project._id, { contentHash: doc.contentHash, fileHash: fields.fileHash });
  let created;
  try {
    created = await repo.documents.insert(doc);
  } catch (error) {
    if (isDuplicateKey(error)) throw ApiError.conflict("This content is already in the knowledge base.");
    throw error;
  }
  startProcessing(String(created._id));
  return toDocumentDTO(created);
}

/** Upload a file (PDF, DOCX, TXT, Markdown). Returns the document (status "processing"); embedding continues in the background. */
async function addFile(user, projectId, file, body = {}) {
  const project = await loadManageable(projectId, user);
  await guardNew(project);
  const { sourceType, filename } = validateFile(file);
  const fileHash = bufferHash(file.buffer);
  await rejectDuplicate(project._id, { contentHash: "-", fileHash }); // cheap check before parsing
  const extracted = await extractText(file.buffer, sourceType);
  return createDocument(
    user,
    project,
    {
      title: cleanTitle(body.title, filename.replace(/\.[^.]+$/, "") || filename),
      originalFilename: filename,
      sourceType,
      category: cleanCategory(body.category),
      mimeType: MIME[sourceType],
      sizeBytes: file.buffer.length,
      fileHash,
    },
    extracted,
  );
}

/** Manually entered project knowledge (notes, business rules, constraints). */
async function addText(user, projectId, body = {}) {
  const project = await loadManageable(projectId, user);
  await guardNew(project);
  const errors = {};
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) errors.title = ["title is required"];
  else if (title.length > 200) errors.title = ["title must be at most 200 characters"];
  const content = typeof body.content === "string" ? cleanText(body.content) : "";
  if (content.length < rag.minTextChars) errors.content = [`content must be at least ${rag.minTextChars} characters`];
  else if (content.length > rag.maxManualChars) errors.content = [`content must be at most ${rag.maxManualChars.toLocaleString("en-US")} characters (upload a file for longer text)`];
  if (Object.keys(errors).length) throw ApiError.validation(errors);
  return createDocument(
    user,
    project,
    { title, sourceType: "manual", category: cleanCategory(body.category), mimeType: "text/plain", sizeBytes: Buffer.byteLength(content, "utf8") },
    { text: content },
  );
}

function startProcessing(docId) {
  const task = processDocument(docId).finally(() => inflight.delete(docId));
  inflight.set(docId, task);
  return task;
}

/** Chunk -> embed -> store. Never throws: success marks the document "ready", any failure marks it "failed" with a reason. */
async function processDocument(docId) {
  let doc;
  try {
    doc = await repo.documents.findById(docId, { withText: true });
    if (!doc) return;
    const chunks = chunkText(doc.text, { size: rag.chunkSize, overlap: rag.chunkOverlap, maxChunks: rag.maxChunksPerDoc });
    if (chunks.length === 0) throw Object.assign(new Error("The document produced no text chunks."), { code: "NO_CHUNKS" });
    if (chunks.length > rag.maxChunksPerDoc) {
      throw Object.assign(new Error(`The document is too large (more than ${rag.maxChunksPerDoc} chunks). Split it into smaller documents.`), { code: "TOO_MANY_CHUNKS" });
    }
    const vectors = await embeddings.embedTexts(chunks.map((c) => c.text));
    if (vectors.length !== chunks.length) throw new Error("The embedding model returned the wrong number of vectors.");

    const offsets = doc.pageOffsets || [];
    const pageOf = (pos) => {
      let page;
      for (const o of offsets) {
        if (o.start <= pos) page = o.page;
        else break;
      }
      return page;
    };
    const model = embeddings.status().model;
    const rows = chunks.map((c, i) => ({
      projectId: doc.projectId,
      documentId: doc._id,
      documentTitle: doc.title,
      index: c.index,
      text: c.text,
      charStart: c.charStart,
      charEnd: c.charEnd,
      pageStart: pageOf(c.charStart),
      flagged: looksLikeInjection(c.text),
      embedding: vectors[i],
      embeddingModel: model,
    }));

    if (!(await repo.documents.findById(docId))) return; // deleted while embedding
    await repo.chunks.deleteByDocument(doc._id);
    for (let i = 0; i < rows.length; i += 200) await repo.chunks.insertMany(rows.slice(i, i + 200));
    if (!(await repo.documents.findById(docId))) {
      await repo.chunks.deleteByDocument(doc._id); // deleted while storing: do not leave orphans
      return;
    }
    await repo.documents.update(doc._id, { status: "ready", chunkCount: rows.length, embeddingModel: model, processedAt: new Date(), error: null });
  } catch (error) {
    const known = error instanceof ApiError || error.code === "NO_CHUNKS" || error.code === "TOO_MANY_CHUNKS";
    if (!known) console.error(`[knowledge] processing ${docId} failed:`, error.message);
    try {
      if (doc) await repo.chunks.deleteByDocument(doc._id);
      await repo.documents.update(docId, {
        status: "failed",
        chunkCount: 0,
        error: {
          code: error instanceof ApiError ? error.code : error.code || "PROCESSING_FAILED",
          message: known ? error.message : "Processing failed unexpectedly. Check the server log, then use Retry.",
        },
      });
    } catch (e) {
      console.error(`[knowledge] could not record failure for ${docId}:`, e.message);
    }
  }
}

async function list(user, projectId) {
  const project = await loadReadable(projectId, user);
  await repo.documents.failStale(project._id, new Date(Date.now() - rag.staleProcessingMs), {
    code: "PROCESSING_INTERRUPTED",
    message: "Processing was interrupted (server restart or timeout). Use Retry.",
  });
  const docs = await repo.documents.listByProject(project._id);
  return { items: docs.map(toDocumentDTO), totalChunks: docs.reduce((s, d) => s + (d.chunkCount || 0), 0) };
}

/** Document metadata plus a preview of the extracted text. */
async function get(user, projectId, docId) {
  const project = await loadReadable(projectId, user);
  const doc = await loadDoc(project, docId);
  return { ...toDocumentDTO(doc), preview: doc.preview || "" };
}

async function chunks(user, projectId, docId) {
  const project = await loadReadable(projectId, user);
  const doc = await loadDoc(project, docId);
  const rows = await repo.chunks.listByDocument(project._id, doc._id);
  return { items: rows.map(toChunkDTO) };
}

async function remove(user, projectId, docId) {
  const project = await loadManageable(projectId, user);
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
  const doc = await loadDoc(project, docId);
  await repo.chunks.deleteByDocument(doc._id);
  await repo.documents.delete(doc._id);
  return { deleted: true, id: String(doc._id) };
}

/** Re-chunk and re-embed a failed (or ready) document from its stored text. */
async function reprocess(user, projectId, docId) {
  const project = await loadManageable(projectId, user);
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
  const doc = await loadDoc(project, docId);
  if (doc.status === "processing" && inflight.has(String(doc._id))) throw ApiError.conflict("This document is still being processed.");
  const updated = await repo.documents.update(doc._id, { status: "processing", error: null });
  startProcessing(String(doc._id));
  return toDocumentDTO(updated);
}

module.exports = { addFile, addText, list, get, chunks, remove, reprocess, idle, processDocument, CATEGORIES };
