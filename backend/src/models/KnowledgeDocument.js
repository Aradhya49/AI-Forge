const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

/** One uploaded file or manually entered note belonging to exactly one project (Phase 4). */
const schema = new mongoose.Schema(
  {
    projectId: { type: ObjectId, ref: "Project", required: true, index: true },
    uploadedBy: { type: ObjectId, ref: "User", required: true },
    uploadedByName: { type: String, default: "" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    originalFilename: { type: String, default: "", maxlength: 300 },
    sourceType: { type: String, enum: ["pdf", "docx", "txt", "md", "manual"], required: true },
    category: {
      type: String,
      enum: ["requirements", "client", "research", "technical", "architecture", "guidelines", "constraints", "other"],
      default: "other",
    },
    mimeType: { type: String, default: "" },
    sizeBytes: { type: Number, default: 0 },
    charCount: { type: Number, default: 0 },
    pageCount: { type: Number },
    status: { type: String, enum: ["processing", "ready", "failed"], default: "processing" },
    error: { type: new mongoose.Schema({ code: String, message: String }, { _id: false }), default: undefined },
    chunkCount: { type: Number, default: 0 },
    embeddingModel: { type: String },
    fileHash: { type: String }, // sha256 of the uploaded bytes
    contentHash: { type: String }, // sha256 of the normalised extracted text (duplicate detection)
    preview: { type: String, default: "", maxlength: 3000 },
    text: { type: String, select: false }, // full cleaned text, used for re-processing and preview
    pageOffsets: { type: [mongoose.Schema.Types.Mixed], select: false }, // PDF only: [{ page, start }] for page citations
    processedAt: { type: Date },
  },
  { timestamps: true },
);

schema.index({ projectId: 1, createdAt: -1 });
// Same content cannot be added twice to one project (also guards concurrent uploads).
schema.index(
  { projectId: 1, contentHash: 1 },
  { unique: true, partialFilterExpression: { contentHash: { $type: "string" } }, name: "unique_content_per_project" },
);

module.exports = mongoose.models.KnowledgeDocument || mongoose.model("KnowledgeDocument", schema);
