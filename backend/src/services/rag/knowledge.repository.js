/**
 * All MongoDB access for the knowledge base. Services never touch the models directly, so tests can swap in an
 * in-memory implementation (tests/helpers/memory-knowledge-repo.js) without MongoDB. MongoDB is the only real implementation.
 */
const mongoose = require("mongoose");
const KnowledgeDocument = require("../../models/KnowledgeDocument");
const KnowledgeChunk = require("../../models/KnowledgeChunk");
const RagEvaluation = require("../../models/RagEvaluation");

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const LIST_FIELDS = "-text"; // `text` is select:false anyway

const mongoRepo = {
  documents: {
    insert: (doc) => KnowledgeDocument.create(doc).then((d) => d.toObject()),
    findById: (id, { withText = false } = {}) => {
      const q = KnowledgeDocument.findById(id);
      if (withText) q.select("+text");
      return q.lean();
    },
    findByHash: (projectId, { contentHash, fileHash }) =>
      KnowledgeDocument.findOne({ projectId, $or: [{ contentHash }, ...(fileHash ? [{ fileHash }] : [])] }).lean(),
    listByProject: (projectId) => KnowledgeDocument.find({ projectId }).select(LIST_FIELDS).sort({ createdAt: -1 }).lean(),
    countByProject: (projectId) => KnowledgeDocument.countDocuments({ projectId }),
    update: (id, patch) => KnowledgeDocument.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean(),
    delete: (id) => KnowledgeDocument.deleteOne({ _id: id }),
    failStale: (projectId, cutoff, error) =>
      KnowledgeDocument.updateMany({ projectId, status: "processing", updatedAt: { $lt: cutoff } }, { $set: { status: "failed", error } }),
    readyIds: (projectId) => KnowledgeDocument.find({ projectId, status: "ready" }).distinct("_id"),
  },
  chunks: {
    insertMany: (rows) => KnowledgeChunk.insertMany(rows, { ordered: true }),
    deleteByDocument: (documentId) => KnowledgeChunk.deleteMany({ documentId }),
    countByProject: (projectId) => KnowledgeChunk.countDocuments({ projectId }),
    listByDocument: (projectId, documentId) => KnowledgeChunk.find({ projectId, documentId }).sort({ index: 1 }).lean(),
    /** Every chunk of a project with its embedding (for local cosine search). Always filtered by projectId. */
    loadForSearch: (projectId) => KnowledgeChunk.find({ projectId }).select("+embedding").lean(),
    /** MongoDB Atlas Vector Search. Throws if the index does not exist; callers decide whether to fall back. */
    async atlasSearch(projectId, vector, k, { indexName }) {
      const rows = await KnowledgeChunk.aggregate([
        { $vectorSearch: { index: indexName, path: "embedding", queryVector: vector, numCandidates: Math.max(100, k * 20), limit: k, filter: { projectId: oid(projectId) } } },
        { $project: { embedding: 0, atlasScore: { $meta: "vectorSearchScore" }, projectId: 1, documentId: 1, documentTitle: 1, index: 1, text: 1, pageStart: 1, flagged: 1 } },
      ]);
      // Atlas reports cosine as (1 + cos) / 2; convert back so scores are comparable with local mode.
      return rows.map((r) => ({ item: r, score: 2 * r.atlasScore - 1 }));
    },
  },
  evaluations: {
    insert: (doc) => RagEvaluation.create(doc).then((d) => d.toObject()),
    listByProject: (projectId, limit) => RagEvaluation.find({ projectId }).sort({ createdAt: -1 }).limit(limit).lean(),
    findById: (id) => RagEvaluation.findById(id).lean(),
  },
};

let current = mongoRepo;

module.exports = {
  get documents() {
    return current.documents;
  },
  get chunks() {
    return current.chunks;
  },
  get evaluations() {
    return current.evaluations;
  },
  /** TEST ONLY: replace storage with an in-memory implementation. */
  __use(repo) {
    if (process.env.NODE_ENV !== "test") throw new Error("knowledge.repository.__use is only available when NODE_ENV=test.");
    current = repo || mongoRepo;
  },
};
