/**
 * Data access for agent executions and requirement versions. Everything the agent services persist goes
 * through here so the storage can be swapped in tests (see tests/helpers/memory-repos.js) without touching service logic.
 * MongoDB (Mongoose) is the only real implementation.
 */
const config = require("../../config/env");
const AgentExecution = require("../../models/AgentExecution");
const RequirementSet = require("../../models/RequirementSet");
const Artifact = require("../../models/Artifact");
const Orchestration = require("../../models/Orchestration");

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
  artifacts: {
    latest: (projectId, type) => Artifact.findOne({ projectId, type }).sort({ version: -1 }).lean(),
    latestApproved: (projectId, type) => Artifact.findOne({ projectId, type, status: "approved" }).sort({ version: -1 }).lean(),
    getVersion: (projectId, type, version) => Artifact.findOne({ projectId, type, version }).lean(),
    listSummaries: (projectId, type) => Artifact.find({ projectId, type }).select("-content -links").sort({ version: -1 }).lean(),
    insert: (doc) => Artifact.create(doc).then((d) => d.toObject()),
    supersedeDrafts: (projectId, type, belowVersion) =>
      Artifact.updateMany({ projectId, type, status: "draft", version: { $lt: belowVersion } }, { $set: { status: "superseded" } }),
    approve: (projectId, type, version, patch) =>
      Artifact.findOneAndUpdate({ projectId, type, version, status: "draft" }, { $set: { ...patch, status: "approved" } }, { new: true }).lean(),
    supersedeOtherApproved: (projectId, type, keepVersion) =>
      Artifact.updateMany({ projectId, type, status: "approved", version: { $ne: keepVersion } }, { $set: { status: "superseded" } }),
    /** Newest version of every type for one project (without content). */
    latestPerType: (projectId) =>
      Artifact.aggregate([
        { $match: { projectId } },
        { $sort: { version: -1 } },
        { $group: { _id: "$type", doc: { $first: "$$ROOT" } } },
        { $replaceRoot: { newRoot: "$doc" } },
        { $project: { content: 0, links: 0 } },
      ]),
    /** Newest APPROVED version of every type for one project (without content). */
    approvedPerType: (projectId) =>
      Artifact.aggregate([
        { $match: { projectId, status: "approved" } },
        { $sort: { version: -1 } },
        { $group: { _id: "$type", doc: { $first: "$$ROOT" } } },
        { $replaceRoot: { newRoot: "$doc" } },
        { $project: { content: 0, links: 0 } },
      ]),
    /** Newest version of every (project, type) pair for the dashboard (without content). */
    latestForProjects: (projectIds) =>
      Artifact.aggregate([
        { $match: { projectId: { $in: projectIds } } },
        { $sort: { version: -1 } },
        { $group: { _id: { p: "$projectId", t: "$type" }, doc: { $first: "$$ROOT" } } },
        { $replaceRoot: { newRoot: "$doc" } },
        { $project: { content: 0, links: 0 } },
      ]),
  },
  orchestrations: {
    insert: (doc) => Orchestration.create(doc).then((d) => d.toObject()),
    findById: (id) => Orchestration.findById(id).lean(),
    findRunning: (projectId) => Orchestration.findOne({ projectId, status: "running" }).lean(),
    update: (id, patch) => Orchestration.findByIdAndUpdate(id, { $set: { ...patch, updatedAt: new Date() } }, { new: true }).lean(),
    /** Atomically moves a non-running orchestration to running (rejects if another driver already holds it). */
    claim: (id, fromStatuses) => Orchestration.findOneAndUpdate({ _id: id, status: { $in: fromStatuses } }, { $set: { status: "running", updatedAt: new Date() } }, { new: true }).lean(),
    failStale: (cutoff) =>
      Orchestration.updateMany({ status: "running", updatedAt: { $lt: cutoff } }, { $set: { status: "failed", updatedAt: new Date(), completedAt: new Date() } }),
    listByProject: (projectId, limit) => Orchestration.find({ projectId }).sort({ startedAt: -1, _id: -1 }).limit(limit).lean(),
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
  get artifacts() {
    return current.artifacts;
  },
  get orchestrations() {
    return current.orchestrations;
  },
  /** TEST ONLY: replace storage with an in-memory implementation. */
  __use(repos) {
    if (!config.isTest) throw new Error("repositories.__use is only available when NODE_ENV=test.");
    current = repos || mongoRepos;
  },
};
