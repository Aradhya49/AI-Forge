const mongoose = require("mongoose");

const { ObjectId, Mixed } = mongoose.Schema.Types;

const ARTIFACT_TYPES = ["planning", "architecture", "source_code", "test_suite", "security_report", "documentation", "devops_config"];
const ARTIFACT_STATUSES = ["draft", "approved", "superseded"];

/**
 * Generic, versioned artifact produced by the Phase 3B agents (the Phase 3A requirements keep their own
 * `RequirementSet` collection and are referenced from here, never copied).
 *
 * One document is one IMMUTABLE version of one artifact type of one project. A person editing or an agent
 * regenerating creates the NEXT version; nothing is overwritten. `references` and `links` are the extension
 * points for traceability, change-impact analysis and consistency monitoring (not implemented in this phase).
 */
const referenceSchema = new mongoose.Schema(
  {
    // "requirements" points at a RequirementSet version; "artifact" at an Artifact version.
    kind: { type: String, enum: ["requirements", "artifact"], required: true },
    artifactType: { type: String, required: true }, // "requirements" or one of ARTIFACT_TYPES
    artifactId: { type: ObjectId, required: true },
    version: { type: Number, required: true },
    contentHash: { type: String },
    // Item ids inside the referenced artifact that this artifact actually uses (e.g. FR-001, FR-004).
    itemIds: { type: [String], default: [] },
  },
  { _id: false },
);

const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true },
    type: { type: String, enum: ARTIFACT_TYPES, required: true },
    version: { type: Number, required: true, min: 1 },
    parentVersion: { type: Number, default: null },
    status: { type: String, enum: ARTIFACT_STATUSES, default: "draft", required: true },
    source: { type: String, enum: ["ai", "user_edit"], required: true },
    sourceAgent: { type: String, default: "" }, // agent type that generated the content ("" never happens for source=ai)
    executionId: { type: ObjectId, ref: "AgentExecution", default: null },
    orchestrationId: { type: ObjectId, default: null },
    phaseId: { type: String },
    phaseName: { type: String },
    cycle: { type: Number },
    methodology: { type: String },
    title: { type: String, default: "" },
    content: { type: Mixed, required: true },
    contentHash: { type: String, required: true },
    // What this version was generated from (hash of upstream versions + instructions); used to avoid redundant LLM calls.
    inputFingerprint: { type: String, default: "" },
    references: { type: [referenceSchema], default: [] },
    // Flat item-level trace links extracted from the content: { fromId, toId, rel }.
    links: { type: [new mongoose.Schema({ fromId: String, toId: String, rel: String }, { _id: false })], default: [] },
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

schema.index({ projectId: 1, type: 1, version: 1 }, { unique: true });
schema.index({ projectId: 1, type: 1, status: 1, version: -1 });
schema.index({ projectId: 1, createdAt: -1 });

module.exports = mongoose.models.Artifact || mongoose.model("Artifact", schema);
module.exports.ARTIFACT_TYPES = ARTIFACT_TYPES;
module.exports.ARTIFACT_STATUSES = ARTIFACT_STATUSES;
