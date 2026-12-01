const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const {
  validateCreateProject,
  validateUpdateProject,
  validateListQuery,
} = require("../utils/validators");
const projectService = require("../services/project.service");

const list = asyncHandler(async (req, res) => {
  sendSuccess(res, await projectService.list(req.user, validateListQuery(req.query)));
});

const create = asyncHandler(async (req, res) => {
  sendSuccess(res, await projectService.create(req.user, validateCreateProject(req.body)), 201);
});

const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await projectService.get(req.user, req.params.id));
});

const update = asyncHandler(async (req, res) => {
  sendSuccess(res, await projectService.update(req.user, req.params.id, validateUpdateProject(req.body)));
});

const remove = asyncHandler(async (req, res) => {
  sendSuccess(res, await projectService.remove(req.user, req.params.id));
});

module.exports = { list, create, get, update, remove };
