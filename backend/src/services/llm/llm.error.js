/** Provider-neutral LLM failure. `message` is always safe to show to the user (never contains keys). */
class LlmError extends Error {
  constructor(code, message, { status, retryable = false } = {}) {
    super(message);
    this.name = "LlmError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}
module.exports = { LlmError };
