const { takeTrace } = require("../../rag/agent-integration");
const crypto = require("crypto");
const BaseAgent = require("../base.agent");
const ApiError = require("../../../utils/ApiError");
const config = require("../../../config/env");
const llm = require("../../llm/llm.service");
const { loadCurrent, LABELS } = require("./upstream.service");
const { collectIds } = require("../requirements/requirements.schema");
const artifacts = require("./artifact.service");

const hashOf = (x) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");

/**
 * One class for all Phase 3B agents. Each agent is a configuration:
 *   type, label, description          identity
 *   artifactType                      what it produces (models/Artifact.js)
 *   phasePattern                      workflow phases (across the seven methodologies) where it is useful
 *   required / requireAnyOf / optional  upstream artifact types; ONLY approved versions are ever used
 *   schema                            { normalize, summarize } from schemas.js
 *   buildMessages(ctx)                prompt
 *   large                             true: uses the larger output-token budget
 *
 * Agents never write to the database from execute(); the execution service calls persist() afterwards.
 */
class ArtifactAgent extends BaseAgent {
  constructor(cfg) {
    super({ type: cfg.type, label: cfg.label, description: cfg.description, promptVersion: cfg.promptVersion });
    this.cfg = cfg;
    this.artifactType = cfg.artifactType;
    this.schema = cfg.schema;
    this.phasePattern = cfg.phasePattern;
    this.required = cfg.required || [];
    this.requireAnyOf = cfg.requireAnyOf || [];
    this.optional = cfg.optional || [];
  }

  isApplicablePhase(phase, workflow, { anyMatch } = {}) {
    if (this.phasePattern.test(phase.name)) return true;
    // Custom (hybrid) phase names that no agent recognises: do not block the person from using agents.
    return typeof anyMatch === "function" ? !anyMatch(phase) : false;
  }
  phaseHint() {
    return `Run it in a phase matching: ${this.cfg.phaseHint}.`;
  }

  validateInput(raw = {}) {
    const v = raw && typeof raw === "object" ? raw.additionalInput : undefined;
    if (v !== undefined && v !== null && typeof v !== "string") throw ApiError.validation({ additionalInput: ["additionalInput must be text"] });
    if (typeof v === "string" && v.trim().length > 3000) throw ApiError.validation({ additionalInput: ["additionalInput must be at most 3000 characters"] });
    return { description: "", additionalInput: (v || "").trim() };
  }
  resolveInput(input) {
    return input;
  }

  /** Types this agent reads (required first). */
  inputTypes() {
    return [...new Set([...this.required, ...this.requireAnyOf.flat(), ...this.optional])];
  }

  /** Loads approved upstream artifacts. Throws 409 PREREQUISITES_MISSING naming exactly what must be approved first. */
  async resolveUpstream(project) {
    const found = new Map();
    for (const type of this.inputTypes()) {
      const cur = await loadCurrent(project._id, type, { approvedOnly: true });
      if (cur) found.set(type, cur);
    }
    const missing = this.missingFor(new Set(found.keys()));
    if (missing.length) throw this.missingError(missing);
    return this.inputTypes().filter((t) => found.has(t)).map((t) => found.get(t));
  }
  /** Which required inputs are absent from a set of APPROVED artifact types. */
  missingFor(have) {
    const missing = this.required.filter((t) => !have.has(t));
    for (const group of this.requireAnyOf) if (!group.some((t) => have.has(t))) missing.push(group.join(" or "));
    return missing;
  }
  /** Same check without throwing (used by the orchestrator plan). Returns the list of missing prerequisites. */
  async missingPrerequisites(project) {
    try {
      await this.resolveUpstream(project);
      return [];
    } catch (e) {
      if (e.code === "PREREQUISITES_MISSING") return e.details.missing;
      throw e;
    }
  }
  missingError(missing) {
    const names = missing.map((m) => m.split(" or ").map((t) => LABELS[t] || t).join(" or "));
    return new ApiError(409, "PREREQUISITES_MISSING", `${this.label} needs approved input first: ${names.join(", ")}. Generate it (if needed) and approve it before running this agent.`, { missing });
  }

  /** Hash of everything that determines the output; identical hash = nothing new to generate (saves an LLM call). */
  fingerprint(upstream, input) {
    return hashOf([this.promptVersion, config.llm.groqModel, upstream.map((u) => [u.type, u.version, u.contentHash]), input.additionalInput || ""]);
  }

  /** Context for the schema: ids that references may point at. */
  normalizeContext(upstream, mode, previous) {
    const by = Object.fromEntries(upstream.map((u) => [u.type, u]));
    const req = by.requirements?.content;
    const reqIds = req ? collectIds(req) : new Set();
    const universe = req ? [...(req.functionalRequirements || []), ...(req.nonFunctionalRequirements || [])].filter((r) => r.priority !== "wont").map((r) => r.id) : [];
    const prevScope = previous?.scope;
    return {
      mode,
      reqIds,
      reqUniverse: universe,
      filePaths: new Set((by.source_code?.content?.files || []).map((f) => f.path)),
      componentIds: new Set((by.architecture?.content?.components || []).map((c) => c.id)),
      hasArchitecture: mode === "edit" && prevScope ? !!prevScope.architecture : !!by.architecture,
      hasCode: mode === "edit" && prevScope ? !!prevScope.code : !!by.source_code,
      hasDevops: mode === "edit" && prevScope ? !!prevScope.devops : !!by.devops_config,
    };
  }

  async execute(ctx) {
    const n = this.normalizeContext(ctx.upstream, "ai");
    const { data, meta } = await llm.generateJson({
      messages: this.cfg.buildMessages(ctx),
      maxTokens: this.cfg.large ? config.llm.maxOutputTokensLarge : config.llm.maxOutputTokens,
      validate: (parsed) => this.schema.normalize(parsed, n),
    });
    return { content: data, meta };
  }

  async persist(ctx, result) {
    const doc = await artifacts.createVersion({
      projectId: ctx.project.id,
      type: this.artifactType,
      source: "ai",
      sourceAgent: this.type,
      content: result.content,
      executionId: ctx.execution.id,
      orchestrationId: ctx.execution.orchestrationId,
      phaseId: ctx.phase.id,
      phaseName: ctx.phase.name,
      cycle: ctx.workflow.cycle,
      methodology: ctx.project.methodology,
      title: `${LABELS[this.artifactType]} (${ctx.phase.name}, cycle ${ctx.workflow.cycle})`,
      upstream: ctx.upstream,
      inputFingerprint: ctx.fingerprint || "",
      provider: result.meta.provider,
      model: result.meta.model,
      createdBy: ctx.user.id,
      createdByName: this.label,
    });
    return {
      artifactType: this.artifactType,
      artifactId: String(doc._id),
      version: doc.version,
      status: doc.status, // always "draft": AI output is never auto-approved
      counts: this.schema.summarize(result.content),
      knowledge: takeTrace(ctx.input),
    };
  }
}

module.exports = ArtifactAgent;
