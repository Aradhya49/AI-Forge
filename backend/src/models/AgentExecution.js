const mongoose = require("mongoose");

const { ObjectId, Mixed } = mongoose.Schema.Types;

/**
 * One persisted run of one agent. Reserved fields (orchestrationId, parentExecutionId) let a future
 * multi-agent orchestrator chain executions without changing this schema.
 */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    startedBy: { type: ObjectId, ref: "User", required: true },
    startedByName: { type: String, default: "" },
    agentType: { type: String, required: true, trim: true, maxlength: 60 },
    phaseId: { type: String, required: true, maxlength: 40 },
    phaseName: { type: String, default: "", maxlength: 120 },
    cycle: { type: Number, required: true },
    methodology: { type: String, default: "" },
    workflowRevision: { type: Number },
    status: { type: String, enum: ["running", "completed", "failed"], default: "running" },
    input: { type: Mixed, default: {} },
    output: { type: Mixed, default: null },
    error: { type: new mongoose.Schema({ code: String, message: String }, { _id: false }), default: undefined },
    provider: { type: String },
    model: { type: String },
    promptVersion: { type: String },
    attempts: { type: Number },
    usage: { type: Mixed },
    orchestrationId: { type: ObjectId, default: null },
    // Phase 3B: which upstream artifacts were used, and the hash of them (see artifact-agent.js).
    inputArtifacts: { type: Mixed, default: [] },
    inputFingerprint: { type: String, default: "" },
    retryOfExecutionId: { type: ObjectId, default: null },
    parentExecutionId: { type: ObjectId, default: null },
    startedAt: { type: Date, required: true },
    completedAt: { type: Date },
    durationMs: { type: Number },
  },
  { timestamps: true },
);

schema.index({ projectId: 1, startedAt: -1 });
schema.index({ projectId: 1, agentType: 1, startedAt: -1 });
// Database-level guard against duplicate concurrent runs of the same agent for the same project, phase and cycle.
schema.index(
  { projectId: 1, agentType: 1, phaseId: 1, cycle: 1 },
  { unique: true, partialFilterExpression: { status: "running" }, name: "one_running_per_project_phase_agent" },
);

module.exports = mongoose.models.AgentExecution || mongoose.model("AgentExecution", schema);
