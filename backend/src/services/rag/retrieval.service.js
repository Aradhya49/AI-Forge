const ApiError = require("../../utils/ApiError");
const rag = require("../../config/rag.config");
const repo = require("./knowledge.repository");
const embeddings = require("./embedding.service");
const { topK: rankTopK } = require("./vector-math");

const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

function normalizeOptions(opts = {}) {
  const query = typeof opts.query === "string" ? opts.query.trim() : "";
  if (query.length < 2) throw ApiError.validation({ query: ["query must be at least 2 characters"] });
  if (query.length > 2000) throw ApiError.validation({ query: ["query must be at most 2000 characters"] });
  const k = opts.topK === undefined || opts.topK === null || opts.topK === "" ? rag.topK : Number(opts.topK);
  if (!Number.isInteger(k) || k < 1 || k > rag.maxTopK) throw ApiError.validation({ topK: [`topK must be a whole number from 1 to ${rag.maxTopK}`] });
  const min = opts.minScore === undefined || opts.minScore === null || opts.minScore === "" ? rag.minScore : Number(opts.minScore);
  if (!Number.isFinite(min) || min < -1 || min > 1) throw ApiError.validation({ minScore: ["minScore must be a number from -1 to 1"] });
  const mode = opts.mode || rag.retrievalMode;
  return { query, topK: k, minScore: min, mode };
}

/**
 * Semantic retrieval for ONE project. `projectId` must come from an already-authorised project document, never from
 * request input. Every database read is filtered by projectId, and results are re-checked in code.
 *
 * status: "ok" | "empty_knowledge_base" | "low_relevance"
 * results: ranked chunks { chunkId, documentId, documentTitle, chunkIndex, pageStart, score, text, flagged, aboveThreshold }
 */
async function search(projectId, options) {
  const { query, topK, minScore, mode } = normalizeOptions(options);
  const base = { query, topK, minScore, mode: null, embeddingModel: embeddings.status().model, results: [], timings: { embedMs: 0, searchMs: 0 } };

  if ((await repo.chunks.countByProject(projectId)) === 0) {
    return { ...base, status: "empty_knowledge_base", message: "This project has no indexed documents yet." }; // the embedding model is not even loaded
  }

  const t0 = Date.now();
  const vector = await embeddings.embedQuery(query);
  const t1 = Date.now();

  let ranked;
  let usedMode = "local";
  let fallbackReason;
  if (mode === "atlas" || mode === "auto") {
    try {
      ranked = await repo.chunks.atlasSearch(projectId, vector, topK, { indexName: rag.atlasIndexName });
      usedMode = "atlas";
    } catch (error) {
      if (mode === "atlas") {
        throw new ApiError(503, "VECTOR_SEARCH_UNAVAILABLE", `MongoDB Atlas Vector Search failed (is the "${rag.atlasIndexName}" index created and active?): ${String(error.message).slice(0, 200)}`);
      }
      fallbackReason = String(error.message).slice(0, 160);
    }
  }
  if (!ranked) {
    const rows = await repo.chunks.loadForSearch(projectId);
    const own = rows.filter((c) => String(c.projectId) === String(projectId)); // defence in depth against cross-project leakage
    ranked = rankTopK(vector, own, topK);
  }
  const t2 = Date.now();

  const results = ranked
    .filter(({ item }) => String(item.projectId) === String(projectId))
    .map(({ item, score }) => ({
      chunkId: String(item._id),
      documentId: String(item.documentId),
      documentTitle: item.documentTitle || "",
      chunkIndex: item.index,
      pageStart: item.pageStart ?? null,
      score: round(score),
      text: item.text,
      flagged: Boolean(item.flagged),
      aboveThreshold: score >= minScore,
    }));
  const relevant = results.some((r) => r.aboveThreshold);
  return {
    ...base,
    mode: usedMode,
    ...(fallbackReason ? { fallbackReason } : {}),
    status: relevant ? "ok" : "low_relevance",
    message: relevant ? undefined : `No passage reached the relevance threshold (${minScore}). The best match scored ${results[0] ? results[0].score : "n/a"}.`,
    results,
    timings: { embedMs: t1 - t0, searchMs: t2 - t1 },
  };
}

module.exports = { search, normalizeOptions };
