/**
 * Multi-agent orchestrator.
 *
 * What it does
 *  - plan():   for a project, which specialised agents fit each workflow phase of ITS methodology, and whether each one is
 *              ready (its approved inputs exist), blocked (names what must be approved), or already up to date.
 *  - start():  creates a persistent Orchestration for one active phase and drives the eligible agents in dependency order.
 *  - resume(): after a person approved something (or after a failure) continues; only failed/blocked steps run again.
 *
 * Rules enforced here and in the execution service it delegates to
 *  - Existing workflow dependencies and approval gates: phase must be active; the orchestrator never starts, completes or
 *    approves a phase.
 *  - Only APPROVED artifacts are passed to later agents. Generated artifacts are drafts, so a chain naturally pauses
 *    ("waiting") until a person approves; the orchestrator NEVER approves anything.
 *  - One running orchestration per project (partial unique index) and one running execution per agent/phase/cycle.
 *  - A failed step stops the run; completed steps and their artifacts are kept and are not repeated on resume.
 *  - An agent whose inputs are unchanged is skipped (no LLM call).
 */
const ApiError = require("../../../utils/ApiError");
const llm = require("../../llm/llm.service");
const registry = require("../registry");
const repos = require("../repositories");
const executions = require("../agent-execution.service");
const { loadReadable, loadManageable } = require("../../project.service");
const { parseObjectId } = require("../../../utils/validators");
const { LABELS } = require("./upstream.service");

const STALE_MS = 30 * 60 * 1000;
const isDuplicateKey = (e) => e && (e.code === 11000 || e.code === "E11000");
const iso = (d) => (d ? new Date(d).toISOString() : undefined);
const inflight = new Map();

const specialized = () => registry.list().filter((a) => typeof a.resolveUpstream === "function");
const labelOfType = (t) => t.split(" or ").map((x) => LABELS[x] || x).join(" or ");
const eligible = (agent, phase, workflow) => agent.isApplicablePhase(phase, workflow, { anyMatch: registry.anyAgentMatches });

// ---------------------------------------------------------------------------------------------------------- DTOs
function toDTO(o) {
  return {
    id: String(o._id),
    projectId: String(o.projectId),
    phaseId: o.phaseId,
    phaseName: o.phaseName || "",
    cycle: o.cycle,
    methodology: o.methodology || "",
    status: o.status,
    startedBy: o.startedByName || "",
    startedAt: iso(o.startedAt),
    updatedAt: iso(o.updatedAt),
    completedAt: iso(o.completedAt),
    steps: (o.steps || []).map((s) => ({
      agentType: s.agentType,
      label: registry.get(s.agentType)?.label || s.agentType,
      status: s.status,
      executionId: s.executionId ? String(s.executionId) : null,
      artifactId: s.artifactId ? String(s.artifactId) : null,
      artifactType: s.artifactType,
      artifactVersion: s.artifactVersion,
      blockedBy: (s.blockedBy || []).map(labelOfType),
      error: s.error && s.error.message ? { code: s.error.code || "AGENT_FAILED", message: s.error.message } : null,
      attempts: s.attempts || 0,
      startedAt: iso(s.startedAt),
      completedAt: iso(s.completedAt),
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------- plan
/** Readiness of every agent for every phase of the project's workflow, from stored data only (no LLM). */
async function plan(user, projectId) {
  const project = await loadReadable(projectId, user);
  const workflow = project.workflow;
  const [approvedArtifacts, latestArtifacts, reqApproved, runs] = await Promise.all([
    repos.artifacts.approvedPerType(project._id),
    repos.artifacts.latestPerType(project._id),
    repos.requirements.latestApproved(project._id),
    repos.orchestrations.listByProject(project._id, 1),
  ]);
  const approved = new Map(approvedArtifacts.map((d) => [d.type, d]));
  if (reqApproved) approved.set("requirements", reqApproved);
  const latest = new Map(latestArtifacts.map((d) => [d.type, d]));
  const have = new Set(approved.keys());

  const agentView = (agent) => {
    const missing = agent.missingFor(have);
    const l = latest.get(agent.artifactType);
    const upstream = agent.inputTypes().filter((t) => approved.has(t)).map((t) => ({ type: t, version: approved.get(t).version, contentHash: approved.get(t).contentHash }));
    return {
      agentType: agent.type,
      label: agent.label,
      artifactType: agent.artifactType,
      ready: missing.length === 0,
      missing: missing.map(labelOfType),
      inputs: agent.inputTypes().map((t) => ({ type: t, label: LABELS[t] || t, required: agent.required.includes(t) || agent.requireAnyOf.some((g) => g.includes(t)), approvedVersion: approved.get(t)?.version ?? null })),
      latestVersion: l ? l.version : null,
      latestStatus: l ? l.status : null,
      // true when the latest version was generated from the inputs that are approved right now (default instructions)
      upToDate: !!l && missing.length === 0 && l.inputFingerprint === agent.fingerprint(upstream, { additionalInput: "" }),
    };
  };

  return {
    initialized: !!workflow,
    cycle: workflow ? workflow.cycle : null,
    phases: workflow
      ? workflow.phases.map((phase) => ({
          phaseId: phase.id,
          name: phase.name,
          status: phase.status,
          gate: phase.gate,
          requirementsPhase: /requirement|backlog|objective|scope and priorit/i.test(phase.name),
          agents: specialized().filter((a) => eligible(a, phase, workflow)).map(agentView),
        }))
      : [],
    lastOrchestration: runs[0] ? toDTO(runs[0]) : null,
  };
}

// ---------------------------------------------------------------------------------------------------------- driver
async function save(id, patch) {
  return repos.orchestrations.update(id, patch);
}

async function loop(user, orchId) {
  const doc = await repos.orchestrations.findById(orchId);
  const steps = doc.steps.map((s) => ({ ...s }));
  let failed = false;

  for (let i = 0; i < steps.length && !failed; i++) {
    const step = steps[i];
    if (step.status === "completed" || step.status === "skipped") continue;
    const agent = registry.get(step.agentType);
    const project = await loadManageable(doc.projectId, user); // fresh read: approvals and workflow may have changed
    const workflow = project.workflow;
    const phase = workflow && workflow.phases.find((p) => p.id === doc.phaseId);
    if (!phase || phase.status !== "active" || workflow.cycle !== doc.cycle) {
      steps[i] = { ...step, status: "failed", error: { code: "PHASE_NOT_ACTIVE", message: `Phase "${doc.phaseName}" is no longer active in this cycle.` } };
      failed = true;
      break;
    }
    const missing = await agent.missingPrerequisites(project);
    if (missing.length) {
      steps[i] = { ...step, status: "blocked", blockedBy: missing, error: undefined };
      await save(doc._id, { steps });
      continue; // later agents that do not depend on it may still run
    }
    steps[i] = { ...step, status: "running", blockedBy: [], error: undefined, attempts: (step.attempts || 0) + 1, startedAt: new Date(), completedAt: undefined };
    await save(doc._id, { steps });
    try {
      const exec = await executions.start(user, doc.projectId, { agentType: agent.type, phaseId: doc.phaseId, input: {} }, { orchestrationId: doc._id });
      steps[i].executionId = exec.id;
      await save(doc._id, { steps });
      await executions.waitFor(exec.id);
      const finished = await repos.executions.findById(exec.id);
      if (finished && finished.status === "completed") {
        steps[i] = { ...steps[i], status: "completed", completedAt: new Date(), artifactType: finished.output?.artifactType, artifactId: finished.output?.artifactId, artifactVersion: finished.output?.version };
      } else {
        steps[i] = { ...steps[i], status: "failed", completedAt: new Date(), error: finished?.error || { code: "AGENT_FAILED", message: "The agent did not complete." } };
        failed = true;
      }
    } catch (error) {
      if (error.code === "UP_TO_DATE") {
        steps[i] = { ...steps[i], status: "skipped", completedAt: new Date(), artifactType: agent.artifactType, artifactVersion: error.details?.version };
      } else {
        steps[i] = { ...steps[i], status: "failed", completedAt: new Date(), error: { code: error.code || "AGENT_FAILED", message: error.message || "The agent failed." } };
        failed = true;
      }
    }
    await save(doc._id, { steps });
  }

  const status = failed || steps.some((s) => s.status === "failed") ? "failed" : steps.some((s) => s.status === "blocked" || s.status === "pending") ? "waiting" : "completed";
  await save(doc._id, { steps, status, ...(status === "completed" ? { completedAt: new Date() } : {}) });
}

function drive(user, orchId) {
  const key = String(orchId);
  const task = loop(user, orchId)
    .catch(async (error) => {
      console.error(`[orchestrator] ${key} stopped unexpectedly:`, error.message);
      try {
        const cur = await repos.orchestrations.findById(orchId);
        const steps = (cur?.steps || []).map((s) => (s.status === "running" ? { ...s, status: "failed", error: { code: "ORCHESTRATION_FAILED", message: "The orchestration stopped unexpectedly. Continue it to retry." } } : s));
        await save(orchId, { steps, status: "failed" });
      } catch (e) {
        console.error("[orchestrator] could not record failure:", e.message);
      }
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, task);
}

// ---------------------------------------------------------------------------------------------------------- API
async function start(user, projectId, body = {}) {
  const project = await loadManageable(projectId, user);
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
  const workflow = project.workflow;
  if (!workflow) throw ApiError.conflict("Initialize the project's workflow in the SDLC Workspace first.");
  if (typeof body.phaseId !== "string" || !body.phaseId.trim()) throw ApiError.validation({ phaseId: ["phaseId is required"] });
  const phase = workflow.phases.find((p) => p.id === body.phaseId.trim());
  if (!phase) throw ApiError.notFound("Phase not found in the current workflow.");
  if (phase.status !== "active") throw ApiError.conflict(`The "${phase.name}" phase is ${phase.status.replaceAll("_", " ")}; agents can only run while the phase is active.`);

  let agents = specialized().filter((a) => eligible(a, phase, workflow));
  if (body.agentTypes !== undefined) {
    if (!Array.isArray(body.agentTypes) || !body.agentTypes.length) throw ApiError.validation({ agentTypes: ["agentTypes must be a non-empty list"] });
    const bad = body.agentTypes.filter((t) => !agents.some((a) => a.type === t));
    if (bad.length) throw ApiError.validation({ agentTypes: [`Not applicable to "${phase.name}": ${bad.join(", ")}`] });
    agents = agents.filter((a) => body.agentTypes.includes(a.type));
  }
  if (!agents.length) throw ApiError.validation({ phaseId: [`No specialised agent applies to "${phase.name}" in this methodology.`] });
  llm.assertConfigured();

  await repos.orchestrations.failStale(new Date(Date.now() - STALE_MS));
  if (await repos.orchestrations.findRunning(project._id)) throw ApiError.conflict("An orchestration is already running for this project. Wait for it to finish.");
  let doc;
  try {
    doc = await repos.orchestrations.insert({
      projectId: project._id,
      startedBy: user._id,
      startedByName: user.name,
      methodology: project.methodology,
      phaseId: phase.id,
      phaseName: phase.name,
      cycle: workflow.cycle,
      status: "running",
      steps: agents.map((a) => ({ agentType: a.type, status: "pending", blockedBy: [], attempts: 0 })),
      startedAt: new Date(),
      updatedAt: new Date(),
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw ApiError.conflict("An orchestration is already running for this project. Wait for it to finish.");
    throw error;
  }
  drive(user, doc._id);
  return toDTO(doc);
}

function parseId(id) {
  try {
    return parseObjectId(id);
  } catch {
    throw ApiError.notFound("Orchestration not found.");
  }
}
async function loadOwn(project, id) {
  const doc = await repos.orchestrations.findById(parseId(id));
  if (!doc || String(doc.projectId) !== String(project._id)) throw ApiError.notFound("Orchestration not found.");
  return doc;
}

/** Continue after approvals or failures. Completed steps are kept; failed and blocked steps run again. */
async function resume(user, projectId, id) {
  const project = await loadManageable(projectId, user);
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");
  const doc = await loadOwn(project, id);
  if (doc.status === "completed") throw ApiError.conflict("This orchestration is already complete.");
  if (doc.status === "running") throw ApiError.conflict("This orchestration is still running.");
  llm.assertConfigured();
  if (await repos.orchestrations.findRunning(project._id)) throw ApiError.conflict("An orchestration is already running for this project. Wait for it to finish.");
  let claimed;
  try {
    claimed = await repos.orchestrations.claim(doc._id, ["waiting", "failed"]);
  } catch (error) {
    if (isDuplicateKey(error)) throw ApiError.conflict("An orchestration is already running for this project. Wait for it to finish.");
    throw error;
  }
  if (!claimed) throw ApiError.conflict("This orchestration changed. Refresh and retry.");
  const steps = claimed.steps.map((s) => (s.status === "failed" || s.status === "blocked" ? { ...s, status: "pending", error: undefined, blockedBy: [] } : s));
  const updated = await save(doc._id, { steps });
  drive(user, doc._id);
  return toDTO(updated);
}

async function get(user, projectId, id) {
  const project = await loadReadable(projectId, user);
  return toDTO(await loadOwn(project, id));
}
async function list(user, projectId) {
  const project = await loadReadable(projectId, user);
  return { items: (await repos.orchestrations.listByProject(project._id, 10)).map(toDTO) };
}

const idle = () => Promise.all([...inflight.values()]);

module.exports = { plan, start, resume, get, list, idle };
