const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const svc = require("../services/research/research.service");
const ml = require("../services/research/ml-reports.service");

const exp = (kind) => ({
  define: asyncHandler(async (req, res) => sendSuccess(res, await svc.define(req.user, req.params.id, kind, req.body), 201)),
  run: asyncHandler(async (req, res) => sendSuccess(res, await svc.run(req.user, req.params.id, kind, req.params.eid))),
  list: asyncHandler(async (req, res) => sendSuccess(res, await svc.list(req.user, req.params.id, kind, req.query))),
  get: asyncHandler(async (req, res) => sendSuccess(res, await svc.get(req.user, req.params.id, kind, req.params.eid))),
});

module.exports = {
  rag: exp("rag"),
  impact: exp("impact"),
  mlResults: asyncHandler(async (req, res) => sendSuccess(res, await ml.results(req.user, req.params.id))),
  mlResult: asyncHandler(async (req, res) => sendSuccess(res, await ml.resultById(req.user, req.params.id, req.params.expId))),
  summary: asyncHandler(async (req, res) => sendSuccess(res, await svc.summary(req.user, req.params.id))),
  export: asyncHandler(async (req, res) => {
    const out = await svc.exportAll(req.user, req.params.id, req.query.format || "json");
    res.set("Content-Type", out.contentType).set("Content-Disposition", `attachment; filename="${out.filename}"`).send(out.body);
  }),
};
