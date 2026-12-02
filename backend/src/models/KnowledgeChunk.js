const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

/** A passage of a document plus its embedding. projectId is denormalised so every retrieval query can filter by project. */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    documentId: { type: ObjectId, ref: "KnowledgeDocument", required: true },
    documentTitle: { type: String, default: "" },
    index: { type: Number, required: true },
    text: { type: String, required: true },
    charStart: { type: Number },
    charEnd: { type: Number },
    pageStart: { type: Number },
    flagged: { type: Boolean, default: false }, // contains instruction-like text (see services/rag/prompt-guard.js)
    embedding: { type: [Number], select: false, required: true },
    embeddingModel: { type: String },
  },
  { timestamps: false },
);

schema.index({ projectId: 1, documentId: 1, index: 1 });
schema.index({ documentId: 1 });

module.exports = mongoose.models.KnowledgeChunk || mongoose.model("KnowledgeChunk", schema);
