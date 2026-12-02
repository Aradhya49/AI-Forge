/**
 * Contract every specialised agent implements. The execution service (agent-execution.service.js) owns
 * authorization, workflow checks, concurrency, persistence of the execution record and failure handling;
 * an agent only knows how to turn a context into a validated result and where to store its artifacts.
 *
 *   type / label / description / promptVersion   identity
 *   isApplicablePhase(phase, workflow)            which workflow phases the agent may run in
 *   validateInput(rawInput)                       -> sanitized input (throws ApiError.validation)
 *   execute(ctx)                                  -> result (LLM call + validation; NO database writes)
 *   persist(ctx, result)                          -> execution `output` summary (writes the agent's artifacts)
 *
 * `ctx` (built in context.service.js) already carries `knowledge` (RAG hook) and `upstream` (multi-agent hook).
 */
class BaseAgent {
  constructor({ type, label, description, promptVersion }) {
    this.type = type;
    this.label = label;
    this.description = description;
    this.promptVersion = promptVersion;
  }
  // eslint-disable-next-line no-unused-vars
  isApplicablePhase(phase, workflow) {
    return true;
  }
  /** Human-readable hint shown when the agent cannot run in a phase. */
  phaseHint() {
    return "";
  }
  validateInput(input) {
    return input || {};
  }
  async execute() {
    throw new Error(`${this.type}: execute() not implemented`);
  }
  async persist() {
    return {};
  }
  describe() {
    return { type: this.type, label: this.label, description: this.description, promptVersion: this.promptVersion };
  }
}

module.exports = BaseAgent;
