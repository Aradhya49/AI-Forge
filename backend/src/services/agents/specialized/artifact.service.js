const crypto = require("crypto");
const ApiError = require("../../../utils/ApiError");
const repos = require("../repositories");
const { loadReadable, loadManageable } = require("../../project.service");
const { loadCurrent, itemIdsOf, LABELS } = require("./upstream.service");
const { toArtifactDTO, toArtifactSummaryDTO } = require("./artifact.serializers");
const { createZip } = require("../../../utils/zip");
const { toMarkdown } = require("./markdown");

const ARTIFACT_TYPES = ["planning", "architecture", "source_code", "test_suite", "security_report", "documentation", "devops_config"];
const hashOf = (content) => crypto.createHash("sha256").update(JSON.stringify(content)).digest("hex");
const isDuplicateKey = (e) => e && (e.code === 11000 || e.code === "E11000");
const traceSync = () => require("../../traceability/trace.sync.service"); // lazy: avoids a require cycle
const registry = () => require("./registry-access"); // lazy: the registry requires the agents which require this file

function agentFor(type) {
  if (!ARTIFACT_TYPES.includes(type)) throw ApiError.notFound("Unknown artifact type.");
  return registry().byArtifactType(type);
}

function parseVersion(v) {
  const s = String(v);
  if (!/^\d{1,6}$/.test(s) || Number(s) < 1) throw ApiError.notFound("Artifact version not found.");
  return Number(s);
}

/** Item-level trace links extracted from content: who points at whom. Extension point for traceability / change impact. */
const LINK_FIELDS = { requirementIds: "traces_to", acceptanceCriteriaIds: "verifies", componentIds: "implements", codeFilePaths: "tests", dependsOn: "depends_on", componentId: "served_by", milestoneId: "belongs_to", testFilePath: "implemented_in" };
function extractLinks(content) {
  const links = [];
  const add = (fromId, toId, rel) => {
    if (fromId && toId && links.length < 1500) links.push({ fromId: String(fromId), toId: String(toId), rel });
  };
  for (const [key, value] of Object.entries(content || {})) {
    if (!Array.isArray(value)) continue;
    for (const it of value) {
      if (!it || typeof it !== "object") continue;
      const from = it.id || it.path;
      for (const [field, rel] of Object.entries(LINK_FIELDS)) {
        const v = it[field];
        if (Array.isArray(v)) v.forEach((t) => add(from, t, rel));
        else if (typeof v === "string" && v) add(from, v, rel);
      }
      if (key === "sprints") (it.taskIds || []).forEach((t) => add(it.id, t, "contains"));
      if (key === "findings") (it.affected || []).forEach((a) => a.referenceExists !== false && add(it.id, a.ref, "affects"));
    }
  }
  return links;
}

function buildReferences(upstream, links) {
  const targets = new Set(links.map((l) => l.toId));
  return (upstream || []).map((u) => ({
    kind: u.type === "requirements" ? "requirements" : "artifact",
    artifactType: u.type,
    artifactId: u.id,
    version: u.version,
    contentHash: u.contentHash,
    itemIds: [...itemIdsOf(u.type, u.content)].filter((id) => targets.has(id)).slice(0, 300),
  }));
}

/** Inserts the next immutable version (always "draft"). Retries if two writers race for the same version number. */
async function createVersion(data) {
  const links = extractLinks(data.content);
  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = await repos.artifacts.latest(data.projectId, data.type);
    const version = (latest ? latest.version : 0) + 1;
    try {
      const doc = await repos.artifacts.insert({
        projectId: data.projectId,
        type: data.type,
        version,
        parentVersion: latest ? latest.version : null,
        status: "draft",
        source: data.source,
        sourceAgent: data.sourceAgent || "",
        executionId: data.executionId || null,
        orchestrationId: data.orchestrationId || null,
        phaseId: data.phaseId,
        phaseName: data.phaseName,
        cycle: data.cycle,
        methodology: data.methodology,
        title: data.title || "",
        content: data.content,
        contentHash: hashOf(data.content),
        inputFingerprint: data.inputFingerprint || "",
        references: data.references || buildReferences(data.upstream, links),
        links,
        note: data.note || "",
        provider: data.provider,
        model: data.model,
        createdBy: data.createdBy,
        createdByName: data.createdByName || "",
      });
      await repos.artifacts.supersedeDrafts(data.projectId, data.type, version);
      await traceSync().syncAfterChange(data.projectId, data.type); // Phase 5A: keep the traceability graph in step (never throws)
      return doc;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw ApiError.conflict("This artifact was changed by someone else at the same time. Refresh and retry.");
}

const assertWritable = (project) => {
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
};

/** Which referenced inputs have been superseded by a newer approved version since this artifact was generated. */
function staleReasons(doc, approvedVersions) {
  return (doc.references || [])
    .filter((r) => approvedVersions[r.artifactType] && approvedVersions[r.artifactType] > r.version)
    .map((r) => ({ artifactType: r.artifactType, usedVersion: r.version, currentApprovedVersion: approvedVersions[r.artifactType] }));
}

/** All artifact types of a project (latest + approved summary), with staleness. Powers "available input artifacts". */
async function overview(user, projectId) {
  const project = await loadReadable(projectId, user);
  const [latest, approved, reqLatest, reqApproved, reqVersions] = await Promise.all([
    repos.artifacts.latestPerType(project._id),
    repos.artifacts.approvedPerType(project._id),
    repos.requirements.latest(project._id),
    repos.requirements.latestApproved(project._id),
    repos.requirements.listSummaries(project._id),
  ]);
  const approvedVersions = Object.fromEntries(approved.map((d) => [d.type, d.version]));
  if (reqApproved) approvedVersions.requirements = reqApproved.version;
  const L = new Map(latest.map((d) => [d.type, d]));
  const A = new Map(approved.map((d) => [d.type, d]));
  const items = [
    {
      type: "requirements",
      label: LABELS.requirements,
      agentType: "requirements_analysis",
      latest: reqLatest ? { version: reqLatest.version, status: reqLatest.status, createdAt: reqLatest.createdAt && new Date(reqLatest.createdAt).toISOString() } : null,
      approvedVersion: reqApproved ? reqApproved.version : null,
      versionCount: reqVersions.length,
      stale: [],
    },
    ...ARTIFACT_TYPES.map((type) => {
      const d = L.get(type);
      return {
        type,
        label: LABELS[type],
        agentType: registry().byArtifactType(type).type,
        latest: d ? { version: d.version, status: d.status, createdAt: d.createdAt && new Date(d.createdAt).toISOString(), id: String(d._id) } : null,
        approvedVersion: A.get(type)?.version ?? null,
        versionCount: d ? d.version : 0,
        stale: d ? staleReasons(d, approvedVersions) : [],
      };
    }),
  ];
  return { items };
}

/** Latest (full), approved (summary) and version list of one artifact type. */
async function get(user, projectId, type) {
  const project = await loadReadable(projectId, user);
  const agent = agentFor(type);
  const [latest, approved, versions] = await Promise.all([repos.artifacts.latest(project._id, type), repos.artifacts.latestApproved(project._id, type), repos.artifacts.listSummaries(project._id, type)]);
  return {
    type,
    label: LABELS[type],
    latest: latest ? toArtifactDTO(latest, agent.schema.summarize) : null,
    approved: approved ? toArtifactSummaryDTO(approved) : null,
    versions: versions.map(toArtifactSummaryDTO),
  };
}

async function getVersion(user, projectId, type, versionParam) {
  const project = await loadReadable(projectId, user);
  const agent = agentFor(type);
  const doc = await repos.artifacts.getVersion(project._id, type, parseVersion(versionParam));
  if (!doc) throw ApiError.notFound("Artifact version not found.");
  return toArtifactDTO(doc, agent.schema.summarize);
}

/** Human edit: validated against the artifact's schema, stored as a NEW draft version. */
async function saveEdit(user, projectId, type, body = {}) {
  const project = await loadManageable(projectId, user);
  assertWritable(project);
  const agent = agentFor(type);
  const latest = await repos.artifacts.latest(project._id, type);
  if (!latest) throw ApiError.conflict("There is nothing to edit yet. Run the agent first.");
  if (!Number.isInteger(body.baseVersion)) throw ApiError.validation({ baseVersion: ["baseVersion (the version you edited) is required"] });
  if (body.baseVersion !== latest.version) throw ApiError.conflict(`A newer version (v${latest.version}) exists. Reload and apply your edits to the latest version.`);
  const note = body.note === undefined ? "" : body.note;
  if (typeof note !== "string" || note.length > 500) throw ApiError.validation({ note: ["note must be text of at most 500 characters"] });

  const upstream = [];
  for (const t of agent.inputTypes()) {
    const cur = await loadCurrent(project._id, t, { approvedOnly: false });
    if (cur) upstream.push(cur);
  }
  const checked = agent.schema.normalize(body.content, agent.normalizeContext(upstream, "edit", latest.content));
  if (!checked.ok) throw ApiError.validation({ content: checked.errors });
  if (hashOf(checked.value) === latest.contentHash) throw ApiError.validation({ content: ["No changes to save."] });

  const doc = await createVersion({
    projectId: project._id,
    type,
    source: "user_edit",
    sourceAgent: latest.sourceAgent,
    content: checked.value,
    phaseId: latest.phaseId,
    phaseName: latest.phaseName,
    cycle: latest.cycle,
    methodology: project.methodology,
    title: latest.title,
    references: (latest.references || []).map((r) => ({ ...r, itemIds: r.itemIds || [] })),
    inputFingerprint: latest.inputFingerprint, // same inputs: an edit does not make the artifact "out of date"
    note: note.trim(),
    createdBy: user._id,
    createdByName: user.name,
  });
  return toArtifactDTO(doc, agent.schema.summarize);
}

/** Human approval of the latest draft. AI output is never approved automatically. */
async function approve(user, projectId, type, versionParam) {
  const project = await loadManageable(projectId, user);
  assertWritable(project);
  const agent = agentFor(type);
  const version = parseVersion(versionParam);
  const doc = await repos.artifacts.getVersion(project._id, type, version);
  if (!doc) throw ApiError.notFound("Artifact version not found.");
  if (doc.status !== "draft") throw ApiError.conflict(doc.status === "approved" ? "This version is already approved." : "Only the latest draft can be approved; this version has been superseded.");
  const approved = await repos.artifacts.approve(project._id, type, version, { approvedBy: user._id, approvedByName: user.name, approvedAt: new Date() });
  if (!approved) throw ApiError.conflict("This version changed while approving. Refresh and retry.");
  await repos.artifacts.supersedeOtherApproved(project._id, type, version);
  await traceSync().syncAfterChange(project._id, type);
  return toArtifactDTO(approved, agent.schema.summarize);
}

const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project";

/**
 * Builds a download. format: "zip" (files artifacts, default for them) | "md" | "json".
 * The archive only ever contains the stored text of the generated files; nothing is executed.
 */
async function download(user, projectId, type, versionParam, format) {
  const project = await loadReadable(projectId, user);
  agentFor(type);
  const doc = await repos.artifacts.getVersion(project._id, type, parseVersion(versionParam));
  if (!doc) throw ApiError.notFound("Artifact version not found.");
  const hasFiles = Array.isArray(doc.content.files) && doc.content.files.length > 0;
  const fmt = format || (hasFiles ? "zip" : "md");
  const base = `${safeName(project.name)}-${type}-v${doc.version}`;
  const metaLines = [`Project: ${project.name}`, `Version: ${doc.version} (${doc.status === "approved" ? "approved" : "DRAFT - not approved"})`, `Source: ${doc.source === "ai" ? "AI-generated" : "edited by a person"}`];
  if (fmt === "json") {
    return { filename: `${base}.json`, contentType: "application/json; charset=utf-8", body: Buffer.from(JSON.stringify({ type, version: doc.version, status: doc.status, content: doc.content }, null, 2)) };
  }
  if (fmt === "md") return { filename: `${base}.md`, contentType: "text/markdown; charset=utf-8", body: Buffer.from(toMarkdown(`${LABELS[type]} v${doc.version}`, doc.content, metaLines)) };
  if (fmt === "zip") {
    if (!hasFiles) throw ApiError.validation({ format: ["This artifact has no files; download it as md or json."] });
    const manifest = { project: project.name, artifactType: type, version: doc.version, status: doc.status, source: doc.source, generatedAt: new Date().toISOString(), notice: "Generated by AI-Forge. Review before use. Files have not been executed or deployed by AI-Forge." };
    const entries = [...doc.content.files.map((f) => ({ name: `${base}/${f.path}`, content: f.content })), { name: `${base}/AI-FORGE-MANIFEST.json`, content: JSON.stringify(manifest, null, 2) }];
    return { filename: `${base}.zip`, contentType: "application/zip", body: createZip(entries) };
  }
  throw ApiError.validation({ format: ["format must be zip, md or json"] });
}

module.exports = { ARTIFACT_TYPES, createVersion, overview, get, getVersion, saveEdit, approve, download, extractLinks, buildReferences };
