const mongoose = require("mongoose");
const { METHODOLOGIES, PROJECT_STATUSES } = require("../config/constants");

const { ObjectId } = mongoose.Schema.Types;

/**
 * Field names match frontend/src/types/project.ts. Future collections (requirements, tasks,
 * artifacts, ...) should reference a project via `projectId: ObjectId` rather than embedding.
 */
const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    description: { type: String, trim: true, default: "", maxlength: 2000 },
    methodology: { type: String, required: true, enum: METHODOLOGIES },
    status: { type: String, enum: PROJECT_STATUSES, default: "planning" },
    ownerId: { type: ObjectId, ref: "User", required: true },
    memberIds: { type: [{ type: ObjectId, ref: "User" }], default: [] },
    workflow: { type: mongoose.Schema.Types.Mixed, default: undefined },
    currentPhase: { type: String, trim: true, maxlength: 120 },
  },
  { timestamps: true },
);

// Listing and dashboard queries: "projects I own or belong to", newest first, optional status.
projectSchema.index({ ownerId: 1, createdAt: -1 });
projectSchema.index({ memberIds: 1, createdAt: -1 });
projectSchema.index({ ownerId: 1, status: 1 });

module.exports = mongoose.models.Project || mongoose.model("Project", projectSchema);
