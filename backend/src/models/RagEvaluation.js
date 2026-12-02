const mongoose = require("mongoose");
const { ObjectId, Mixed } = mongoose.Schema.Types;

/** A recorded with/without-RAG comparison of one query (Phase 4 research evaluation). Values are measurements, never estimates. */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    createdBy: { type: ObjectId, ref: "User", required: true },
    createdByName: { type: String, default: "" },
    label: { type: String, default: "", maxlength: 120 },
    query: { type: String, required: true, maxlength: 2000 },
    topK: { type: Number, required: true },
    minScore: { type: Number },
    retrievalMode: { type: String },
    embeddingModel: { type: String },
    retrieval: { type: Mixed }, // status, timings, ranked results with scores
    expectedDocumentIds: { type: [String], default: [] },
    metrics: { type: Mixed, default: null }, // precisionAtK / recallAtK, only when expected documents were labelled
    withoutContext: { type: Mixed, default: null }, // { answer, durationMs, usage, model }
    withContext: { type: Mixed, default: null },
    generationError: { type: String },
  },
  { timestamps: true },
);

schema.index({ projectId: 1, createdAt: -1 });

module.exports = mongoose.models.RagEvaluation || mongoose.model("RagEvaluation", schema);
