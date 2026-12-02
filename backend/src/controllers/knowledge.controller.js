const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const ingestion = require("../services/rag/ingestion.service");
const evaluation = require("../services/rag/evaluation.service");
const ragService = require("../services/rag/rag.service");

module.exports = {
  status: asyncHandler(async (req, res) => sendSuccess(res, await evaluation.status(req.user, req.params.id))),
  list: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.list(req.user, req.params.id))),
  upload: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.addFile(req.user, req.params.id, req.file, req.body || {}), 201)),
  addText: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.addText(req.user, req.params.id, req.body), 201)),
  get: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.get(req.user, req.params.id, req.params.docId))),
  chunks: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.chunks(req.user, req.params.id, req.params.docId))),
  remove: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.remove(req.user, req.params.id, req.params.docId))),
  reprocess: asyncHandler(async (req, res) => sendSuccess(res, await ingestion.reprocess(req.user, req.params.id, req.params.docId), 202)),
  search: asyncHandler(async (req, res) => {
    const body = req.body || {};
    const g = await ragService.retrieveForUser(req.user, req.params.id, body.query, { topK: body.topK, minScore: body.minScore });
    sendSuccess(res, {
      status: g.status === "used" ? "ok" : g.status,
      message: g.result.message || null,
      query: g.result.query,
      topK: g.result.topK,
      minScore: g.result.minScore,
      mode: g.result.mode,
      embeddingModel: g.result.embeddingModel,
      timings: g.result.timings,
      contextChars: g.trace.usedChars,
      results: g.result.results,
    });
  }),
  evaluate: asyncHandler(async (req, res) => sendSuccess(res, await evaluation.run(req.user, req.params.id, req.body), 201)),
  listEvaluations: asyncHandler(async (req, res) => sendSuccess(res, await evaluation.list(req.user, req.params.id, req.query))),
  getEvaluation: asyncHandler(async (req, res) => sendSuccess(res, await evaluation.get(req.user, req.params.id, req.params.evalId))),
};
