// In-memory replacement for src/services/agents/repositories.js, used ONLY by automated tests (no MongoDB needed).
// It mimics the two database rules the services rely on: unique (projectId, version) and
// "one running execution per project + agent + phase + cycle" (the partial unique index).
const { randomBytes } = require("crypto");

const oid = () => randomBytes(12).toString("hex");
const dup = () => Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
const clone = (o) => JSON.parse(JSON.stringify(o), (k, v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : v));

function createMemoryRepos() {
  const executions = [];
  const sets = [];
  const arts = [];
  const orchs = [];
  const same = (a, b) => String(a) === String(b);

  return {
    _data: { executions, sets, arts, orchs },
    executions: {
      async insert(doc) {
        if (doc.status === "running" && executions.some((e) => e.status === "running" && same(e.projectId, doc.projectId) && e.agentType === doc.agentType && e.phaseId === doc.phaseId && e.cycle === doc.cycle)) throw dup();
        const d = { ...doc, _id: oid() };
        executions.push(d);
        return clone(d);
      },
      async findRunning(f) {
        return executions.find((e) => e.status === "running" && same(e.projectId, f.projectId) && e.agentType === f.agentType && e.phaseId === f.phaseId && e.cycle === f.cycle) || null;
      },
      async failStale(cutoff) {
        for (const e of executions) if (e.status === "running" && e.startedAt < cutoff) Object.assign(e, { status: "failed", error: { code: "AGENT_INTERRUPTED", message: "interrupted" } });
      },
      async finish(id, patch) {
        const e = executions.find((x) => same(x._id, id) && x.status === "running");
        if (e) Object.assign(e, patch);
      },
      async findById(id) {
        return clone(executions.find((e) => same(e._id, id)) || null);
      },
      async listByProject(projectId, { agentType, limit }) {
        return executions.filter((e) => same(e.projectId, projectId) && (!agentType || e.agentType === agentType)).sort((a, b) => b.startedAt - a.startedAt).slice(0, limit).map(clone);
      },
      async recentForProjects(ids, limit) {
        return executions.filter((e) => ids.some((i) => same(i, e.projectId))).sort((a, b) => b.startedAt - a.startedAt).slice(0, limit).map(clone);
      },
    },
    requirements: {
      async latest(projectId) {
        return clone(sets.filter((s) => same(s.projectId, projectId)).sort((a, b) => b.version - a.version)[0] || null);
      },
      async latestApproved(projectId) {
        return clone(sets.filter((s) => same(s.projectId, projectId) && s.status === "approved").sort((a, b) => b.version - a.version)[0] || null);
      },
      async getVersion(projectId, version) {
        return clone(sets.find((s) => same(s.projectId, projectId) && s.version === version) || null);
      },
      async listSummaries(projectId) {
        return sets.filter((s) => same(s.projectId, projectId)).sort((a, b) => b.version - a.version).map(({ content, counters, ...rest }) => clone(rest));
      },
      async insert(doc) {
        if (sets.some((s) => same(s.projectId, doc.projectId) && s.version === doc.version)) throw dup();
        const d = { ...doc, _id: oid(), createdAt: new Date() };
        sets.push(d);
        return clone(d);
      },
      async supersedeDrafts(projectId, below) {
        for (const s of sets) if (same(s.projectId, projectId) && s.status === "draft" && s.version < below) s.status = "superseded";
      },
      async approve(projectId, version, patch) {
        const s = sets.find((x) => same(x.projectId, projectId) && x.version === version && x.status === "draft");
        if (!s) return null;
        Object.assign(s, patch, { status: "approved" });
        return clone(s);
      },
      async supersedeOtherApproved(projectId, keep) {
        for (const s of sets) if (same(s.projectId, projectId) && s.status === "approved" && s.version !== keep) s.status = "superseded";
      },
      async latestForProjects(ids) {
        return ids.map((id) => sets.filter((s) => same(s.projectId, id)).sort((a, b) => b.version - a.version)[0]).filter(Boolean).map(({ content, counters, ...rest }) => clone(rest));
      },
    },
    artifacts: {
      async latest(projectId, type) {
        return clone(arts.filter((a) => same(a.projectId, projectId) && a.type === type).sort((a, b) => b.version - a.version)[0] || null);
      },
      async latestApproved(projectId, type) {
        return clone(arts.filter((a) => same(a.projectId, projectId) && a.type === type && a.status === "approved").sort((a, b) => b.version - a.version)[0] || null);
      },
      async getVersion(projectId, type, version) {
        return clone(arts.find((a) => same(a.projectId, projectId) && a.type === type && a.version === version) || null);
      },
      async listSummaries(projectId, type) {
        return arts.filter((a) => same(a.projectId, projectId) && a.type === type).sort((a, b) => b.version - a.version).map(({ content, links, ...rest }) => clone(rest));
      },
      async insert(doc) {
        if (arts.some((a) => same(a.projectId, doc.projectId) && a.type === doc.type && a.version === doc.version)) throw dup();
        const d = { ...doc, _id: oid(), createdAt: new Date(), updatedAt: new Date() };
        arts.push(d);
        return clone(d);
      },
      async supersedeDrafts(projectId, type, below) {
        for (const a of arts) if (same(a.projectId, projectId) && a.type === type && a.status === "draft" && a.version < below) a.status = "superseded";
      },
      async approve(projectId, type, version, patch) {
        const a = arts.find((x) => same(x.projectId, projectId) && x.type === type && x.version === version && x.status === "draft");
        if (!a) return null;
        Object.assign(a, patch, { status: "approved" });
        return clone(a);
      },
      async supersedeOtherApproved(projectId, type, keep) {
        for (const a of arts) if (same(a.projectId, projectId) && a.type === type && a.status === "approved" && a.version !== keep) a.status = "superseded";
      },
      async latestPerType(projectId) {
        const types = [...new Set(arts.filter((a) => same(a.projectId, projectId)).map((a) => a.type))];
        return types.map((t) => arts.filter((a) => same(a.projectId, projectId) && a.type === t).sort((a, b) => b.version - a.version)[0]).map(({ content, links, ...rest }) => clone(rest));
      },
      async approvedPerType(projectId) {
        const types = [...new Set(arts.filter((a) => same(a.projectId, projectId) && a.status === "approved").map((a) => a.type))];
        return types.map((t) => arts.filter((a) => same(a.projectId, projectId) && a.type === t && a.status === "approved").sort((a, b) => b.version - a.version)[0]).map(({ content, links, ...rest }) => clone(rest));
      },
      async latestForProjects(ids) {
        const out = [];
        for (const id of ids) for (const t of [...new Set(arts.filter((a) => same(a.projectId, id)).map((a) => a.type))]) out.push(arts.filter((a) => same(a.projectId, id) && a.type === t).sort((a, b) => b.version - a.version)[0]);
        return out.map(({ content, links, ...rest }) => clone(rest));
      },
    },
    orchestrations: {
      async insert(doc) {
        if (doc.status === "running" && orchs.some((o) => o.status === "running" && same(o.projectId, doc.projectId))) throw dup();
        const d = { ...doc, _id: oid() };
        orchs.push(d);
        return clone(d);
      },
      async findById(id) {
        return clone(orchs.find((o) => same(o._id, id)) || null);
      },
      async findRunning(projectId) {
        return clone(orchs.find((o) => o.status === "running" && same(o.projectId, projectId)) || null);
      },
      async update(id, patch) {
        const o = orchs.find((x) => same(x._id, id));
        if (!o) return null;
        Object.assign(o, patch, { updatedAt: new Date() });
        return clone(o);
      },
      async claim(id, from) {
        const o = orchs.find((x) => same(x._id, id) && from.includes(x.status));
        if (!o) return null;
        if (orchs.some((x) => x !== o && x.status === "running" && same(x.projectId, o.projectId))) throw dup();
        o.status = "running";
        return clone(o);
      },
      async failStale(cutoff) {
        for (const o of orchs) if (o.status === "running" && o.updatedAt < cutoff) o.status = "failed";
      },
      async listByProject(projectId, limit) {
        return orchs.filter((o) => same(o.projectId, projectId)).sort((a, b) => b.startedAt - a.startedAt).slice(0, limit).map(clone);
      },
    },
  };
}

module.exports = { createMemoryRepos, oid };
