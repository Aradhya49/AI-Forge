const iso = (d) => (d ? new Date(d).toISOString() : undefined);

function toDocumentDTO(d) {
  return {
    id: String(d._id),
    projectId: String(d.projectId),
    title: d.title,
    originalFilename: d.originalFilename || "",
    sourceType: d.sourceType,
    category: d.category || "other",
    sizeBytes: d.sizeBytes || 0,
    charCount: d.charCount || 0,
    pageCount: d.pageCount ?? null,
    status: d.status,
    error: d.error && d.error.message ? { code: d.error.code || "PROCESSING_FAILED", message: d.error.message } : null,
    chunkCount: d.chunkCount || 0,
    embeddingModel: d.embeddingModel || null,
    uploadedByName: d.uploadedByName || "",
    createdAt: iso(d.createdAt),
    processedAt: iso(d.processedAt),
  };
}

const toChunkDTO = (c) => ({
  id: String(c._id),
  documentId: String(c.documentId),
  index: c.index,
  text: c.text,
  charStart: c.charStart,
  charEnd: c.charEnd,
  pageStart: c.pageStart ?? null,
  flagged: Boolean(c.flagged),
});

function toEvaluationDTO(e) {
  return {
    id: String(e._id),
    projectId: String(e.projectId),
    label: e.label || "",
    query: e.query,
    topK: e.topK,
    minScore: e.minScore,
    retrievalMode: e.retrievalMode,
    embeddingModel: e.embeddingModel,
    createdByName: e.createdByName || "",
    createdAt: iso(e.createdAt),
    retrieval: e.retrieval || null,
    expectedDocumentIds: e.expectedDocumentIds || [],
    metrics: e.metrics || null,
    withoutContext: e.withoutContext || null,
    withContext: e.withContext || null,
    generationError: e.generationError || null,
  };
}

module.exports = { toDocumentDTO, toChunkDTO, toEvaluationDTO };
