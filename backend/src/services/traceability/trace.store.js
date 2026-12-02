/** Data access for the traceability graph (MongoDB via Mongoose). Swappable in tests like agents/repositories.js. Every query is scoped by projectId. */
const config = require("../../config/env");
const TraceNode = require("../../models/TraceNode");
const TraceEdge = require("../../models/TraceEdge");
const TraceSync = require("../../models/TraceSync");

const mongoStore = {
  nodes: {
    async upsertMany(projectId, nodes) {
      if (!nodes.length) return;
      await TraceNode.bulkWrite(nodes.map((n) => ({ updateOne: { filter: { projectId, nodeKey: n.nodeKey }, update: { $set: { ...n, projectId } }, upsert: true } })), { ordered: false });
    },
    listByProject: (projectId) => TraceNode.find({ projectId }).lean(),
    async existingKeys(projectId, keys) {
      const rows = await TraceNode.find({ projectId, nodeKey: { $in: keys } }).select("nodeKey").lean();
      return new Set(rows.map((r) => r.nodeKey));
    },
    setStatus: (projectId, artifactType, version, status) => TraceNode.updateMany({ projectId, artifactType, version }, { $set: { status } }),
    deleteByProject: (projectId) => TraceNode.deleteMany({ projectId }),
  },
  edges: {
    async upsertMany(projectId, edges) {
      if (!edges.length) return;
      await TraceEdge.bulkWrite(edges.map((e) => ({ updateOne: { filter: { projectId, edgeKey: e.edgeKey }, update: { $setOnInsert: { ...e, projectId } }, upsert: true } })), { ordered: false });
    },
    listByProject: (projectId) => TraceEdge.find({ projectId }).lean(),
    deleteByProject: (projectId) => TraceEdge.deleteMany({ projectId }),
  },
  syncs: {
    listByProject: (projectId) => TraceSync.find({ projectId }).lean(),
    upsert: (projectId, doc) => TraceSync.updateOne({ projectId, artifactType: doc.artifactType, version: doc.version }, { $set: { ...doc, projectId, syncedAt: new Date() } }, { upsert: true }),
    deleteByProject: (projectId) => TraceSync.deleteMany({ projectId }),
  },
};

let current = mongoStore;
let overridden = false;
module.exports = {
  get nodes() { return current.nodes; },
  get edges() { return current.edges; },
  get syncs() { return current.syncs; },
  /** In NODE_ENV=test the automatic sync hooks do nothing unless a test installed an in-memory store (older suites have no MongoDB). */
  get hooksEnabled() { return !config.isTest || overridden; },
  /** TEST ONLY */
  __use(store) {
    if (!config.isTest) throw new Error("trace.store.__use is only available when NODE_ENV=test.");
    current = store || mongoStore;
    overridden = !!store;
  },
};
