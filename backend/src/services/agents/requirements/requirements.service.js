const crypto = require("crypto");
const ApiError = require("../../../utils/ApiError");
const repos = require("../repositories");
const { loadReadable, loadManageable } = require("../../project.service");
const { normalizeContent, collectIds, summarize } = require("./requirements.schema");
const { toRequirementSetDTO, toRequirementSummaryDTO } = require("../agent.serializers");

const hashOf = (content) => crypto.createHash("sha256").update(JSON.stringify(content)).digest("hex");
const isDuplicateKey = (e) => e && (e.code === 11000 || e.code === "E11000");

/**
 * Inserts the next immutable version (always status "draft"). Retries if two writers race for the same version number.
 * Older drafts are marked "superseded"; an approved version stays approved until a newer one is approved.
 */
async function createVersion(data) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = await repos.requirements.latest(data.projectId);
    const version = (latest ? latest.version : 0) + 1;
    try {
      const doc = await repos.requirements.insert({
        projectId: data.projectId,
        version,
        parentVersion: latest ? latest.version : null,
        status: "draft",
        source: data.source,
        executionId: data.executionId || null,
        phaseId: data.phaseId,
        cycle: data.cycle,
        methodology: data.methodology,
        content: data.content,
        counters: data.counters || {},
        contentHash: hashOf(data.content),
        note: data.note || "",
        provider: data.provider,
        model: data.model,
        createdBy: data.createdBy,
        createdByName: data.createdByName || "",
      });
      await repos.requirements.supersedeDrafts(data.projectId, version);
      await require("../../traceability/trace.sync.service").syncAfterChange(data.projectId, "requirements"); // Phase 5A
      return doc;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw ApiError.conflict("Requirements were changed by someone else at the same time. Refresh and retry.");
}

function assertWritable(project) {
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
}

/** Latest version (full), the approved version (summary) and the version list. */
async function overview(user, projectId) {
  const project = await loadReadable(projectId, user);
  const [latest, approved, versions] = await Promise.all([
    repos.requirements.latest(project._id),
    repos.requirements.latestApproved(project._id),
    repos.requirements.listSummaries(project._id),
  ]);
  return {
    latest: latest ? toRequirementSetDTO(latest) : null,
    approved: approved ? toRequirementSummaryDTO(approved) : null,
    versions: versions.map(toRequirementSummaryDTO),
  };
}

async function getVersion(user, projectId, versionParam) {
  const project = await loadReadable(projectId, user);
  const version = parseVersion(versionParam);
  const doc = await repos.requirements.getVersion(project._id, version);
  if (!doc) throw ApiError.notFound("Requirements version not found.");
  return toRequirementSetDTO(doc);
}

function parseVersion(v) {
  if (typeof v !== "string" && typeof v !== "number") throw ApiError.notFound("Requirements version not found.");
  const s = String(v);
  if (!/^\d{1,6}$/.test(s) || Number(s) < 1) throw ApiError.notFound("Requirements version not found.");
  return Number(s);
}

/** Human edit: validates against the base version and stores a NEW draft version. */
async function saveEdit(user, projectId, body = {}) {
  const project = await loadManageable(projectId, user);
  assertWritable(project);
  const latest = await repos.requirements.latest(project._id);
  if (!latest) throw ApiError.conflict("There are no requirements to edit yet. Run the Requirements Analysis Agent first.");
  if (!Number.isInteger(body.baseVersion)) throw ApiError.validation({ baseVersion: ["baseVersion (the version you edited) is required"] });
  if (body.baseVersion !== latest.version) {
    throw ApiError.conflict(`A newer version (v${latest.version}) exists. Reload and apply your edits to the latest version.`);
  }
  const note = body.note === undefined ? "" : body.note;
  if (typeof note !== "string" || note.length > 500) throw ApiError.validation({ note: ["note must be text of at most 500 characters"] });

  const checked = normalizeContent(body.content, { mode: "edit", counters: latest.counters || {}, knownIds: collectIds(latest.content) });
  if (!checked.ok) throw ApiError.validation({ content: checked.errors });
  if (hashOf(checked.value) === latest.contentHash) throw ApiError.validation({ content: ["No changes to save."] });

  const doc = await createVersion({
    projectId: project._id,
    source: "user_edit",
    content: checked.value,
    counters: checked.counters,
    phaseId: latest.phaseId,
    cycle: latest.cycle,
    methodology: project.methodology,
    note: note.trim(),
    createdBy: user._id,
    createdByName: user.name,
  });
  return toRequirementSetDTO(doc);
}

/** Human approval of a draft version. AI output is never approved automatically. */
async function approve(user, projectId, versionParam) {
  const project = await loadManageable(projectId, user);
  assertWritable(project);
  const version = parseVersion(versionParam);
  const doc = await repos.requirements.getVersion(project._id, version);
  if (!doc) throw ApiError.notFound("Requirements version not found.");
  if (doc.status !== "draft") {
    throw ApiError.conflict(doc.status === "approved" ? "This version is already approved." : "Only the latest draft can be approved; this version has been superseded.");
  }
  const approved = await repos.requirements.approve(project._id, version, { approvedBy: user._id, approvedByName: user.name, approvedAt: new Date() });
  if (!approved) throw ApiError.conflict("This version changed while approving. Refresh and retry.");
  await repos.requirements.supersedeOtherApproved(project._id, version);
  await require("../../traceability/trace.sync.service").syncAfterChange(project._id, "requirements");
  return toRequirementSetDTO(approved);
}

module.exports = { createVersion, overview, getVersion, saveEdit, approve, summarize };
