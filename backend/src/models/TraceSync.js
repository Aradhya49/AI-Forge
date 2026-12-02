const mongoose = require("mongoose");

/** Phase 5A: bookkeeping - which artifact versions have been projected into the graph (makes sync idempotent and backfill cheap). */
const schema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    artifactType: { type: String, required: true },
    version: { type: Number, required: true },
    contentHash: { type: String, default: "" },
    status: { type: String, default: "draft" },
    nodeCount: { type: Number, default: 0 },
    edgeCount: { type: Number, default: 0 },
    skipped: { type: mongoose.Schema.Types.Mixed, default: {} }, // unresolved / invalid references that were NOT turned into edges
    syncedAt: { type: Date, default: Date.now },
  },
  { timestamps: false },
);
schema.index({ projectId: 1, artifactType: 1, version: 1 }, { unique: true });

module.exports = mongoose.models.TraceSync || mongoose.model("TraceSync", schema);
