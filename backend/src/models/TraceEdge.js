const mongoose = require("mongoose");
const { Mixed } = mongoose.Schema.Types;

/**
 * Phase 5A: a typed, directed relationship "source TYPE target" between two nodes of the SAME project
 * (e.g. task IMPLEMENTS requirement). `edgeKey` makes (source, type, target) unique, so duplicates cannot exist.
 * `origin` is "explicit" (stated in the stored artifact content) or "inferred" (deterministic rule; see `inferenceRule`).
 */
const schema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    edgeKey: { type: String, required: true },
    sourceKey: { type: String, required: true },
    targetKey: { type: String, required: true },
    sourceEntityKey: { type: String, required: true },
    targetEntityKey: { type: String, required: true },
    type: { type: String, required: true },
    origin: { type: String, enum: ["explicit", "inferred"], required: true },
    inferenceRule: { type: String, default: "" },
    sourceArtifactType: { type: String, required: true },
    sourceVersion: { type: Number, required: true },
    targetArtifactType: { type: String, required: true },
    targetVersion: { type: Number, required: true },
    provenance: { type: Mixed, default: {} }, // which artifact version asserted this, who/what produced it
    evidence: { type: Mixed, default: {} }, // the content field / text that supports it
  },
  { timestamps: true },
);
schema.index({ projectId: 1, edgeKey: 1 }, { unique: true });
schema.index({ projectId: 1, sourceKey: 1 });
schema.index({ projectId: 1, targetKey: 1 });

module.exports = mongoose.models.TraceEdge || mongoose.model("TraceEdge", schema);
