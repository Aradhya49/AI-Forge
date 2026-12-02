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
