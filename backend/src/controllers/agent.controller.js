const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const executions = require("../services/agents/agent-execution.service");
const requirements = require("../services/agents/requirements/requirements.service");

module.exports = {
  listAgents: asyncHandler(async (req, res) => sendSuccess(res, executions.listAgents())),
  startExecution: asyncHandler(async (req, res) => sendSuccess(res, await executions.start(req.user, req.params.id, req.body), 202)),
  listExecutions: asyncHandler(async (req, res) => sendSuccess(res, await executions.list(req.user, req.params.id, req.query))),
  getExecution: asyncHandler(async (req, res) => sendSuccess(res, await executions.get(req.user, req.params.id, req.params.executionId))),
  requirementsOverview: asyncHandler(async (req, res) => sendSuccess(res, await requirements.overview(req.user, req.params.id))),
  requirementsVersion: asyncHandler(async (req, res) => sendSuccess(res, await requirements.getVersion(req.user, req.params.id, req.params.version))),
  saveRequirements: asyncHandler(async (req, res) => sendSuccess(res, await requirements.saveEdit(req.user, req.params.id, req.body), 201)),
  approveRequirements: asyncHandler(async (req, res) => sendSuccess(res, await requirements.approve(req.user, req.params.id, req.params.version))),
};

// ---- Phase 3B: artifacts, retry, orchestration
const artifacts = require("../services/agents/specialized/artifact.service");
const orchestrator = require("../services/agents/specialized/orchestrator.service");

Object.assign(module.exports, {
  retryExecution: asyncHandler(async (req, res) => sendSuccess(res, await executions.retry(req.user, req.params.id, req.params.executionId), 202)),
  artifactOverview: asyncHandler(async (req, res) => sendSuccess(res, await artifacts.overview(req.user, req.params.id))),
  artifactGet: asyncHandler(async (req, res) => sendSuccess(res, await artifacts.get(req.user, req.params.id, req.params.type))),
  artifactVersion: asyncHandler(async (req, res) => sendSuccess(res, await artifacts.getVersion(req.user, req.params.id, req.params.type, req.params.version))),
  artifactSave: asyncHandler(async (req, res) => sendSuccess(res, await artifacts.saveEdit(req.user, req.params.id, req.params.type, req.body), 201)),
  artifactApprove: asyncHandler(async (req, res) => sendSuccess(res, await artifacts.approve(req.user, req.params.id, req.params.type, req.params.version))),
  artifactDownload: asyncHandler(async (req, res) => {
    const f = await artifacts.download(req.user, req.params.id, req.params.type, req.params.version, typeof req.query.format === "string" ? req.query.format : undefined);
    res.set({ "Content-Type": f.contentType, "Content-Disposition": `attachment; filename="${f.filename}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.send(f.body);
  }),
  orchestratorPlan: asyncHandler(async (req, res) => sendSuccess(res, await orchestrator.plan(req.user, req.params.id))),
  orchestrationStart: asyncHandler(async (req, res) => sendSuccess(res, await orchestrator.start(req.user, req.params.id, req.body), 202)),
  orchestrationList: asyncHandler(async (req, res) => sendSuccess(res, await orchestrator.list(req.user, req.params.id))),
  orchestrationGet: asyncHandler(async (req, res) => sendSuccess(res, await orchestrator.get(req.user, req.params.id, req.params.orchestrationId))),
  orchestrationContinue: asyncHandler(async (req, res) => sendSuccess(res, await orchestrator.resume(req.user, req.params.id, req.params.orchestrationId), 202)),
});

// ---- Phase 5B.1: requirement version comparison
const requirementsCompare = require("../services/agents/requirements/requirements.compare");
module.exports.compareRequirements = asyncHandler(async (req, res) => sendSuccess(res, await requirementsCompare.compare(req.user, req.params.id, req.query)));
