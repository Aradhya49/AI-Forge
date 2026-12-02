const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const ApiError = require("../utils/ApiError");
const projectService = require("../services/project.service");
const mlService = require("../services/ml.service");
const upstream = require(
  "../services/agents/specialized/upstream.service"
);

function handler(action, useBody = false) {
  return asyncHandler(async (req, res) => {
    await projectService.loadReadable(
      req.params.id,
      req.user
    );

    const data = useBody
      ? await action(req.body)
      : await action();

    sendSuccess(res, data);
  });
}

const risk = handler(async (body) => {
  const fields = [
    "total_tasks",
    "overdue_tasks",
    "blocked_tasks",
    "critical_security_findings",
    "requirement_changes",
    "test_coverage",
  ];

  const missing = fields.filter(
    (field) =>
      typeof body?.[field] !== "number" ||
      !Number.isFinite(body[field])
  );

  if (missing.length) {
    throw ApiError.validation(
      { missing_or_invalid_fields: missing },
      "All risk inputs must be provided as numbers."
    );
  }

  return mlService.predictRisk(body);
}, true);

const tasks = asyncHandler(async (req, res) => {
  const project = await projectService.loadReadable(
    req.params.id,
    req.user
  );

  const plan = await upstream.loadCurrent(
    project._id,
    "planning",
    { approvedOnly: true }
  );

  const items = Array.isArray(plan?.content?.tasks)
    ? plan.content.tasks
    : [];

  sendSuccess(res, {
    tasks: items.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description || "",
    })),
    planningVersion: plan?.version ?? null,
  });
});

module.exports = {
  tasks,
  health: handler(mlService.health),
  metrics: handler(mlService.metrics),
  defectFeatures: handler(mlService.defectFeatures),
  effort: handler(mlService.predictEffort, true),
  defect: handler(mlService.predictDefect, true),
  risk,
};