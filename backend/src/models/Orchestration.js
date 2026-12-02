const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const stepSchema = new mongoose.Schema(
  {
    agentType: { type: String, required: true },
    // pending: not started | running | completed | failed | blocked: prerequisites not approved yet | skipped: up to date
    status: { type: String, enum: ["pending", "running", "completed", "failed", "blocked", "skipped"], default: "pending" },
    executionId: { type: ObjectId, default: null },
    artifactId: { type: ObjectId, default: null },
    artifactType: { type: String },
    artifactVersion: { type: Number },
    blockedBy: { type: [String], default: [] },
    error: { type: new mongoose.Schema({ code: String, message: String }, { _id: false }), default: undefined },
    attempts: { type: Number, default: 0 },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  { _id: false },
);

/**
 * A multi-agent orchestration for one project, phase and cycle. It records which agents were selected, in
 * dependency order, and what happened to each step. Successful steps are never discarded: continuing an
 * orchestration only re-runs failed steps and steps that were blocked on a human approval.
 */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    startedBy: { type: ObjectId, ref: "User", required: true },
    startedByName: { type: String, default: "" },
    methodology: { type: String, default: "" },
    phaseId: { type: String, required: true },
    phaseName: { type: String, default: "" },
    cycle: { type: Number, required: true },
    // running: a driver is executing steps | waiting: blocked on an approval | failed | completed
    status: { type: String, enum: ["running", "waiting", "failed", "completed"], default: "running" },
    steps: { type: [stepSchema], default: [] },
    startedAt: { type: Date, required: true },
    updatedAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: false },
);

schema.index({ projectId: 1, startedAt: -1 });
// At most one orchestration actively driving agents per project.
schema.index({ projectId: 1 }, { unique: true, partialFilterExpression: { status: "running" }, name: "one_running_orchestration_per_project" });

module.exports = mongoose.models.Orchestration || mongoose.model("Orchestration", schema);
