/**
 * Keeps the traceability graph in step with the stored artifacts. Every operation is idempotent (safe to repeat).
 *  - syncArtifactType(): called after an artifact is generated / edited / approved, and by backfill.
 *  - backfill(): projects ALL stored versions of a project (so old projects need no regeneration).
 *  - rebuild(): deletes ONLY the derived graph of one project, then backfills.
 * Edges come from (1) fields of the stored content ("explicit"), (2) exact-id / exact-path mentions in documentation and
 * deployment files, and (3) links whose upstream version was not recorded, resolved to the current version ("inferred", labelled).
 */
const repos = require("../agents/repositories");
const store = require("./trace.store");
const X = require("./trace.extractor");
const { ARTIFACT_PHASE, ARTIFACT_ORDER, EDGE_TYPES } = require("./trace.constants");

const REQ = "requirements";
const sid = (v) => String(v);

const loadVersion = (projectId, type, version) => (type === REQ ? repos.requirements.getVersion(projectId, version) : repos.artifacts.getVersion(projectId, type, version));
const listVersions = (projectId, type) => (type === REQ ? repos.requirements.listSummaries(projectId) : repos.artifacts.listSummaries(projectId, type));
const bump = (obj, key) => { obj[key] = (obj[key] || 0) + 1; };

function toNodeDoc(projectId, type, doc, n) {
  return {
    projectId: sid(projectId),
    nodeKey: X.nodeKeyOf(type, n.itemId, doc.version),
    entityKey: X.entityKeyOf(type, n.itemId),
    itemId: n.itemId,
    nodeType: n.nodeType,
    artifactType: type,
    artifactId: sid(doc._id),
    version: doc.version,
    status: doc.status,
    phase: ARTIFACT_PHASE[type] || "",
    phaseName: doc.phaseName || "",
    title: n.title,
    attributes: n.attributes,
  };
}

/** Validates edges before they are stored: known type, both endpoints exist in THIS project, no self loop, no duplicate. */
async function validateEdges(projectId, edges, skipped = {}) {
  const keys = [...new Set(edges.flatMap((e) => [e.sourceKey, e.targetKey]))];
  const existing = keys.length ? await store.nodes.existingKeys(projectId, keys) : new Set();
  const seen = new Set();
  const ok = [];
  for (const e of edges) {
    if (!EDGE_TYPES.includes(e.type)) { bump(skipped, "invalid_edge_type"); continue; }
    if (e.sourceKey === e.targetKey) { bump(skipped, "self_loop"); continue; }
    if (!existing.has(e.sourceKey) || !existing.has(e.targetKey)) { bump(skipped, "invalid_endpoint"); continue; }
    if (seen.has(e.edgeKey)) { bump(skipped, "duplicate"); continue; }
    seen.add(e.edgeKey);
    ok.push(e);
  }
  return ok;
}

/** Projects one artifact version into nodes and edges. `visiting` guards recursion through recorded upstream versions. */
async function syncVersion(projectId, type, version, { visiting = new Set(), summary } = {}) {
  const pid = sid(projectId);
  const marker = `${type}@${version}`;
  if (visiting.has(marker)) return null;
  visiting.add(marker);
  const doc = await loadVersion(projectId, type, version);
  if (!doc) return null;

  const selfNodes = X.extractNodes(type, doc.content);
  const selfItems = new Map(selfNodes.map((n) => [n.itemId, n.nodeType]));
  const skipped = {};

  // upstream versions this artifact recorded when it was generated
  const refIndex = []; // [{ artifactType, version, items: Map }]
  for (const r of doc.references || []) {
    const rType = r.kind === "requirements" ? REQ : r.artifactType;
    if (!rType || rType === type) continue;
    const rDoc = await loadVersion(projectId, rType, r.version);
    if (!rDoc) { bump(skipped, "missing_referenced_version"); continue; }
    await syncVersion(projectId, rType, r.version, { visiting });
    refIndex.push({ artifactType: rType, version: r.version, items: new Map(X.extractNodes(rType, rDoc.content).map((n) => [n.itemId, n.nodeType])) });
  }

  // lazily loaded "current version" index of types the artifact did not reference (fallback for inferred links only)
  const fallbackCache = new Map();
  const fallbackFor = async (t) => {
    if (fallbackCache.has(t)) return fallbackCache.get(t);
    const approved = t === REQ ? await repos.requirements.latestApproved(projectId) : await repos.artifacts.latestApproved(projectId, t);
    const d = approved || (t === REQ ? await repos.requirements.latest(projectId) : await repos.artifacts.latest(projectId, t));
    const entry = d ? { artifactType: t, version: d.version, items: new Map(X.extractNodes(t, d.content).map((n) => [n.itemId, n.nodeType])), basis: approved ? "approved" : "latest" } : null;
    fallbackCache.set(t, entry);
    return entry;
  };

  const provenance = { artifactType: type, version: doc.version, artifactId: sid(doc._id), source: doc.source || "", sourceAgent: doc.sourceAgent || "", executionId: doc.executionId ? sid(doc.executionId) : "", createdByName: doc.createdByName || "", createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : "" };
  const storedLinks = new Set((doc.links || []).map((l) => `${l.fromId}>${l.toId}`));
  const edges = [];
  const addEdge = (c, target, origin, rule, evidence) => {
    const sourceKey = X.nodeKeyOf(type, c.fromItemId, doc.version);
    const targetKey = X.nodeKeyOf(target.artifactType, target.itemId, target.version);
    edges.push({
      projectId: pid, edgeKey: X.edgeKeyOf(sourceKey, c.type, targetKey), sourceKey, targetKey,
      sourceEntityKey: X.entityKeyOf(type, c.fromItemId), targetEntityKey: X.entityKeyOf(target.artifactType, target.itemId),
      type: c.type, origin, inferenceRule: rule || "",
      sourceArtifactType: type, sourceVersion: doc.version, targetArtifactType: target.artifactType, targetVersion: target.version,
      provenance, evidence: { artifactType: type, artifactVersion: doc.version, section: c.section, field: c.field, value: c.toRef, storedLink: storedLinks.has(`${c.fromItemId}>${c.toRef}`) || storedLinks.has(`${c.toRef}>${c.fromItemId}`), ...evidence },
    });
  };

  for (const c of X.extractExplicitCandidates(type, doc.content)) {
    if (!selfItems.has(c.fromItemId)) { bump(skipped, "unknown_source"); continue; }
    if (selfItems.has(c.toRef)) { addEdge(c, { artifactType: type, itemId: c.toRef, version: doc.version }, "explicit"); continue; }
    const hits = refIndex.filter((r) => r.items.has(c.toRef));
    if (hits.length === 1) { addEdge(c, { artifactType: hits[0].artifactType, itemId: c.toRef, version: hits[0].version }, "explicit"); continue; }
    if (hits.length > 1) { bump(skipped, "ambiguous_target"); continue; }
    // not in the recorded upstream versions: try the current version of the other types, labelled as inferred
    const recorded = new Set(refIndex.map((r) => r.artifactType));
    const found = [];
    for (const t of ARTIFACT_ORDER) {
      if (t === type || recorded.has(t)) continue;
      const f = await fallbackFor(t);
      if (f && f.items.has(c.toRef)) found.push(f);
    }
    if (found.length === 1) {
      await syncVersion(projectId, found[0].artifactType, found[0].version, { visiting });
      addEdge(c, { artifactType: found[0].artifactType, itemId: c.toRef, version: found[0].version }, "inferred", "target_version_not_recorded", { note: `The artifact did not record which ${found[0].artifactType} version it used; resolved to the ${found[0].basis} version v${found[0].version} that contains "${c.toRef}".` });
    } else bump(skipped, found.length > 1 ? "ambiguous_target" : "unresolved_target");
  }

  const index = refIndex.flatMap((r) => [...r.items].map(([itemId, nodeType]) => ({ itemId, nodeType, artifactType: r.artifactType, version: r.version })));
  for (const c of X.extractMentionCandidates(type, doc.content, index)) {
    if (!selfItems.has(c.fromItemId)) continue;
    addEdge(c, { artifactType: c.mention.artifactType, itemId: c.toRef, version: c.mention.version }, "inferred", "exact_text_mention", { excerpt: c.excerpt, note: "The file text literally contains this identifier or path. This is a textual match, not a verified relationship." });
  }

  await store.nodes.upsertMany(pid, selfNodes.map((n) => toNodeDoc(pid, type, doc, n)));
  const valid = await validateEdges(pid, edges, skipped);
  await store.edges.upsertMany(pid, valid);
  await store.syncs.upsert(pid, { artifactType: type, version: doc.version, contentHash: doc.contentHash || "", status: doc.status, nodeCount: selfNodes.length, edgeCount: valid.length, skipped });
  if (summary) { summary.nodes += selfNodes.length; summary.edges += valid.length; for (const [k, v] of Object.entries(skipped)) summary.skipped[k] = (summary.skipped[k] || 0) + v; }
  return { nodes: selfNodes.length, edges: valid.length, skipped };
}

/** Makes sure every stored version of one artifact type is in the graph and every node carries the version's CURRENT status. */
async function syncArtifactType(projectId, type, ctx = {}) {
  const pid = sid(projectId);
  const [versions, syncs] = await Promise.all([listVersions(projectId, type), store.syncs.listByProject(pid)]);
  const known = new Map(syncs.filter((s) => s.artifactType === type).map((s) => [s.version, s]));
  const summary = ctx.summary;
  for (const v of [...versions].sort((a, b) => a.version - b.version)) {
    const s = known.get(v.version);
    if (!s || (v.contentHash && s.contentHash !== v.contentHash)) {
      await syncVersion(projectId, type, v.version, { summary });
      if (summary) summary.versionsSynced += 1;
    } else if (s.status !== v.status) {
      await store.nodes.setStatus(pid, type, v.version, v.status);
      await store.syncs.upsert(pid, { artifactType: type, version: v.version, contentHash: s.contentHash, status: v.status, nodeCount: s.nodeCount, edgeCount: s.edgeCount, skipped: s.skipped });
      if (summary) summary.statusesRefreshed += 1;
    }
  }
}

const newSummary = () => ({ versionsSynced: 0, statusesRefreshed: 0, nodes: 0, edges: 0, skipped: {} });

async function backfill(projectId) {
  const summary = newSummary();
  for (const type of ARTIFACT_ORDER) await syncArtifactType(projectId, type, { summary });
  return summary;
}

async function rebuild(projectId) {
  const pid = sid(projectId);
  await Promise.all([store.nodes.deleteByProject(pid), store.edges.deleteByProject(pid), store.syncs.deleteByProject(pid)]);
  return backfill(projectId);
}

/** Cheap freshness check used before reads: syncs only what is missing. Never throws (the graph is derived data). */
async function ensureFresh(projectId) {
  if (!store.hooksEnabled) return;
  try {
    await backfill(projectId);
  } catch (error) {
    console.error("[traceability] sync failed:", error.message);
  }
}

/** Hook for artifact create / approve. Never breaks the artifact workflow: the graph can always be rebuilt. */
async function syncAfterChange(projectId, type) {
  if (!store.hooksEnabled) return;
  try {
    await syncArtifactType(projectId, type);
  } catch (error) {
    console.error(`[traceability] sync after change failed (${type}):`, error.message);
  }
}

module.exports = { syncVersion, syncArtifactType, backfill, rebuild, ensureFresh, syncAfterChange, validateEdges };
