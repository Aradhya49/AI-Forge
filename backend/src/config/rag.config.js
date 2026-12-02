/**
 * Phase 4 (RAG / Knowledge Base) configuration. Read from environment variables only; every value has a safe default.
 * Kept separate from config/env.js so Phase 3B changes to env.js never conflict with Phase 4.
 */
require("dotenv").config({ quiet: true });
const path = require("path");

const int = (name, fallback, min, max) => {
  const n = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const num = (name, fallback, min, max) => {
  const n = Number.parseFloat(process.env[name] || "");
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const bool = (name, fallback) => {
  const v = (process.env[name] || "").trim().toLowerCase();
  if (!v) return fallback;
  return ["1", "true", "yes", "on"].includes(v);
};

const retrievalMode = (process.env.RAG_RETRIEVAL_MODE || "local").trim().toLowerCase();

module.exports = {
  // Embedding model (runs locally via Transformers.js / ONNX Runtime; no paid API).
  embeddingModel: (process.env.RAG_EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2").trim(),
  embeddingDtype: (process.env.RAG_EMBEDDING_DTYPE || "q8").trim(), // q8 = 8-bit quantised (~23 MB download)
  modelCacheDir: path.resolve(process.env.RAG_MODEL_CACHE_DIR || path.join(__dirname, "..", "..", ".model-cache")),
  localModelPath: (process.env.RAG_LOCAL_MODEL_PATH || "").trim(), // optional: folder that already contains the model
  allowRemoteModels: bool("RAG_ALLOW_REMOTE_MODELS", true),
  embedBatchSize: int("RAG_EMBED_BATCH_SIZE", 16, 1, 64),

  // Ingestion limits
  maxFileBytes: int("RAG_MAX_FILE_MB", 10, 1, 50) * 1024 * 1024,
  maxTextChars: int("RAG_MAX_TEXT_CHARS", 500000, 1000, 5000000), // extracted text per document
  maxManualChars: int("RAG_MAX_MANUAL_CHARS", 60000, 100, 90000), // manual entry arrives in a JSON body capped at 100 kb by the API
  maxChunksPerDoc: int("RAG_MAX_CHUNKS_PER_DOC", 1500, 10, 10000),
  maxDocsPerProject: int("RAG_MAX_DOCS_PER_PROJECT", 100, 1, 1000),
  minTextChars: 20,
  chunkSize: int("RAG_CHUNK_SIZE", 900, 200, 3000), // characters (~200 tokens; MiniLM reads up to ~256 tokens)
  chunkOverlap: int("RAG_CHUNK_OVERLAP", 150, 0, 1000),
  staleProcessingMs: int("RAG_STALE_PROCESSING_MINUTES", 15, 1, 240) * 60 * 1000,

  // Retrieval
  topK: int("RAG_TOP_K", 5, 1, 50),
  maxTopK: int("RAG_MAX_TOP_K", 20, 1, 100),
  minScore: num("RAG_MIN_SCORE", 0.25, -1, 1), // cosine similarity below this is "low relevance" and is never sent to the LLM
  maxContextChars: int("RAG_MAX_CONTEXT_CHARS", 6000, 500, 60000), // hard cap on knowledge text added to a prompt
  retrievalMode: ["local", "atlas", "auto"].includes(retrievalMode) ? retrievalMode : "local",
  atlasIndexName: (process.env.RAG_ATLAS_INDEX || "knowledge_chunk_vector_index").trim(),

  // Agent integration kill-switch
  agentsUseKnowledge: bool("RAG_AGENTS_ENABLED", true),
};
