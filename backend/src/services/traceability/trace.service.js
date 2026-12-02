/** Phase 5A API-level service: authorization (reuses project access rules), validation, and orchestration of sync + pure graph logic. */
const ApiError = require("../../utils/ApiError");
const { loadReadable, loadManageable } = require("../project.service");
const store = require("./trace.store");
const sync = require("./trace.sync.service");
const G = require("./trace.graph");
const { NODE_TYPES, PHASE_ORDER, ARTIFACT_ORDER, MAX_SCOPE_NODES } = require("./trace.constants");

const str = (v, max = 400) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined);
function scopeOf(v) {
  if (v === undefined || v === "") return "current";
  if (!G.SCOPES.includes(v)) throw ApiError.validation({ scope: [`scope must be one of ${G.SCOPES.join(", ")}`] });
  return v;
}
const csv = (v) => (typeof v === "string" && v ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20) : []);

async function load(projectId, scope) {
  const pid = String(projectId);
  const [nodes, edges] = await Promise.all([store.nodes.listByProject(pid), store.edges.listByProject(pid)]);
  return G.buildScope(nodes, edges, scope);
}

async function status(user, id) {
  const project = await loadReadable(id, user);
  await sync.ensureFresh(project._id);
  const pid = String(project._id);
  const [syncs, nodes, edges] = await Promise.all([store.syncs.listByProject(pid), store.nodes.listByProject(pid), store.edges.listByProject(pid)]);
  const skipped = {};
  syncs.forEach((s) => Object.entries(s.skipped || {}).forEach(([k, v]) => (skipped[k] = (skipped[k] || 0) + v)));
  const last = syncs.reduce((m, s) => (s.syncedAt && (!m || new Date(s.syncedAt) > m) ? new Date(s.syncedAt) : m), null);
  return {
    totals: { nodes: nodes.length, edges: edges.length, artifactVersions: syncs.length },
    versions: syncs.sort((a, b) => ARTIFACT_ORDER.indexOf(a.artifactType) - ARTIFACT_ORDER.indexOf(b.artifactType) || a.version - b.version).map((s) => ({ artifactType: s.artifactType, version: s.version, status: s.status, nodes: s.nodeCount, edges: s.edgeCount, skipped: s.skipped || {} })),
    skippedReferences: skipped, lastSyncedAt: last ? last.toISOString() : null,
    note: "Skipped references are links found in artifact content whose target could not be verified; they are never turned into relationships.",
  };
}

async function runSync(user, id, body = {}) {
  const project = await loadManageable(id, user);
  const mode = body && body.mode !== undefined ? body.mode : "backfill";
  if (!["backfill", "rebuild"].includes(mode)) throw ApiError.validation({ mode: ["mode must be backfill or rebuild"] });
  const summary = mode === "rebuild" ? await sync.rebuild(project._id) : await sync.backfill(project._id);
  return { mode, ...summary };
}

async function graph(user, id, query = {}) {
  const project = await loadReadable(id, user);
  const scope = scopeOf(query.scope);
  await sync.ensureFresh(project._id);
  const g = await load(project._id, scope);
  const types = csv(query.type), phases = csv(query.phase), statuses = csv(query.status), artifacts = csv(query.artifactType);
  for (const t of types) if (!NODE_TYPES.includes(t)) throw ApiError.validation({ type: [`Unknown node type "${t}"`] });
  let version;
  if (query.version !== undefined && query.version !== "") {
    version = Number(query.version);
    if (!Number.isInteger(version) || version < 1) throw ApiError.validation({ version: ["version must be a positive integer"] });
  }
  const keep = (n) => (!types.length || types.includes(n.nodeType)) && (!phases.length || phases.includes(n.phase)) && (!statuses.length || statuses.includes(n.status)) && (!artifacts.length || artifacts.includes(n.artifactType)) && (version === undefined || n.version === version);
  const filtered = g.nodes.filter(keep);
  const truncated = filtered.length > MAX_SCOPE_NODES;
  const nodes = filtered.slice(0, MAX_SCOPE_NODES);
  const keys = new Set(nodes.map((n) => n.nodeKey));
  const edges = g.edges.filter((e) => keys.has(e.source) && keys.has(e.target));
  const uniq = (arr) => [...new Set(arr)];
  return {
    scope, truncated,
    nodes: nodes.map(G.nodeDTO), edges,
    totals: { nodes: g.nodes.length, edges: g.edges.length, shownNodes: nodes.length, shownEdges: edges.length },
    facets: {
      nodeTypes: uniq(g.nodes.map((n) => n.nodeType)).sort(),
      phases: PHASE_ORDER.filter((p) => g.nodes.some((n) => n.phase === p)),
      versions: uniq(g.nodes.map((n) => n.version)).sort((a, b) => a - b),
      statuses: uniq(g.nodes.map((n) => n.status)).sort(),
      artifactTypes: ARTIFACT_ORDER.filter((t) => g.nodes.some((n) => n.artifactType === t)),
    },
  };
}

async function nodeDetail(user, id, query = {}) {
  const project = await loadReadable(id, user);
  const nodeKey = str(query.nodeKey);
  if (!nodeKey) throw ApiError.validation({ nodeKey: ["nodeKey is required"] });
  await sync.ensureFresh(project._id);
  const pid = String(project._id);
  const [nodes, edges] = await Promise.all([store.nodes.listByProject(pid), store.edges.listByProject(pid)]);
  const node = nodes.find((n) => n.nodeKey === nodeKey);
  if (!node) throw ApiError.notFound("Node not found in this project.");
  const dto = (e) => ({ id: e.edgeKey, source: e.sourceKey, target: e.targetKey, type: e.type, origin: e.origin, inferenceRule: e.inferenceRule || "", sourceVersion: e.sourceVersion, targetVersion: e.targetVersion, provenance: e.provenance, evidence: e.evidence });
  const title = new Map(nodes.map((n) => [n.nodeKey, n.title]));
  const decorate = (e) => ({ ...dto(e), sourceTitle: title.get(e.sourceKey) || "", targetTitle: title.get(e.targetKey) || "" });
  return {
    node: G.nodeDTO(node),
    outgoing: edges.filter((e) => e.sourceKey === nodeKey).map(decorate),
    incoming: edges.filter((e) => e.targetKey === nodeKey).map(decorate),
    versions: nodes.filter((n) => n.entityKey === node.entityKey).sort((a, b) => b.version - a.version).map((n) => ({ nodeKey: n.nodeKey, version: n.version, status: n.status, title: n.title })),
  };
}

async function impact(user, id, query = {}) {
  const project = await loadReadable(id, user);
  const scope = scopeOf(query.scope);
  let maxDepth = 10;
  if (query.maxDepth !== undefined && query.maxDepth !== "") {
    maxDepth = Number(query.maxDepth);
    if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 25) throw ApiError.validation({ maxDepth: ["maxDepth must be an integer from 1 to 25"] });
  }
  const nodeKey = str(query.nodeKey), entityKey = str(query.entityKey);
  if (!nodeKey && !entityKey) throw ApiError.validation({ nodeKey: ["Provide nodeKey or entityKey"] });
  await sync.ensureFresh(project._id);
  const g = await load(project._id, scope);
  const startKey = nodeKey && g.byKey.has(nodeKey) ? nodeKey : g.nodes.find((n) => n.entityKey === (entityKey || ""))?.nodeKey;
  if (!startKey) throw ApiError.notFound(`That artifact is not part of the "${scope}" graph of this project.`);
  const result = G.analyzeImpact(g, startKey, { maxDepth });
  return {
    scope, ...result,
    recommendations: G.recommendActions(result.affected),
    method: {
      type: "rule_based_graph_traversal",
      algorithm: "Breadth-first search that follows relationships from the changed item to everything that implements, depends on, tests, validates, documents, derives from or deploys it.",
      llmUsed: false, mlModelUsed: false,
      severityRules: G.SEVERITY_RULES,
      disclosure: "Severity is computed by the transparent rules above from relationship type, distance and whether relationships are explicit or inferred. It is not a prediction from a trained machine-learning model. Only relationships actually stored in the graph are followed; missing links are not guessed.",
    },
  };
}

async function coverage(user, id, query = {}) {
  const project = await loadReadable(id, user);
  const scope = scopeOf(query.scope);
  await sync.ensureFresh(project._id);
  return { scope, ...G.computeCoverage(await load(project._id, scope)) };
}

/** Removes the derived graph of a deleted project. */
async function purgeProject(projectId) {
  const pid = String(projectId);
  await Promise.all([store.nodes.deleteByProject(pid), store.edges.deleteByProject(pid), store.syncs.deleteByProject(pid)]);
}

module.exports = { status, runSync, graph, nodeDetail, impact, coverage, purgeProject };
