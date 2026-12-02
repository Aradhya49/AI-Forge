const { LlmError } = require("./llm.error");

const truncate = (s, n = 300) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));

/**
 * Groq (OpenAI-compatible chat completions) provider. Uses Node's built-in fetch; no SDK dependency.
 * Provider contract: `complete({ messages, json, maxTokens, temperature, timeoutMs }) -> { content, model, usage, finishReason }`
 * and `describe() -> { provider, model, configured }`. A different provider can be added by implementing the same two functions.
 */
function createGroqProvider(cfg) {
  return {
    describe: () => ({ provider: "groq", model: cfg.groqModel, configured: Boolean(cfg.groqApiKey) }),

    async complete({ messages, json = true, maxTokens, temperature, timeoutMs }) {
      if (!cfg.groqApiKey) {
        throw new LlmError("LLM_NOT_CONFIGURED", "The AI provider is not configured. Set GROQ_API_KEY in backend/.env and restart the server.");
      }
      const controller = new AbortController();
      let timedOut = false;
      const limit = timeoutMs || cfg.timeoutMs;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, limit);

      let response;
      try {
        response = await fetch(`${cfg.groqBaseUrl}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cfg.groqApiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: cfg.groqModel,
            messages,
            temperature: temperature ?? cfg.temperature,
            max_tokens: maxTokens || cfg.maxOutputTokens,
            ...(json ? { response_format: { type: "json_object" } } : {}),
            ...(/gpt-oss/i.test(cfg.groqModel) && ["low", "medium", "high"].includes(cfg.groqReasoningEffort) ? { reasoning_effort: cfg.groqReasoningEffort } : {}),
          }),
          signal: controller.signal,
        });
      } catch (error) {
        if (timedOut) {
          throw new LlmError("LLM_TIMEOUT", `The AI provider did not respond within ${Math.round(limit / 1000)} seconds. Try again.`, { retryable: true });
        }
        throw new LlmError("LLM_NETWORK", "Could not reach the AI provider. Check the server's internet access and GROQ_BASE_URL.", { retryable: true });
      } finally {
        clearTimeout(timer);
      }

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const providerCode = payload?.error?.code;
        const providerMessage = truncate(payload?.error?.message || `HTTP ${response.status}`);
        if (response.status === 401 || response.status === 403) {
          throw new LlmError("LLM_AUTH", "The AI provider rejected the API key. Check GROQ_API_KEY.", { status: response.status });
        }
        if (response.status === 429) {
          const wait = response.headers.get("retry-after");
          throw new LlmError("LLM_RATE_LIMITED", `The AI provider rate limit was reached${wait ? `; retry in about ${wait}s` : ""}. Try again shortly.`, { status: 429, retryable: true });
        }
        if (providerCode === "json_validate_failed") {
          throw new LlmError("LLM_INVALID_JSON", "The model did not produce valid JSON.", { status: response.status, retryable: true });
        }
        throw new LlmError(
          "LLM_PROVIDER_ERROR",
          `The AI provider returned an error (${response.status}): ${providerMessage}`,
          { status: response.status, retryable: response.status >= 500 },
        );
      }

      const choice = payload?.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new LlmError("LLM_EMPTY_RESPONSE", "The AI provider returned an empty response.", { retryable: true });
      }
      if (choice.finish_reason === "length") {
        throw new LlmError("LLM_TRUNCATED", "The AI response was cut off by the output token limit. Shorten the input or raise LLM_MAX_OUTPUT_TOKENS.");
      }
      return { content, model: payload.model || cfg.groqModel, usage: payload.usage || null, finishReason: choice.finish_reason || null };
    },
  };
}

module.exports = { createGroqProvider };
