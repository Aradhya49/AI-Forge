// Identifiers mirror frontend/src/types/user.ts and project.ts exactly.
const USER_ROLES = ["admin", "project_manager", "developer", "tester", "viewer"];
const DEFAULT_ROLE = "developer";

const METHODOLOGIES = [
  "agile_scrum",
  "waterfall",
  "v_model",
  "spiral",
  "iterative",
  "incremental",
  "hybrid",
];

const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "archived"];

module.exports = { USER_ROLES, DEFAULT_ROLE, METHODOLOGIES, PROJECT_STATUSES };
