/**
 * Real semantic embeddings, computed locally with a pretrained sentence-embedding model through Transformers.js
 * (ONNX Runtime for Node). Default model: Xenova/all-MiniLM-L6-v2 (384 dimensions, 8-bit quantised, ~23 MB, downloaded
 * once from huggingface.co and cached in RAG_MODEL_CACHE_DIR). No API key, no paid service, no Python.
 * There is no fallback to fake or keyword "embeddings": if the model cannot be loaded, callers get a clear error.
 */
const config = require("../../config/rag.config");
const ApiError = require("../../utils/ApiError");

let extractorPromise = null;
let override = null; // TEST ONLY
let lastError = null;
let loadedAt = null;
let queue = Promise.resolve(); // one inference at a time: ONNX runs on all cores, parallel calls only slow each other down

function modelUnavailable(error) {
  const detail = String(error && error.message ? error.message : error).slice(0, 300);
  const hint = config.allowRemoteModels
    ? "The one-time model download may have failed (check internet access to huggingface.co) or onnxruntime-node could not load (on Windows, install the Microsoft Visual C++ Redistributable)."
    : "RAG_ALLOW_REMOTE_MODELS is off, so the model must already exist in RAG_LOCAL_MODEL_PATH.";
  return new ApiError(503, "EMBEDDING_MODEL_UNAVAILABLE", `The embedding model "${config.embeddingModel}" could not be loaded. ${hint} Details: ${detail}`);
}

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers"); // ESM-only package, loaded from CommonJS
      env.cacheDir = config.modelCacheDir;
      env.allowRemoteModels = config.allowRemoteModels;
      if (config.localModelPath) {
        env.localModelPath = config.localModelPath.endsWith("/") || config.localModelPath.endsWith("\\") ? config.localModelPath : `${config.localModelPath}/`;
        env.allowLocalModels = true;
      }
      const extractor = await pipeline("feature-extraction", config.embeddingModel, { dtype: config.embeddingDtype });
      loadedAt = new Date();
      lastError = null;
      return extractor;
    })().catch((error) => {
      extractorPromise = null; // allow a retry on the next call (e.g. after the network comes back)
      lastError = String(error && error.message ? error.message : error).slice(0, 300);
      throw modelUnavailable(error);
    });
  }
  return extractorPromise;
}

/** Embeds texts -> arrays of unit-length vectors (mean pooling, L2-normalised). */
function embedTexts(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return Promise.resolve([]);
  const run = async () => {
    if (override) return override(texts);
    const extractor = await getExtractor();
    const out = [];
    for (let i = 0; i < texts.length; i += config.embedBatchSize) {
      const batch = texts.slice(i, i + config.embedBatchSize);
      const tensor = await extractor(batch, { pooling: "mean", normalize: true });
      const [rows, dim] = tensor.dims;
      for (let r = 0; r < rows; r++) out.push(Array.from(tensor.data.subarray(r * dim, (r + 1) * dim)));
    }
    return out;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

async function embedQuery(text) {
  const [v] = await embedTexts([String(text)]);
  return v;
}

/** Non-secret status for the UI/health checks. Does NOT trigger a model download. */
function status() {
  return {
    model: config.embeddingModel,
    dtype: config.embeddingDtype,
    dimension: 384,
    cacheDir: config.modelCacheDir,
    allowRemoteModels: config.allowRemoteModels,
    loaded: Boolean(override) || Boolean(loadedAt),
    lastError,
  };
}

/** Optional warm-up (used by scripts/rag-warmup.js). */
async function warmup() {
  const started = Date.now();
  const v = await embedQuery("warm-up");
  return { model: config.embeddingModel, dimension: v.length, ms: Date.now() - started };
}

/**
 * TEST ONLY. Replaces the embedder with a function (texts) => vectors, so plumbing can be tested without the model.
 * Refuses to run outside NODE_ENV=test, so it can never serve real requests. Real-model tests are in tests/rag-real-embeddings.test.js.
 */
function __setEmbedderForTests(fn) {
  if (process.env.NODE_ENV !== "test") throw new Error("__setEmbedderForTests is only available when NODE_ENV=test.");
  override = fn;
}

module.exports = { embedTexts, embedQuery, status, warmup, __setEmbedderForTests };
