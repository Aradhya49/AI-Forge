/**
 * Phase 5B.3 - cross-SDLC consistency monitoring. Deterministic, read-only, no LLM / ML.
 * Reuses the Phase 5A graph store/scope/cycle detection. Nothing is regenerated, approved or modified.
 * Each finding has a `classification`:
 *   confirmed_inconsistency - stored data contradicts itself (stale version, removed/unknown target, invalid reference, cycle)
 *   missing_traceability    - a link is absent; this is a gap, NOT proof of an inconsistency
 */
const { loadReadable } = require("../project.service");
const store = require("./trace.store");
const sync = require("./trace.sync.service");
const G = require("./trace.graph");
const { ARTIFACT_ORDER, HARD_EDGE_TYPES } = require("./trace.constants");

const SEV = ["low", "medium", "high"];
const FINDING_TYPES = ["stale_downstream_artifact", "requirement_without_implementation", "requirement_without_test", "unlinked_artifact", "reference_to_removed_requirement", "reference_to_unknown_requirement", "invalid_artifact_reference", "missing_upstream_artifact", "circular_dependency"];
const DOWNSTREAM_NEEDS_UPSTREAM = new Set(["task", "component", "data_entity", "api_endpoint", "source_file", "test_case"]);
const MISSING = "missing_traceability", CONFIRMED = "confirmed_inconsistency";

const ref = (n) => ({ artifactType: n.artifactType, itemId: n.itemId, entityKey: n.entityKey, nodeKey: n.nodeKey, version: n.version, title: n.title || "" });

function analyzeGraph(nodes, edges) {
  const scope = G.buildScope(nodes, edges, "current");
  const cur = scope.nodes;
  const curKeys = new Set(cur.map((n) => n.nodeKey));
  const allByKey = new Map(nodes.map((n) => [n.nodeKey, n]));
  const curByEntity = new Map(cur.map((n) => [n.entityKey, n]));
  const histEntities = new Set(nodes.map((n) => n.entityKey));
  const findings = [];
  const add = (f) => findings.push({ id: `${f.type}:${f.artifact.nodeKey || f.artifact.entityKey}${f.evidence.edgeKey ? `:${f.evidence.edgeKey}` : ""}`, ...f });

  for (const e of edges) {
    const src = allByKey.get(e.sourceKey);
    if (!src) {
      add({ type: "invalid_artifact_reference", severity: "high", classification: CONFIRMED, artifact: { entityKey: e.sourceEntityKey || e.sourceKey, nodeKey: e.sourceKey, version: e.sourceVersion }, evidence: { edgeKey: e.edgeKey, relation: e.type, missing: "source", sourceKey: e.sourceKey, targetKey: e.targetKey }, recommendedAction: "Rebuild the traceability graph; the edge's source artifact version does not exist." });
      continue;
    }
    if (!curKeys.has(src.nodeKey)) continue; // only artifacts in the current graph are monitored
    const tgt = allByKey.get(e.targetKey);
    const base = { edgeKey: e.edgeKey, relation: e.type, origin: e.origin, ...(e.evidence && Object.keys(e.evidence).length ? { source: e.evidence } : {}) };
    if (!tgt) {
      const isReq = String(e.targetEntityKey || "").startsWith("requirements:");
      if (isReq && !histEntities.has(e.targetEntityKey)) add({ type: "reference_to_unknown_requirement", severity: "high", classification: CONFIRMED, artifact: ref(src), evidence: { ...base, referenced: e.targetEntityKey, referencedVersion: e.targetVersion }, recommendedAction: `Correct or remove the reference to ${e.targetEntityKey}; it does not exist in any stored requirement version.` });
      else add({ type: "invalid_artifact_reference", severity: "high", classification: CONFIRMED, artifact: ref(src), evidence: { ...base, referenced: e.targetKey, missing: "target" }, recommendedAction: "Fix the reference so it points to an existing artifact version, or rebuild the graph." });
      continue;
    }
    const latestT = curByEntity.get(tgt.entityKey);
    if (!latestT) {
      if (tgt.nodeType === "requirement") add({ type: "reference_to_removed_requirement", severity: "high", classification: CONFIRMED, artifact: ref(src), evidence: { ...base, referenced: tgt.entityKey, referencedVersion: tgt.version, referencedStatus: "absent from the current requirement version" }, recommendedAction: `Review ${src.itemId}: ${tgt.itemId} was removed from the current requirements. Re-link to a replacement or retire the artifact.` });
      continue;
    }
    if (latestT.version > tgt.version) {
      const hard = tgt.nodeType === "requirement" && HARD_EDGE_TYPES.has(e.type);
      add({ type: "stale_downstream_artifact", severity: hard ? "high" : "medium", classification: CONFIRMED, artifact: ref(src), evidence: { ...base, referenced: tgt.entityKey, referencedVersion: tgt.version, latestUpstreamVersion: latestT.version, versionsBehind: latestT.version - tgt.version }, recommendedAction: `Review ${src.itemId} against ${tgt.entityKey} v${latestT.version} and update it or confirm it is still valid (no automatic change was made).` });
    }
  }

  // Coverage gaps / unlinked artifacts: entity-level over links asserted by current artifacts (a stale link still counts as a link).
  const out = new Map(), inc = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const e of edges) {
    const s = allByKey.get(e.sourceKey);
    if (!s || !curKeys.has(s.nodeKey) || !allByKey.get(e.targetKey)) continue;
    push(out, s.entityKey, e); push(inc, e.targetEntityKey, { type: e.type, srcType: s.nodeType });
  }
  for (const r of cur.filter((n) => n.nodeType === "requirement")) {
    const links = inc.get(r.entityKey) || [];
    if (!links.some((l) => l.type === "IMPLEMENTS" && l.srcType === "source_file"))
      add({ type: "requirement_without_implementation", severity: "medium", classification: MISSING, artifact: ref(r), evidence: { directLinks: links.length, expected: "IMPLEMENTS from a source_file" }, recommendedAction: `Link an implementation (source file) to ${r.itemId}, or confirm it is not yet implemented.` });
    if (!links.some((l) => l.type === "VALIDATES" && l.srcType === "test_case"))
      add({ type: "requirement_without_test", severity: "medium", classification: MISSING, artifact: ref(r), evidence: { directLinks: links.length, expected: "VALIDATES from a test_case" }, recommendedAction: `Add or link a test case that validates ${r.itemId}.` });
  }
  for (const n of cur) {
    if (n.nodeType === "requirement") continue;
    const o = (out.get(n.entityKey) || []).length, i = (inc.get(n.entityKey) || []).length;
    if (!o && !i) add({ type: "unlinked_artifact", severity: "low", classification: MISSING, artifact: ref(n), evidence: { incoming: 0, outgoing: 0 }, recommendedAction: `Link ${n.itemId} to the requirement or design item it relates to, or remove it if obsolete.` });
    else if (!o && DOWNSTREAM_NEEDS_UPSTREAM.has(n.nodeType)) add({ type: "missing_upstream_artifact", severity: "medium", classification: MISSING, artifact: ref(n), evidence: { incoming: i, outgoing: 0, expected: "a link to an upstream requirement or design item" }, recommendedAction: `Trace ${n.itemId} back to the requirement or design item it implements.` });
  }
  const present = new Set(cur.map((n) => n.artifactType));
  if (present.size && !present.has("requirements")) {
    const first = ARTIFACT_ORDER.find((t) => present.has(t));
    add({ type: "missing_upstream_artifact", severity: "high", classification: MISSING, artifact: { artifactType: first, entityKey: `artifact:${first}`, nodeKey: `artifact:${first}`, version: scope.latest.get(first) }, evidence: { present: [...present].sort(), missing: "requirements" }, recommendedAction: "Create and approve a requirements artifact before relying on downstream artifacts." });
  }

  const adj = G.impactAdjacency(scope.edges);
  for (const comp of G.findCycles(cur.map((n) => n.nodeKey), adj)) {
    add({ type: "circular_dependency", severity: "high", classification: CONFIRMED, artifact: ref(scope.byKey.get(comp[0])), evidence: { cycle: comp.slice().sort(), length: comp.length }, recommendedAction: "Break the cycle by removing or redirecting one dependency among the listed artifacts." });
  }
  return findings;
}

function summarize(findings) {
  const bySeverity = { high: 0, medium: 0, low: 0 }, byType = Object.fromEntries(FINDING_TYPES.map((t) => [t, 0])), byClassification = { confirmed_inconsistency: 0, missing_traceability: 0 };
  for (const f of findings) { bySeverity[f.severity] += 1; byType[f.type] += 1; byClassification[f.classification] += 1; }
  const overallSeverity = !findings.length ? "none" : [...SEV].reverse().find((s) => bySeverity[s]);
  return { totalFindings: findings.length, bySeverity, byType, byClassification, overallSeverity, consistent: byClassification.confirmed_inconsistency === 0 };
}

async function analyze(user, projectId) {
  const project = await loadReadable(projectId, user); // authorization + 404
  await sync.ensureFresh(project._id);
  const pid = String(project._id);
  const [nodes, edges] = await Promise.all([store.nodes.listByProject(pid), store.edges.listByProject(pid)]);
  const order = { high: 0, medium: 1, low: 2 };
  const findings = analyzeGraph(nodes, edges).sort((a, b) => order[a.severity] - order[b.severity] || (a.classification === b.classification ? 0 : a.classification === CONFIRMED ? -1 : 1) || a.id.localeCompare(b.id));
  return { projectId: pid, readOnly: true, summary: summarize(findings), findings, method: { type: "rule_based_graph_analysis", llmUsed: false, mlModelUsed: false, readOnly: true, note: "missing_traceability findings are gaps, not confirmed inconsistencies. Nothing was modified." } };
}

module.exports = { analyze, analyzeGraph, FINDING_TYPES };
