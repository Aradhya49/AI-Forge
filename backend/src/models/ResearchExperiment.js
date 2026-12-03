const mongoose = require("mongoose");
const { ObjectId, Mixed } = mongoose.Schema.Types;

/** Phase 9A: a stored research experiment (RAG effectiveness or change impact). Only measured values are stored. */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    createdBy: { type: ObjectId, ref: "User", required: true },
    createdByName: { type: String, default: "" },
    type: { type: String, enum: ["rag_effectiveness", "change_impact"], required: true },
    status: { type: String, enum: ["pending", "completed", "failed"], default: "pending" },
    title: { type: String, default: "", maxlength: 160 },
    definition: { type: Mixed, required: true }, // manually defined cases (questions + expected facts / ground truth)
    results: { type: Mixed, default: null }, // actual per-case measurements, only after a run
    aggregate: { type: Mixed, default: null },
    error: { type: String },
    runAt: { type: Date },
    model: { type: Mixed, default: null },
  },
  { timestamps: true },
);
schema.index({ projectId: 1, createdAt: -1 });

module.exports = mongoose.models.ResearchExperiment || mongoose.model("ResearchExperiment", schema);
