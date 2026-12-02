/**
 * Pure graph logic (no I/O, no LLM): scope selection, adjacency, deterministic BFS impact analysis, cycle detection,
 * rule-based severity and traceability coverage. Inputs are plain node / edge documents from the store.
 */
const { IMPACT_FLOW, HARD_EDGE_TYPES } = require("./trace.constants");

const SCOPES = ["current", "approved", "all"];

/**
 * Selects which artifact versions are "in the graph" and projects edges onto them.
 *  current  = newest version of each artifact type (draft or approved)
 *  approved = newest APPROVED version of each artifact type (drafts excluded)
 *  all      = every stored version, edges exactly as stored (history)
 * For current/approved an edge keeps its recorded provenance; if its target belongs to an older version, it is projected onto the same
 * item (same entityKey) of the in-scope version and flagged `versionMismatch`. Targets that no longer exist are dropped and counted.
 */
function buildScope(nodes, edges, scope = "current") {
  if (!SCOPES.includes(scope)) throw new Error(`Unknown scope ${scope}`);
  const latest = new Map();
  const latestApproved = new Map();
  for (const n of nodes) {
    if (!latest.has(n.artifactType) || n.version > latest.get(n.artifactType)) latest.set(n.artifactType, n.version);
    if (n.status === "approved" && (!latestApproved.has(n.artifactType) || n.version > latestApproved.get(n.artifactType))) latestApproved.set(n.artifactType, n.version);
  }
  const pick = scope === "all" ? () => true : scope === "current" ? (n) => latest.get(n.artifactType) === n.version : (n) => latestApproved.get(n.artifactType) === n.version;
  const scoped = nodes.filter(pick);
  const byKey = new Map(scoped.map((n) => [n.nodeKey, n]));
  const byEntity = new Map(scoped.map((n) => [n.entityKey, n]));
  const out = new Map();
  let droppedMissingTarget = 0;
  for (const e of edges) {
    const source = byKey.get(e.sourceKey);
    if (!source) continue;
    let target = byKey.get(e.targetKey);
    if (!target && scope !== "all") target = byEntity.get(e.targetEntityKey);
    if (!target) { droppedMissingTarget += 1; continue; }
    if (source.nodeKey === target.nodeKey) continue;
    const key = `${source.nodeKey}|${e.type}|${target.nodeKey}`;
    const projected = {
      id: target.nodeKey === e.targetKey ? e.edgeKey : key,
      source: source.nodeKey, target: target.nodeKey, type: e.type, origin: e.origin, inferenceRule: e.inferenceRule || "",
      sourceVersion: e.sourceVersion, targetVersion: e.targetVersion, resolvedTargetVersion: target.version,
      versionMismatch: e.targetVersion !== target.version, provenance: e.provenance || {}, evidence: e.evidence || {},
    };
    const prev = out.get(key);
    if (!prev || (prev.origin === "inferred" && projected.origin === "explicit")) out.set(key, projected);
  }
  return { nodes: scoped, edges: [...out.values()], byKey, droppedMissingTarget, latest, latestApproved };
}

const nodeDTO = (n) => ({ id: n.nodeKey, entityKey: n.entityKey, itemId: n.itemId, nodeType: n.nodeType, artifactType: n.artifactType, version: n.version, status: n.status, phase: n.phase, phaseName: n.phaseName, title: n.title, attributes: n.attributes || {} });

/** Maps node key -> [{ edge, to }] following the direction in which a CHANGE flows (see IMPACT_FLOW). */
function impactAdjacency(edges) {
  const adj = new Map();
  const add = (from, to, edge) => { if (!adj.has(from)) adj.set(from, []); adj.get(from).push({ edge, to }); };
  for (const e of edges) (IMPACT_FLOW[e.type] === "source_to_target" ? add(e.source, e.target, e) : add(e.target, e.source, e));
  return adj;
}

/** Iterative Tarjan SCC restricted to `keys`; returns components that are real cycles (size > 1). */
function findCycles(keys, adj, limit = 10) {
  const set = new Set(keys);
  let counter = 0;
  const index = new Map(), low = new Map(), onStack = new Set(), stack = [], cycles = [];
  for (const root of keys) {
    if (index.has(root)) continue;
    const work = [{ v: root, i: 0 }];
    index.set(root, counter); low.set(root, counter); counter++; stack.push(root); onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1];
      const nbrs = (adj.get(frame.v) || []).map((x) => x.to).filter((t) => set.has(t));
      if (frame.i < nbrs.length) {
        const w = nbrs[frame.i++];
        if (!index.has(w)) { index.set(w, counter); low.set(w, counter); counter++; stack.push(w); onStack.add(w); work.push({ v: w, i: 0 }); }
        else if (onStack.has(w)) low.set(frame.v, Math.min(low.get(frame.v), index.get(w)));
      } else {
        work.pop();
        if (work.length) { const p = work[work.length - 1].v; low.set(p, Math.min(low.get(p), low.get(frame.v))); }
        if (low.get(frame.v) === index.get(frame.v)) {
          const comp = [];
          let w;
          do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== frame.v);
          if (comp.length > 1 && cycles.length < limit) cycles.push(comp);
        }
      }
    }
  }
  return cycles;
}

const SEVERITY_RULES = [
  { id: "R1", severity: "high", text: "Directly connected by an explicit IMPLEMENTS, DEPENDS_ON or DEPLOYS relationship (strong functional coupling)." },
  { id: "R2", severity: "medium", text: "Directly connected by another explicit relationship (VALIDATES, TESTS, DERIVED_FROM, DOCUMENTS, AFFECTS, MITIGATES)." },
  { id: "R3", severity: "medium", text: "Two steps away along a path made only of explicit relationships that includes a strong-coupling relationship." },
  { id: "R4", severity: "low", text: "Three or more steps away, or two steps away without an explicit strong-coupling path." },
  { id: "R5", severity: "downgrade", text: "Any inferred relationship on the shortest path lowers the result by one level (high to medium, medium to low), because inferred relationships are less certain." },
];
const LEVELS = ["low", "medium", "high"];

function rateNode(depth, steps) {
  const explicit = steps.every((s) => s.origin === "explicit");
  const hard = steps.some((s) => HARD_EDGE_TYPES.has(s.edgeType));
  let level, rule;
  if (depth === 1) {
    if (HARD_EDGE_TYPES.has(steps[0].edgeType)) { level = 2; rule = "R1"; } else { level = 1; rule = "R2"; }
  } else if (depth === 2 && explicit && hard) { level = 1; rule = "R3"; } else { level = 0; rule = "R4"; }
  const rules = [rule];
  if (!explicit && level > 0) { level -= 1; rules.push("R5"); } else if (!explicit && level === 0) rules.push("R5");
  return { severity: LEVELS[level], rules };
}

/**
 * Deterministic downstream traversal from `startKey` (BFS; each node reached once at its shortest distance, cycles cannot loop).
 * Returns direct (depth 1) and indirect (depth >= 2) impacts, one shortest dependency path each, and rule-based severity.
 */
function analyzeImpact(graph, startKey, { maxDepth = 10 } = {}) {
  const start = graph.byKey.get(startKey);
  if (!start) return null;
  const adj = impactAdjacency(graph.edges);
  const depth = new Map([[startKey, 0]]);
  const parent = new Map(); // key -> { from, edge }
  const sigma = new Map([[startKey, 1]]);
  let frontier = [startKey];
  let truncated = false;
  for (let d = 1; frontier.length; d++) {
    if (d > maxDepth) { truncated = frontier.some((k) => (adj.get(k) || []).some((x) => !depth.has(x.to))); break; }
    const next = [];
    for (const k of frontier) {
      for (const { edge, to } of adj.get(k) || []) {
        if (!depth.has(to)) {
          depth.set(to, d); parent.set(to, { from: k, edge }); sigma.set(to, sigma.get(k)); next.push(to);
        } else if (depth.get(to) === d) {
          sigma.set(to, Math.min(1e6, sigma.get(to) + sigma.get(k)));
          if (parent.get(to).edge.origin === "inferred" && edge.origin === "explicit") parent.set(to, { from: k, edge });
        }
      }
    }
    frontier = next;
  }

  const stepsTo = (key) => {
    const steps = [];
    for (let k = key; k !== startKey; k = parent.get(k).from) {
      const p = parent.get(k);
      steps.push({ from: p.from, to: k, edgeId: p.edge.id, edgeType: p.edge.type, origin: p.edge.origin, relation: `${graph.byKey.get(k).itemId} ${p.edge.type} ${graph.byKey.get(p.from).itemId}` });
    }
    return steps.reverse();
  };
  const affected = [...depth.keys()].filter((k) => k !== startKey).map((k) => {
    const steps = stepsTo(k);
    const n = graph.byKey.get(k);
    const { severity, rules } = rateNode(depth.get(k), steps);
    return { node: nodeDTO(n), depth: depth.get(k), impactType: depth.get(k) === 1 ? "direct" : "indirect", severity, rules, shortestPathCount: sigma.get(k), path: steps, versionMismatch: steps.some((s) => graph.edges.find((e) => e.id === s.edgeId)?.versionMismatch) };
  }).sort((a, b) => a.depth - b.depth || LEVELS.indexOf(b.severity) - LEVELS.indexOf(a.severity) || a.node.id.localeCompare(b.node.id));

  const cycles = findCycles([...depth.keys()], adj).map((c) => c.map((k) => graph.byKey.get(k).entityKey));
  const counts = { high: 0, medium: 0, low: 0 };
  affected.forEach((a) => (counts[a.severity] += 1));
  const overall = affected.length ? (counts.high ? "high" : counts.medium ? "medium" : "low") : "none";
  const phases = {};
  for (const a of affected) { phases[a.node.phase] = phases[a.node.phase] || { phase: a.node.phase, count: 0 }; phases[a.node.phase].count += 1; }
  return {
    start: nodeDTO(start), affected, truncated, maxDepth,
    summary: { direct: affected.filter((a) => a.depth === 1).length, indirect: affected.filter((a) => a.depth > 1).length, total: affected.length, severity: overall, bySeverity: counts },
    affectedPhases: Object.values(phases), circularDependencies: cycles,
  };
}

/** Rule-based recommendations grouped by affected artifact type. */
function recommendActions(affected) {
  const groups = new Map();
  for (const a of affected) {
    const t = a.node.artifactType;
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(a);
  }
  const out = [];
  for (const [artifactType, items] of groups) {
    const high = items.filter((a) => a.severity === "high").length;
    const n = items.length;
    let action, text;
    if (artifactType === "test_suite") { action = "retest"; text = `Update and re-run ${n} affected test case/file item(s). Generated tests have not been executed by AI-Forge.`; }
    else if (["source_code", "devops_config", "documentation"].includes(artifactType)) {
      action = high || items.some((a) => a.depth === 1) ? "regenerate" : "review";
      text = action === "regenerate" ? `Review ${n} affected item(s) and consider regenerating this artifact after the change is approved.` : `Review ${n} affected item(s) for needed updates.`;
    } else { action = "review"; text = `Review ${n} affected item(s) for consistency with the change.`; }
    out.push({ action, artifactType, count: n, highSeverity: high, text, nodeIds: items.map((a) => a.node.id).slice(0, 50) });
  }
  return out.sort((a, b) => b.highSeverity - a.highSeverity || b.count - a.count);
}

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

/** Coverage computed only from the stored (scoped) nodes and edges. Denominators are returned with the metrics. */
function computeCoverage(graph) {
  const { nodes, edges, byKey } = graph;
  const count = (arr, f) => arr.reduce((m, x) => ((m[f(x)] = (m[f(x)] || 0) + 1), m), {});
  const degree = new Map(nodes.map((n) => [n.nodeKey, 0]));
  const incoming = new Map();
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
    if (!incoming.has(e.target)) incoming.set(e.target, []);
    incoming.get(e.target).push(e);
  }
  const reqs = nodes.filter((n) => n.nodeType === "requirement");
  const DESIGN = new Set(["component", "data_entity", "api_endpoint", "task"]);
  const rows = reqs.map((r) => {
    const inc = incoming.get(r.nodeKey) || [];
    const from = (types, rel) => inc.filter((e) => e.type === rel && types.has(byKey.get(e.source)?.nodeType));
    const code = from(new Set(["source_file"]), "IMPLEMENTS");
    const design = from(DESIGN, "IMPLEMENTS");
    const tests = from(new Set(["test_case"]), "VALIDATES");
    return { nodeId: r.nodeKey, itemId: r.itemId, title: r.title, category: r.attributes?.category, hasImplementation: code.length > 0, hasDesignOrPlan: design.length > 0, hasTest: tests.length > 0, implementationCount: code.length, testCount: tests.length };
  });
  const withImpl = rows.filter((r) => r.hasImplementation).length;
  const withTest = rows.filter((r) => r.hasTest).length;
  const withDesign = rows.filter((r) => r.hasDesignOrPlan).length;
  const orphans = nodes.filter((n) => !degree.get(n.nodeKey));
  const total = reqs.length;
  return {
    totals: { nodes: nodes.length, edges: edges.length },
    requirements: {
      total, withImplementation: withImpl, withTest, withDesignOrPlan: withDesign,
      missingImplementation: total - withImpl, missingTest: total - withTest, missingBoth: rows.filter((r) => !r.hasImplementation && !r.hasTest).length,
      implementationPercent: pct(withImpl, total), testPercent: pct(withTest, total), designOrPlanPercent: pct(withDesign, total),
      items: rows.slice(0, 300),
    },
    nodesByType: count(nodes, (n) => n.nodeType), nodesByArtifact: count(nodes, (n) => n.artifactType), nodesByStatus: count(nodes, (n) => n.status),
    edgesByType: count(edges, (e) => e.type), edgesByOrigin: count(edges, (e) => e.origin),
    orphans: { count: orphans.length, percent: pct(orphans.length, nodes.length), byType: count(orphans, (n) => n.nodeType), items: orphans.slice(0, 100).map(nodeDTO) },
    droppedEdgesMissingTarget: graph.droppedMissingTarget || 0,
    definitions: {
      requirementUniverse: "Requirement nodes (functional and non-functional) in the selected scope.",
      implementation: "A requirement counts as implemented when at least one source_file node has an IMPLEMENTS relationship to it. Components, entities, endpoints and tasks are reported separately as withDesignOrPlan.",
      test: "A requirement counts as tested when at least one test_case node has a VALIDATES relationship to it. This means a test case was written for it; it does not mean tests were executed or passed.",
      percentages: "count divided by requirements.total (null when there are no requirements); orphan percent is divided by total nodes.",
      orphan: "A node with no relationship in the selected scope (neither incoming nor outgoing).",
    },
  };
}

module.exports = { SCOPES, buildScope, nodeDTO, impactAdjacency, findCycles, analyzeImpact, recommendActions, computeCoverage, SEVERITY_RULES };
