/**
 * Data access for agent executions and requirement versions. Everything the agent services persist goes
 * through here so the storage can be swapped in tests (see tests/helpers/memory-repos.js) without touching service logic.
 * MongoDB (Mongoose) is the only real implementation.
 */
const config = require("../../config/env");
const AgentExecution = require("../../models/AgentExecution");
const RequirementSet = require("../../models/RequirementSet");

const mongoRepos = {
  executions: {
    insert: (doc) => AgentExecution.create(doc).then((d) => d.toObject()),
    findRunning: (filter) => AgentExecution.findOne({ ...filter, status: "running" }).lean(),
    failStale: (cutoff) =>
      AgentExecution.updateMany(
        { status: "running", startedAt: { $lt: cutoff } },
        { $set: { status: "failed", completedAt: new Date(), error: { code: "AGENT_INTERRUPTED", message: "The run was interrupted (server restart or timeout) before it finished." } } },
      ),
    finish: (id, patch) => AgentExecution.updateOne({ _id: id, status: "running" }, { $set: patch }),
    findById: (id) => AgentExecution.findById(id).lean(),
    listByProject: (projectId, { agentType, limit }) =>
      AgentExecution.find({ projectId, ...(agentType ? { agentType } : {}) }).sort({ startedAt: -1, _id: -1 }).limit(limit).lean(),
    recentForProjects: (projectIds, limit) =>
      AgentExecution.find({ projectId: { $in: projectIds } }).sort({ startedAt: -1, _id: -1 }).limit(limit).lean(),
  },
  requirements: {
    latest: (projectId) => RequirementSet.findOne({ projectId }).sort({ version: -1 }).lean(),
    latestApproved: (projectId) => RequirementSet.findOne({ projectId, status: "approved" }).sort({ version: -1 }).lean(),
    getVersion: (projectId, version) => RequirementSet.findOne({ projectId, version }).lean(),
    listSummaries: (projectId) => RequirementSet.find({ projectId }).select("-content -counters").sort({ version: -1 }).lean(),
    insert: (doc) => RequirementSet.create(doc).then((d) => d.toObject()),
    supersedeDrafts: (projectId, belowVersion) =>
      RequirementSet.updateMany({ projectId, status: "draft", version: { $lt: belowVersion } }, { $set: { status: "superseded" } }),
    approve: (projectId, version, patch) =>
      RequirementSet.findOneAndUpdate({ projectId, version, status: "draft" }, { $set: { ...patch, status: "approved" } }, { new: true }).lean(),
    supersedeOtherApproved: (projectId, keepVersion) =>
      RequirementSet.updateMany({ projectId, status: "approved", version: { $ne: keepVersion } }, { $set: { status: "superseded" } }),
    latestForProjects: (projectIds) =>
      RequirementSet.aggregate([
        { $match: { projectId: { $in: projectIds } } },
        { $sort: { version: -1 } },
        { $group: { _id: "$projectId", doc: { $first: "$$ROOT" } } },
        { $replaceRoot: { newRoot: "$doc" } },
        { $project: { content: 0, counters: 0 } },
      ]),
  },
};

let current = mongoRepos;

module.exports = {
  get executions() {
    return current.executions;
  },
  get requirements() {
    return current.requirements;
  },
  /** TEST ONLY: replace storage with an in-memory implementation. */
  __use(repos) {
    if (!config.isTest) throw new Error("repositories.__use is only available when NODE_ENV=test.");
    current = repos || mongoRepos;
  },
};
