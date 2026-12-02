const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const svc = require("../services/traceability/trace.service");
const changeImpact = require("../services/traceability/trace.change-impact");
const consistency = require("../services/traceability/trace.consistency");

module.exports = {
  status: asyncHandler(async (req, res) => sendSuccess(res, await svc.status(req.user, req.params.id))),
  sync: asyncHandler(async (req, res) => sendSuccess(res, await svc.runSync(req.user, req.params.id, req.body))),
  graph: asyncHandler(async (req, res) => sendSuccess(res, await svc.graph(req.user, req.params.id, req.query))),
  node: asyncHandler(async (req, res) => sendSuccess(res, await svc.nodeDetail(req.user, req.params.id, req.query))),
  impact: asyncHandler(async (req, res) => sendSuccess(res, await svc.impact(req.user, req.params.id, req.query))),
  changeImpact: asyncHandler(async (req, res) => sendSuccess(res, await changeImpact.analyze(req.user, req.params.id, req.query))),
  whatIf: asyncHandler(async (req, res) => sendSuccess(res, await changeImpact.whatIf(req.user, req.params.id, req.body))),
  consistency: asyncHandler(async (req, res) => sendSuccess(res, await consistency.analyze(req.user, req.params.id))),
  coverage: asyncHandler(async (req, res) => sendSuccess(res, await svc.coverage(req.user, req.params.id, req.query))),
};
