const Project = require("../models/Project");
const { METHODOLOGIES, PROJECT_STATUSES } = require("../config/constants");
const { toProjectDTO } = require("../utils/serializers");
const { accessFilter } = require("./project.service");
const { getAgentDashboard } = require("./agents/agent-dashboard.service");

const RECENT_LIMIT = 5;

/**
 * Real, user-scoped dashboard data. `projects`, `approvals` and `activity` match the frontend's
 * DashboardData interface; `stats` is an additive extension. Approvals (requirements drafts awaiting
 * review) and agent activity come from real agent executions; they are empty until agents have run.
 */
async function getDashboard(user) {
  const match = accessFilter(user); // aggregate() does not cast, but user._id is already an ObjectId
  const [statusRows, methodologyRows, recent, accessible] = await Promise.all([
    Project.aggregate([{ $match: match }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    Project.aggregate([{ $match: match }, { $group: { _id: "$methodology", count: { $sum: 1 } } }]),
    Project.find(match).sort({ updatedAt: -1, _id: -1 }).limit(RECENT_LIMIT).lean(),
    Project.find(match).select("_id name").lean(),
  ]);
  const { activity, approvals } = await getAgentDashboard(accessible);

  const byStatus = Object.fromEntries(PROJECT_STATUSES.map((s) => [s, 0]));
  for (const row of statusRows) if (row._id in byStatus) byStatus[row._id] = row.count;

  const byMethodology = Object.fromEntries(METHODOLOGIES.map((m) => [m, 0]));
  for (const row of methodologyRows) if (row._id in byMethodology) byMethodology[row._id] = row.count;

  return {
    projects: recent.map(toProjectDTO),
    approvals,
    activity,
    stats: {
      totalProjects: Object.values(byStatus).reduce((a, b) => a + b, 0),
      activeProjects: byStatus.active,
      byStatus,
      byMethodology,
      methodologiesInUse: METHODOLOGIES.filter((m) => byMethodology[m] > 0).sort(
        (a, b) => byMethodology[b] - byMethodology[a],
      ),
    },
  };
}

module.exports = { getDashboard };
