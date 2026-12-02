const BaseAgent = require("../base.agent");
const ApiError = require("../../../utils/ApiError");
const llm = require("../../llm/llm.service");
const repos = require("../repositories");
const { normalizeContent, summarize } = require("./requirements.schema");
const { buildMessages, PROMPT_VERSION } = require("./requirements.prompts");
const requirements = require("./requirements.service");
const { takeTrace } = require("../../rag/agent-integration"); // Phase 4

const AGENT_TYPE = "requirements_analysis";
// Phases where requirements are produced, across the seven templates:
// Product backlog, Requirements, Objectives, Initial requirements, Scope and priorities (and custom hybrid names).
const PHASE_RE = /requirement|backlog|objective|scope and priorit/i;

class RequirementsAnalysisAgent extends BaseAgent {
  constructor() {
    super({
      type: AGENT_TYPE,
      label: "Requirements Analysis Agent",
      description: "Turns a project description into structured objectives, requirements, user stories, acceptance criteria, risks and clarification questions.",
      promptVersion: PROMPT_VERSION,
    });
  }

  isApplicablePhase(phase) {
    return PHASE_RE.test(phase.name);
  }
  phaseHint() {
    return "Run this agent in a requirements-related phase (e.g. Requirements, Product backlog, Objectives, Initial requirements, Scope and priorities).";
  }

  validateInput(raw = {}) {
    const errors = {};
    const clean = (v, field, max, required) => {
      if (v === undefined || v === null || v === "") {
        if (required) errors[field] = [`${field} is required`];
        return "";
      }
      if (typeof v !== "string") errors[field] = [`${field} must be text`];
      else if (v.trim().length > max) errors[field] = [`${field} must be at most ${max} characters`];
      else return v.trim();
      return "";
    };
    const description = clean(raw.description, "description", 5000, false);
    const additionalInput = clean(raw.additionalInput, "additionalInput", 5000, false);
    if (Object.keys(errors).length) throw ApiError.validation(errors);
    return { description, additionalInput };
  }

  /** Called by the execution service before the run: fills the description from the project when not overridden. */
  resolveInput(input, project) {
    const description = input.description || (project.description || "").trim();
    if (description.length < 10) {
      throw ApiError.validation({ description: ["Provide a project description of at least 10 characters (here or in the project settings)."] });
    }
    return { description, additionalInput: input.additionalInput || "" };
  }

  async execute(ctx) {
    const latest = await repos.requirements.latest(ctx.project.id);
    const baseCounters = latest ? latest.counters || {} : {};
    let counters = baseCounters;
    const { data, meta } = await llm.generateJson({
      messages: buildMessages(ctx),
      validate: (parsed) => {
        const checked = normalizeContent(parsed, { mode: "ai", counters: baseCounters });
        if (checked.ok) counters = checked.counters; // ids continue after the latest stored version
        return checked;
      },
    });
    return { content: data, counters, meta };
  }

  async persist(ctx, result) {
    const version = await requirements.createVersion({
      projectId: ctx.project.id,
      source: "ai",
      content: result.content,
      counters: result.counters,
      executionId: ctx.execution.id,
      phaseId: ctx.phase.id,
      cycle: ctx.workflow.cycle,
      methodology: ctx.project.methodology,
      createdBy: ctx.user.id,
      createdByName: this.label,
      provider: result.meta.provider,
      model: result.meta.model,
    });
    return {
      requirementSetVersion: version.version,
      requirementSetId: String(version._id),
      status: version.status, // always "draft": AI output is never auto-approved
      counts: summarize(result.content),
      // Phase 4: which project knowledge was retrieved and used for this run (null when the knowledge base was not consulted).
      knowledge: takeTrace(ctx.input),
    };
  }
}

module.exports = new RequirementsAnalysisAgent();
