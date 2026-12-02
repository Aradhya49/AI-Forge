const mongoose = require("mongoose");

const { ObjectId, Mixed } = mongoose.Schema.Types;

/**
 * One IMMUTABLE version of a project's requirements. Edits and regenerations create a new version (never
 * overwrite), which gives a version history for traceability / change-impact work later. Item ids (FR-001...)
 * are stable: they are never reused for a different item in later versions (see `counters`).
 */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    version: { type: Number, required: true, min: 1 },
    parentVersion: { type: Number, default: null },
    status: { type: String, enum: ["draft", "approved", "superseded"], default: "draft", required: true },
    source: { type: String, enum: ["ai", "user_edit"], required: true },
    executionId: { type: ObjectId, ref: "AgentExecution", default: null },
    phaseId: { type: String },
    cycle: { type: Number },
    methodology: { type: String },
    content: { type: Mixed, required: true },
    counters: { type: Mixed, default: {} },
    contentHash: { type: String, required: true },
    note: { type: String, default: "", maxlength: 500 },
    provider: { type: String },
    model: { type: String },
    createdBy: { type: ObjectId, ref: "User" },
    createdByName: { type: String, default: "" },
    approvedBy: { type: ObjectId, ref: "User" },
    approvedByName: { type: String },
    approvedAt: { type: Date },
  },
  { timestamps: true },
);

schema.index({ projectId: 1, version: 1 }, { unique: true });
schema.index({ projectId: 1, status: 1, version: -1 });

module.exports = mongoose.models.RequirementSet || mongoose.model("RequirementSet", schema);
