const mongoose = require("mongoose");
const { Mixed } = mongoose.Schema.Types;

/**
 * Phase 5A: one node of the project's SDLC traceability graph = one ITEM (requirement, task, component, file, test case, ...)
 * of one IMMUTABLE artifact VERSION. Old versions are never deleted, so history is preserved.
 * `entityKey` ("architecture:CMP-001") is the stable logical identity across versions; `nodeKey` ("architecture:CMP-001@v2") is unique.
 * The graph is derived data: it can always be rebuilt from the Artifact / RequirementSet collections.
 */
const schema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    nodeKey: { type: String, required: true },
    entityKey: { type: String, required: true },
    itemId: { type: String, required: true },
    nodeType: { type: String, required: true },
    artifactType: { type: String, required: true }, // "requirements" or an Artifact type
    artifactId: { type: String, default: "" },
    version: { type: Number, required: true },
    status: { type: String, enum: ["draft", "approved", "superseded"], default: "draft" },
    phase: { type: String, default: "" },
    phaseName: { type: String, default: "" },
    title: { type: String, default: "" },
    attributes: { type: Mixed, default: {} },
  },
  { timestamps: true },
);
schema.index({ projectId: 1, nodeKey: 1 }, { unique: true });
schema.index({ projectId: 1, artifactType: 1, version: 1 });
schema.index({ projectId: 1, entityKey: 1 });

module.exports = mongoose.models.TraceNode || mongoose.model("TraceNode", schema);
