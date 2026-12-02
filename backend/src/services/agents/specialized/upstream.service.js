/**
 * Loads the inputs an agent may use. Requirements live in the Phase 3A `RequirementSet` collection; everything else
 * in the generic `Artifact` collection. Returns one normalised shape for both so agents, the orchestrator and the
 * traceability code treat them alike.
 *
 *   { type, id, version, status, contentHash, content, label }
 */
const repos = require("../repositories");
const { collectIds } = require("../requirements/requirements.schema");

const LABELS = {
  requirements: "Requirements",
  planning: "Project plan",
  architecture: "Architecture",
  source_code: "Generated source code",
  test_suite: "Test suite",
  security_report: "Security analysis",
  documentation: "Documentation",
  devops_config: "DevOps configuration",
};

const shape = (type, d) => (d ? { type, id: String(d._id), version: d.version, status: d.status, contentHash: d.contentHash, content: d.content, label: LABELS[type] || type } : null);

/** approvedOnly=true: only human-approved versions count as agent input. approvedOnly=false: approved if any, else the latest (used when validating edits). */
async function loadCurrent(projectId, type, { approvedOnly = true } = {}) {
  if (type === "requirements") {
    const approved = await repos.requirements.latestApproved(projectId);
    if (approved || approvedOnly) return shape(type, approved);
    return shape(type, await repos.requirements.latest(projectId));
  }
  const approved = await repos.artifacts.latestApproved(projectId, type);
  if (approved || approvedOnly) return shape(type, approved);
  return shape(type, await repos.artifacts.latest(projectId, type));
}

/** Item ids of an artifact that other artifacts may point at (used to build `references[].itemIds`). */
function itemIdsOf(type, content) {
  if (!content) return new Set();
  if (type === "requirements") return collectIds(content);
  const ids = new Set();
  for (const key of ["tasks", "milestones", "sprints", "components", "dataModel", "apiEndpoints", "decisions", "cases", "findings"]) for (const it of content[key] || []) if (it.id) ids.add(it.id);
  for (const f of content.files || []) ids.add(f.path);
  return ids;
}

module.exports = { loadCurrent, itemIdsOf, LABELS };
