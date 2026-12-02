const config = require("../../config/env");
const ApiError = require("../../utils/ApiError");
const { loadReadable, loadManageable } = require("../project.service");
const { parseObjectId } = require("../../utils/validators");
const registry = require("./registry");
const repos = require("./repositories");
const llm = require("../llm/llm.service");
const { LlmError } = require("../llm/llm.error");
const { buildContext } = require("./context.service");
const { toExecutionDTO } = require("./agent.serializers");

const isDuplicateKey = (e) => e && (e.code === 11000 || e.code === "E11000");
// A "running" record older than this can only be left over from a crashed process (LLM calls time out earlier).
const staleAfterMs = () => config.llm.timeoutMs * 2 + 120000;

/** Background runs by execution id (lets tests and shutdown code await completion). */
const inflight = new Map();

function listAgents() {
  return { agents: registry.list().map((a) => a.describe()), llm: llm.status() };
}

/**
 * Starts an agent run. Validates everything synchronously (auth, project ownership, workflow phase, input,
 * provider configuration, no concurrent duplicate), persists a "running" execution and returns it immediately
 * (HTTP 202). The LLM work then continues in the background and the record becomes "completed" or "failed".
 */
async function start(user, projectId, body = {}, opts = {}) {
  const project = await loadManageable(projectId, user); // 401/403/404 handled here
  if (project.status === "archived") throw ApiError.conflict("Archived projects are read-only.");

  const agent = typeof body.agentType === "string" ? registry.get(body.agentType) : undefined;
  if (!agent) throw ApiError.validation({ agentType: [`agentType must be one of: ${registry.list().map((a) => a.type).join(", ")}`] });
  if (typeof body.phaseId !== "string" || !body.phaseId.trim()) throw ApiError.validation({ phaseId: ["phaseId is required"] });

  const workflow = project.workflow;
  if (!workflow) throw ApiError.conflict("Initialize the project's workflow in the SDLC Workspace before running an agent.");
  const phase = workflow.phases.find((p) => p.id === body.phaseId.trim());
  if (!phase) throw ApiError.notFound("Phase not found in the current workflow.");
  if (!agent.isApplicablePhase(phase, workflow, { anyMatch: registry.anyAgentMatches })) {
    throw ApiError.validation({ phaseId: [`${agent.label} cannot run in "${phase.name}". ${agent.phaseHint()}`.trim()] });
  }
  if (phase.status !== "active") {
    throw ApiError.conflict(
      phase.status === "pending"
        ? `Start the "${phase.name}" phase in the SDLC Workspace before running the agent.`
        : `The "${phase.name}" phase is ${phase.status.replaceAll("_", " ")}; the agent can only run while the phase is active.`,
    );
  }

  const input = agent.resolveInput ? agent.resolveInput(agent.validateInput(body.input), project) : agent.validateInput(body.input);

  // Phase 3B agents: only APPROVED upstream artifacts may be used (409 PREREQUISITES_MISSING otherwise), and an
  // identical re-run is refused (409 UP_TO_DATE) so no LLM call is wasted unless the person forces it.
  let upstream;
  let fingerprint = "";
  if (agent.resolveUpstream) {
    upstream = await agent.resolveUpstream(project);
    fingerprint = agent.fingerprint(upstream, input);
    if (!(body.force === true || opts.force === true)) {
      const latest = await repos.artifacts.latest(project._id, agent.artifactType);
      if (latest && latest.inputFingerprint === fingerprint) {
        throw new ApiError(409, "UP_TO_DATE", `${agent.label} already produced v${latest.version} from exactly these inputs. No new AI call was made. Change the inputs or the instructions, or choose "Regenerate anyway".`, { version: latest.version });
      }
    }
  }
  llm.assertConfigured(); // LlmError(LLM_NOT_CONFIGURED) -> 503, no record created

  const now = new Date();
  await repos.executions.failStale(new Date(now.getTime() - staleAfterMs()));
  const key = { projectId: project._id, agentType: agent.type, phaseId: phase.id, cycle: workflow.cycle };
  if (await repos.executions.findRunning(key)) throw runningConflict(agent, phase);

  let execution;
  try {
    execution = await repos.executions.insert({
      ...key,
      startedBy: user._id,
      startedByName: user.name,
      phaseName: phase.name,
      methodology: project.methodology,
      workflowRevision: workflow.revision,
      status: "running",
      input,
      promptVersion: agent.promptVersion,
      orchestrationId: opts.orchestrationId || null,
      retryOfExecutionId: opts.retryOf || null,
      inputArtifacts: (upstream || []).map((u) => ({ type: u.type, id: u.id, version: u.version, status: u.status })),
      inputFingerprint: fingerprint,
      startedAt: now,
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw runningConflict(agent, phase); // lost a race against the unique partial index
    throw error;
  }

  const task = run(agent, { project, workflow, phase, input, execution, user, upstream, fingerprint }).finally(() => inflight.delete(String(execution._id)));
  inflight.set(String(execution._id), task);
  return toExecutionDTO(execution);
}

const runningConflict = (agent, phase) => ApiError.conflict(`${agent.label} is already running for "${phase.name}". Wait for it to finish.`);

async function run(agent, args) {
  const { execution } = args;
  const started = Date.now();
  let patch;
  try {
    const ctx = await buildContext(args);
    const result = await agent.execute(ctx);
    const output = await agent.persist(ctx, result);
    patch = { status: "completed", output, provider: result.meta?.provider, model: result.meta?.model, attempts: result.meta?.attempts, usage: result.meta?.usage };
  } catch (error) {
    const known = error instanceof LlmError || error instanceof ApiError;
    if (!known) console.error(`[agent] ${agent.type} execution ${execution._id} failed unexpectedly:`, error.message);
    patch = {
      status: "failed",
      error: { code: known ? error.code : "AGENT_FAILED", message: known ? error.message : "The agent failed unexpectedly. Check the server log and try again." },
    };
  }
  try {
    await repos.executions.finish(execution._id, { ...patch, completedAt: new Date(), durationMs: Date.now() - started });
  } catch (error) {
    console.error(`[agent] could not save the result of execution ${execution._id}:`, error.message);
  }
}

/**
 * Re-runs a FAILED execution with the same agent, phase and input. Successful outputs are untouched: a retry only
 * adds a new execution (and, on success, a new artifact version). Normal checks apply again (phase active, approvals, ...).
 */
async function retry(user, projectId, executionId) {
  const project = await loadManageable(projectId, user);
  const doc = await repos.executions.findById(parseExecutionId(executionId));
  if (!doc || String(doc.projectId) !== String(project._id)) throw ApiError.notFound("Execution not found.");
  if (doc.status !== "failed") throw ApiError.conflict("Only a failed execution can be retried.");
  return start(user, projectId, { agentType: doc.agentType, phaseId: doc.phaseId, input: doc.input || {} }, { retryOf: doc._id, orchestrationId: doc.orchestrationId || null });
}

/** Resolves when the background run of an execution has settled (used by the orchestrator and tests). */
const waitFor = (executionId) => inflight.get(String(executionId)) || Promise.resolve();

async function get(user, projectId, executionId) {
  const project = await loadReadable(projectId, user);
  const doc = await repos.executions.findById(parseExecutionId(executionId));
  if (!doc || String(doc.projectId) !== String(project._id)) throw ApiError.notFound("Execution not found.");
  return toExecutionDTO(doc);
}

async function list(user, projectId, { agentType, limit } = {}) {
  const project = await loadReadable(projectId, user);
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 100);
  const items = await repos.executions.listByProject(project._id, { agentType: typeof agentType === "string" && agentType ? agentType : undefined, limit: n });
  return { items: items.map(toExecutionDTO) };
}

function parseExecutionId(id) {
  try {
    return parseObjectId(id);
  } catch {
    throw ApiError.notFound("Execution not found.");
  }
}

/** TEST/diagnostic helper: resolves when all background runs have settled. */
const idle = () => Promise.all([...inflight.values()]);

module.exports = { listAgents, start, retry, waitFor, get, list, idle };
