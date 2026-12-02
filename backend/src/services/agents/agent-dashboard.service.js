const repos = require("./repositories");
const registry = require("./registry");
const { relativeLabel } = require("../../utils/time");

const ACTIVITY_LIMIT = 8;
const APPROVAL_LIMIT = 10;

/**
 * Real agent activity and pending approvals for the dashboard, scoped to the projects the user can access.
 * Nothing is fabricated: both lists are empty until agents have actually run.
 *  - activity: latest executions. A completed run whose output is still an unapproved draft shows as "waiting".
 *  - approvals: projects whose latest requirements version is a draft awaiting human review.
 */
async function getAgentDashboard(projects) {
  if (!projects.length) return { activity: [], approvals: [] };
  const byId = new Map(projects.map((p) => [String(p._id), p]));
  const ids = projects.map((p) => p._id);

  const [executions, latestSets] = await Promise.all([
    repos.executions.recentForProjects(ids, ACTIVITY_LIMIT),
    repos.requirements.latestForProjects(ids),
  ]);

  const draftByExecution = new Map(latestSets.filter((s) => s.status === "draft" && s.executionId).map((s) => [String(s.executionId), s]));
  const labelOf = (type) => registry.get(type)?.label || type;

  const activity = executions.map((e) => {
    const draft = draftByExecution.get(String(e._id));
    let status = "running";
    let action = `Running in "${e.phaseName}"`;
    if (e.status === "completed") {
      status = draft ? "waiting" : "completed";
      const v = e.output && e.output.requirementSetVersion;
      action = v ? `Generated requirements v${v}${draft ? " (draft, needs review)" : ""}` : "Completed";
    } else if (e.status === "failed") {
      status = "failed";
      action = `Failed: ${e.error?.message || "unknown error"}`;
    }
    return {
      id: String(e._id),
      agent: labelOf(e.agentType),
      action,
      projectName: byId.get(String(e.projectId))?.name || "Project",
      status,
      timeLabel: relativeLabel(e.completedAt || e.startedAt),
    };
  });

  const approvals = latestSets
    .filter((s) => s.status === "draft")
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, APPROVAL_LIMIT)
    .map((s) => ({
      id: String(s._id),
      title: `Requirements v${s.version} (${s.source === "ai" ? "AI-generated draft" : "edited draft"})`,
      kind: "Requirements",
      projectName: byId.get(String(s.projectId))?.name || "Project",
      projectId: String(s.projectId),
      requestedBy: s.createdByName || "Unknown",
      requestedAtLabel: relativeLabel(s.createdAt),
    }));

  return { activity, approvals };
}

module.exports = { getAgentDashboard };
