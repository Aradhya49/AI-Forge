// In-memory replacement for src/services/traceability/trace.store.js, used ONLY by automated tests (no MongoDB needed).
// Mimics the unique indexes: (projectId,nodeKey), (projectId,edgeKey), (projectId,artifactType,version); every query is project scoped.
const same = (a, b) => String(a) === String(b);
const clone = (o) => JSON.parse(JSON.stringify(o));

function createMemoryTraceStore() {
  const nodes = [], edges = [], syncs = [];
  return {
    _data: { nodes, edges, syncs },
    nodes: {
      async upsertMany(projectId, list) {
        for (const n of list) {
          const i = nodes.findIndex((x) => same(x.projectId, projectId) && x.nodeKey === n.nodeKey);
          if (i >= 0) Object.assign(nodes[i], clone(n), { projectId }); else nodes.push({ ...clone(n), projectId });
        }
      },
      async listByProject(projectId) { return nodes.filter((n) => same(n.projectId, projectId)).map(clone); },
      async existingKeys(projectId, keys) { return new Set(nodes.filter((n) => same(n.projectId, projectId) && keys.includes(n.nodeKey)).map((n) => n.nodeKey)); },
      async setStatus(projectId, type, version, status) { nodes.filter((n) => same(n.projectId, projectId) && n.artifactType === type && n.version === version).forEach((n) => (n.status = status)); },
      async deleteByProject(projectId) { for (let i = nodes.length - 1; i >= 0; i--) if (same(nodes[i].projectId, projectId)) nodes.splice(i, 1); },
    },
    edges: {
      async upsertMany(projectId, list) { for (const e of list) if (!edges.some((x) => same(x.projectId, projectId) && x.edgeKey === e.edgeKey)) edges.push({ ...clone(e), projectId }); },
      async listByProject(projectId) { return edges.filter((e) => same(e.projectId, projectId)).map(clone); },
      async deleteByProject(projectId) { for (let i = edges.length - 1; i >= 0; i--) if (same(edges[i].projectId, projectId)) edges.splice(i, 1); },
    },
    syncs: {
      async listByProject(projectId) { return syncs.filter((s) => same(s.projectId, projectId)).map(clone); },
      async upsert(projectId, doc) {
        const i = syncs.findIndex((s) => same(s.projectId, projectId) && s.artifactType === doc.artifactType && s.version === doc.version);
        const d = { ...clone(doc), projectId, syncedAt: new Date() };
        if (i >= 0) syncs[i] = d; else syncs.push(d);
      },
      async deleteByProject(projectId) { for (let i = syncs.length - 1; i >= 0; i--) if (same(syncs[i].projectId, projectId)) syncs.splice(i, 1); },
    },
  };
}
module.exports = { createMemoryTraceStore };
