// In-memory replacement for src/services/rag/knowledge.repository.js, used ONLY by automated tests (no MongoDB).
// It reproduces the rules the services rely on: unique (projectId, contentHash) and projectId-filtered chunk queries.
const { randomBytes } = require("crypto");
const oid = () => randomBytes(12).toString("hex");
const same = (a, b) => String(a) === String(b);
const dup = () => Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
const copy = (o) => (o ? structuredClone(o) : o);

function createMemoryKnowledgeRepo({ atlas = false } = {}) {
  const docs = [];
  const chunks = [];
  const evals = [];
  const stripText = (d) => {
    const { text, pageOffsets, ...rest } = copy(d);
    void text;
    void pageOffsets;
    return rest;
  };
  return {
    _data: { docs, chunks, evals },
    documents: {
      async insert(doc) {
        if (doc.contentHash && docs.some((d) => same(d.projectId, doc.projectId) && d.contentHash === doc.contentHash)) throw dup();
        const now = new Date();
        const d = { ...copy(doc), _id: oid(), createdAt: now, updatedAt: now };
        docs.push(d);
        return stripText(d);
      },
      async findById(id, { withText = false } = {}) {
        const d = docs.find((x) => same(x._id, id));
        if (!d) return null;
        return withText ? copy(d) : stripText(d);
      },
      async findByHash(projectId, { contentHash, fileHash }) {
        const d = docs.find((x) => same(x.projectId, projectId) && (x.contentHash === contentHash || (fileHash && x.fileHash === fileHash)));
        return d ? stripText(d) : null;
      },
      async listByProject(projectId) {
        return docs.filter((d) => same(d.projectId, projectId)).sort((a, b) => b.createdAt - a.createdAt).map(stripText);
      },
      async countByProject(projectId) {
        return docs.filter((d) => same(d.projectId, projectId)).length;
      },
      async update(id, patch) {
        const d = docs.find((x) => same(x._id, id));
        if (!d) return null;
        Object.assign(d, copy(patch), { updatedAt: new Date() });
        return stripText(d);
      },
      async delete(id) {
        const i = docs.findIndex((x) => same(x._id, id));
        if (i >= 0) docs.splice(i, 1);
      },
      async failStale(projectId, cutoff, error) {
        for (const d of docs) if (same(d.projectId, projectId) && d.status === "processing" && d.updatedAt < cutoff) Object.assign(d, { status: "failed", error });
      },
    },
    chunks: {
      async insertMany(rows) {
        for (const r of rows) chunks.push({ ...copy(r), _id: oid() });
      },
      async deleteByDocument(documentId) {
        for (let i = chunks.length - 1; i >= 0; i--) if (same(chunks[i].documentId, documentId)) chunks.splice(i, 1);
      },
      async countByProject(projectId) {
        return chunks.filter((c) => same(c.projectId, projectId)).length;
      },
      async listByDocument(projectId, documentId) {
        return chunks.filter((c) => same(c.projectId, projectId) && same(c.documentId, documentId)).sort((a, b) => a.index - b.index).map((c) => { const { embedding, ...r } = copy(c); void embedding; return r; });
      },
      async loadForSearch(projectId) {
        return chunks.filter((c) => same(c.projectId, projectId)).map(copy);
      },
      async atlasSearch() {
        if (!atlas) throw new Error("no such index (test double: Atlas Vector Search unavailable)");
        throw new Error("not implemented in test double");
      },
    },
    evaluations: {
      async insert(doc) {
        const d = { ...copy(doc), _id: oid(), createdAt: new Date() };
        evals.push(d);
        return copy(d);
      },
      async listByProject(projectId, limit) {
        return evals.filter((e) => same(e.projectId, projectId)).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(copy);
      },
      async findById(id) {
        return copy(evals.find((e) => same(e._id, id)) || null);
      },
    },
  };
}

module.exports = { createMemoryKnowledgeRepo };
