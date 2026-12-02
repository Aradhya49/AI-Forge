/**
 * Phase 5B.2 - advanced change-impact analysis. Deterministic, read-only, no LLM / ML.
 * Reuses: Phase 5B.1 requirement comparison (what changed), Phase 5A graph scope + BFS impact traversal (what is affected).
 * Only relationships stored in the graph are followed; nothing is invented.
 */
const ApiError = require("../../utils/ApiError");
const { loadReadable } = require("../project.service");
const requirementsCompare = require("../agents/requirements/requirements.compare");
const store = require("./trace.store");
const sync = require("./trace.sync.service");
const G = require("./trace.graph");

const LEVELS = ["low", "medium", "high"];
const REQ_SECTIONS = new Set(["functionalRequirements", "nonFunctionalRequirements"]);
const ID_RE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,6}$/;
const MAX_IDS = 20;
const DESIGN_TYPES = new Set(["component", "data_entity", "api_endpoint", "task"]);

const METHOD = {
  type: "rule_based_graph_traversal", llmUsed: false, mlModelUsed: false, readOnly: true,
  severityRules: [...G.SEVERITY_RULES, { id: "C1", severity: "uplift", text: "A REMOVED requirement raises the severity of every artifact built on it by one level (low to medium, medium to high), because the artifact now depends on something that no longer exists." }],
  disclosure: "Severity comes from the transparent rules above, not from a trained model. Only relationships stored in the traceability graph are followed; missing links are reported as gaps and never guessed.",
};

function parseIds(v) {
  if (v === undefined || v === "") return [];
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : null;
  if (!raw) throw ApiError.validation({ requirementId: ["requirementId must be a string or a list of strings"] });
  const ids = [...new Set(raw.map((x) => (typeof x === "string" ? x.trim() : x)).filter((x) => x !== ""))];
  if (ids.length > MAX_IDS) throw ApiError.validation({ requirementId: [`At most ${MAX_IDS} requirement ids are allowed`] });
  for (const id of ids) if (typeof id !== "string" || !ID_RE.test(id)) throw ApiError.validation({ requirementId: [`Invalid requirement id "${String(id).slice(0, 40)}"`] });
  return ids;
}
function parseMaxDepth(v) {
  if (v === undefined || v === "") return 10;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 25) throw ApiError.validation({ maxDepth: ["maxDepth must be an integer from 1 to 25"] });
  return n;
}
function parseScope(v) {
  if (v === undefined || v === "") return "current";
  if (!G.SCOPES.includes(v)) throw ApiError.validation({ scope: [`scope must be one of ${G.SCOPES.join(", ")}`] });
  return v;
}

async function loadAll(projectId) {
  const pid = String(projectId);
  const [nodes, edges] = await Promise.all([store.nodes.listByProject(pid), store.edges.listByProject(pid)]);
  return { nodes, edges };
}

/** Which kinds of downstream links the requirement has in the graph (same definitions as Phase 5A coverage). */
function traceabilityOf(graph, startKeys) {
  const starts = new Set(startKeys);
  const inc = graph.edges.filter((e) => starts.has(e.target));
  const has = (types, rel) => inc.some((e) => e.type === rel && types.has(graph.byKey.get(e.source)?.nodeType));
  const t = { hasImplementation: has(new Set(["source_file"]), "IMPLEMENTS"), hasDesignOrPlan: has(DESIGN_TYPES, "IMPLEMENTS"), hasTest: has(new Set(["test_case"]), "VALIDATES"), directLinks: inc.length };
  const gaps = [];
  if (!t.hasDesignOrPlan) gaps.push("no_design_or_plan_link");
  if (!t.hasImplementation) gaps.push("no_implementation_link");
  if (!t.hasTest) gaps.push("no_test_link");
  return { ...t, gaps };
}

const uplift = (sev) => LEVELS[Math.min(2, LEVELS.indexOf(sev) + 1)];

/**
 * Traverses from every start node (version nodes of one requirement) and merges the results, deduplicated by artifact entity.
 * Returns affected artifacts with severity, shortest dependency path (with per-step evidence) and the requirement version basis.
 */
function analyzeRequirement(graph, startNodes, { maxDepth, changeType, basisOf = () => "current" }) {
  const reqEntity = startNodes[0].entityKey;
  const edgeById = new Map(graph.edges.map((e) => [e.id, e]));
  const byEntity = new Map();
  let truncated = false;
  for (const start of startNodes) {
    const res = G.analyzeImpact(graph, start.nodeKey, { maxDepth });
    truncated = truncated || res.truncated;
    for (const a of res.affected) {
      if (a.node.entityKey === reqEntity) continue;
      const cur = byEntity.get(a.node.entityKey);
      const basis = basisOf(start);
      if (!cur) { byEntity.set(a.node.entityKey, { best: a, bases: new Set([basis]), versions: new Map([[a.node.id, a.node]]) }); continue; }
      cur.bases.add(basis); cur.versions.set(a.node.id, a.node);
      const better = a.depth < cur.best.depth || (a.depth === cur.best.depth && (LEVELS.indexOf(a.severity) > LEVELS.indexOf(cur.best.severity) || (LEVELS.indexOf(a.severity) === LEVELS.indexOf(cur.best.severity) && a.node.version > cur.best.node.version)));
      if (better) cur.best = a;
    }
  }
  const affected = [...byEntity.values()].map(({ best: a, bases, versions }) => {
    let severity = a.severity;
    const rules = [...a.rules];
    if (changeType === "removed") { severity = uplift(severity); rules.push("C1"); }
    const latest = [...versions.values()].sort((x, y) => y.version - x.version)[0];
    return {
      node: a.node, entityKey: a.node.entityKey, depth: a.depth, impactType: a.depth === 1 ? "direct" : "indirect", severity, rules,
      shortestPathCount: a.shortestPathCount, versionMismatch: a.versionMismatch,
      requirementVersionBasis: [...bases].sort(),
      artifactVersionsAffected: [...versions.values()].map((n) => n.version).sort((x, y) => x - y),
      latestVersionNode: latest.id,
      existsInCurrentGraph: graph.currentEntities ? graph.currentEntities.has(a.node.entityKey) : undefined,
      path: a.path.map((s) => {
        const e = edgeById.get(s.edgeId) || {};
        return { ...s, evidence: { origin: e.origin, inferenceRule: e.inferenceRule || "", evidence: e.evidence || {}, provenance: e.provenance || {}, versionMismatch: !!e.versionMismatch } };
      }),
    };
  }).sort((a, b) => a.depth - b.depth || LEVELS.indexOf(b.severity) - LEVELS.indexOf(a.severity) || a.node.id.localeCompare(b.node.id));
  return { affected, truncated };
}

const countBy = (affected) => {
  const c = { high: 0, medium: 0, low: 0 };
  affected.forEach((a) => (c[a.severity] += 1));
  return c;
};
const overall = (c, n) => (!n ? "none" : c.high ? "high" : c.medium ? "medium" : "low");

/** Merges per-requirement results into one deduplicated artifact list. */
function mergeArtifacts(entries) {
  const map = new Map();
  for (const r of entries) {
    for (const a of r.impact.affected) {
      const cause = { requirementId: r.requirementId, changeType: r.changeType, depth: a.depth, impactType: a.impactType, severity: a.severity, rules: a.rules, requirementVersionBasis: a.requirementVersionBasis, path: a.path };
      const cur = map.get(a.entityKey);
      if (!cur) { map.set(a.entityKey, { node: a.node, entityKey: a.entityKey, depth: a.depth, impactType: a.impactType, severity: a.severity, existsInCurrentGraph: a.existsInCurrentGraph, causedBy: [cause] }); continue; }
      cur.causedBy.push(cause);
      if (LEVELS.indexOf(a.severity) > LEVELS.indexOf(cur.severity)) cur.severity = a.severity;
      if (a.depth < cur.depth) { cur.depth = a.depth; cur.impactType = a.impactType; }
      if (a.node.version > cur.node.version) cur.node = a.node;
    }
  }
  return [...map.values()].sort((a, b) => a.depth - b.depth || LEVELS.indexOf(b.severity) - LEVELS.indexOf(a.severity) || a.node.id.localeCompare(b.node.id));
}

function summarize(entries, artifacts, extra = {}) {
  const c = countBy(artifacts);
  return {
    totalAffectedArtifacts: artifacts.length,
    direct: artifacts.filter((a) => a.impactType === "direct").length,
    indirect: artifacts.filter((a) => a.impactType === "indirect").length,
    bySeverity: c, severity: overall(c, artifacts.length),
    requirementsWithoutTraceability: entries.filter((r) => r.missingTraceability).map((r) => r.requirementId),
    ...extra,
  };
}

function buildEntry(graph, requirementId, changeType, startNodes, maxDepth, basisOf, extra = {}) {
  const entry = { requirementId, changeType, entityKey: `requirements:${requirementId}`, startNodes: startNodes.map((n) => n.nodeKey), ...extra };
  if (!startNodes.length) {
    return { ...entry, historical: changeType === "removed", impact: { affected: [], summary: { direct: 0, indirect: 0, total: 0, severity: "none", bySeverity: { high: 0, medium: 0, low: 0 } }, truncated: false }, traceability: null, missingTraceability: false, notes: ["No graph node exists for this requirement version, so no relationships could be followed."] };
  }
  const { affected, truncated } = analyzeRequirement(graph, startNodes, { maxDepth, changeType, basisOf });
  const c = countBy(affected);
  const traceability = traceabilityOf(graph, startNodes.map((n) => n.nodeKey));
  const missing = affected.length === 0;
  const notes = [];
  if (changeType === "removed") notes.push("Removed requirement: relationships come from the stored history of the version it was removed from.");
  if (changeType === "added" && missing) notes.push("Newly added requirement has no stored downstream relationships yet; none were inferred.");
  else if (missing) notes.push("No stored downstream relationships were found for this requirement.");
  return {
    ...entry, historical: changeType === "removed",
    impact: { affected, truncated, summary: { direct: affected.filter((a) => a.depth === 1).length, indirect: affected.filter((a) => a.depth > 1).length, total: affected.length, severity: overall(c, affected.length), bySeverity: c } },
    traceability, missingTraceability: missing, notes,
  };
}

/** Impact of requirement changes between two stored versions (Phase 5B.1 comparison + Phase 5A graph). */
async function analyze(user, projectId, query = {}) {
  const wanted = parseIds(query.requirementId);
  const maxDepth = parseMaxDepth(query.maxDepth);
  const cmp = await requirementsCompare.compare(user, projectId, query); // authorization, version validation, 404s
  const project = await loadReadable(projectId, user);
  await sync.ensureFresh(project._id);
  const { nodes, edges } = await loadAll(project._id);
  const graph = G.buildScope(nodes, edges, "all"); // history needed: removed requirements and the version each artifact was built on
  graph.currentEntities = new Set(G.buildScope(nodes, edges, "current").nodes.map((n) => n.entityKey));

  const fromV = cmp.from.version, toV = cmp.to.version;
  const nodeAt = (id, v) => graph.byKey.get(`requirements:${id}@v${v}`);
  const changes = [
    ...cmp.added.map((x) => ({ ...x, changeType: "added" })),
    ...cmp.removed.map((x) => ({ ...x, changeType: "removed" })),
    ...cmp.modified.map((x) => ({ ...x, changeType: "modified" })),
  ];
  const relevant = changes.filter((c) => REQ_SECTIONS.has(c.section));
  const ignored = changes.length - relevant.length;
  const selected = wanted.length ? relevant.filter((c) => wanted.includes(c.id)) : relevant;
  const notChanged = wanted.filter((id) => !relevant.some((c) => c.id === id));
  const order = { added: 0, modified: 1, removed: 2 };
  selected.sort((a, b) => order[a.changeType] - order[b.changeType] || a.id.localeCompare(b.id, undefined, { numeric: true }));

  const entries = selected.map((c) => {
    const starts = c.changeType === "added" ? [nodeAt(c.id, toV)] : c.changeType === "removed" ? [nodeAt(c.id, fromV)] : [nodeAt(c.id, fromV), nodeAt(c.id, toV)];
    const present = starts.filter(Boolean);
    const basisOf = (n) => (n.version === fromV ? "from" : "to");
    const title = (c.item && c.item.title) || (c.item && c.item.description) || undefined;
    return buildEntry(graph, c.id, c.changeType, present, maxDepth, basisOf, { section: c.section, ...(title ? { title } : {}), ...(c.changes ? { changes: c.changes } : {}) });
  });
  const artifacts = mergeArtifacts(entries);
  return {
    projectId: String(project._id), mode: "version_comparison", from: cmp.from, to: cmp.to, maxDepth,
    summary: summarize(entries, artifacts, { changedRequirements: entries.length, added: entries.filter((e) => e.changeType === "added").length, removed: entries.filter((e) => e.changeType === "removed").length, modified: entries.filter((e) => e.changeType === "modified").length, ignoredNonRequirementChanges: ignored }),
    requestedButNotChanged: notChanged,
    requirements: entries, affectedArtifacts: artifacts, method: METHOD,
  };
}

/** Read-only hypothetical: "what would be affected if these requirements were modified / removed". Persists nothing. */
async function whatIf(user, projectId, body = {}) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const ids = parseIds(b.requirementIds);
  if (!ids.length) throw ApiError.validation({ requirementIds: ["Provide at least one requirement id"] });
  const changeType = b.changeType === undefined ? "modified" : b.changeType;
  if (!["modified", "removed"].includes(changeType)) throw ApiError.validation({ changeType: ["changeType must be modified or removed"] });
  const scope = parseScope(b.scope);
  const maxDepth = parseMaxDepth(b.maxDepth);
  const project = await loadReadable(projectId, user);
  await sync.ensureFresh(project._id);
  const { nodes, edges } = await loadAll(project._id);
  const graph = G.buildScope(nodes, edges, scope);
  graph.currentEntities = new Set(G.buildScope(nodes, edges, "current").nodes.map((n) => n.entityKey));

  const notFound = [];
  const entries = [];
  for (const id of ids) {
    const starts = graph.nodes.filter((n) => n.entityKey === `requirements:${id}` && n.nodeType === "requirement").sort((a, b) => a.version - b.version);
    if (!starts.length) { notFound.push(id); continue; }
    entries.push(buildEntry(graph, id, changeType, starts, maxDepth, (n) => `v${n.version}`, { title: starts[starts.length - 1].title }));
  }
  const artifacts = mergeArtifacts(entries);
  return {
    projectId: String(project._id), mode: "what_if", hypothetical: true, persisted: false, scope, changeType, maxDepth,
    summary: summarize(entries, artifacts, { requirementsAnalyzed: entries.length }),
    notFound, requirements: entries, affectedArtifacts: artifacts, method: METHOD,
  };
}

module.exports = { analyze, whatIf };
