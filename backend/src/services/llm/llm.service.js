const config = require("../../config/env");
const { LlmError } = require("./llm.error");
const { createGroqProvider } = require("./groq.provider");

let provider = null;
let override = null;

function getProvider() {
  if (override) return override;
  if (!provider) {
    if (config.llm.provider !== "groq") {
      throw new LlmError("LLM_NOT_CONFIGURED", `Unsupported LLM_PROVIDER "${config.llm.provider}". Only "groq" is implemented.`);
    }
    provider = createGroqProvider(config.llm);
  }
  return provider;
}

/** Public, non-secret status used by GET /agents. Never includes the key. */
function status() {
  try {
    const d = getProvider().describe();
    return { provider: d.provider, model: d.model, configured: d.configured };
  } catch (error) {
    return { provider: config.llm.provider, model: null, configured: false, problem: error.message };
  }
}

function assertConfigured() {
  const s = status();
  if (!s.configured) {
    throw new LlmError("LLM_NOT_CONFIGURED", s.problem || "The AI provider is not configured. Set GROQ_API_KEY in backend/.env and restart the server.");
  }
}

/** Strips markdown fences / surrounding prose and parses a JSON object. Throws LlmError(LLM_INVALID_JSON). */
function parseJsonObject(text) {
  const attempts = [text.trim()];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) attempts.push(fenced[1].trim());
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first !== -1 && last > first) attempts.push(text.slice(first, last + 1));
  for (const candidate of attempts) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) return value;
    } catch {
      /* try next candidate */
    }
  }
  throw new LlmError("LLM_INVALID_JSON", "The model response was not a valid JSON object.", { retryable: true });
}

/**
 * Reusable structured-output call for all agents.
 *   messages: [{role:'system'|'user', content}]
 *   validate: (parsed) => { ok: true, value } | { ok: false, errors: string[] }
 * Retries ONCE with the validation errors fed back to the model; if it still fails, throws a meaningful
 * LlmError. Provider failures (timeout, auth, rate limit, ...) are thrown as-is and are never replaced by mock data.
 */
async function generateJson({ messages, validate, maxAttempts = 2, maxTokens, temperature, timeoutMs }) {
  const p = getProvider();
  let convo = messages;
  let lastProblem = "";
  let usage = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let result;
    try {
      result = await p.complete({ messages: convo, json: true, maxTokens, temperature, timeoutMs });
    } catch (error) {
      if (error instanceof LlmError && error.code === "LLM_INVALID_JSON" && attempt < maxAttempts) {
        lastProblem = error.message;
        convo = [...messages, { role: "user", content: "Your previous reply was not valid JSON. Reply again with ONLY one complete, valid JSON object." }];
        continue;
      }
      throw error;
    }
    usage = result.usage || usage;
    let parsed;
    try {
      parsed = parseJsonObject(result.content);
    } catch (error) {
      lastProblem = error.message;
      if (attempt === maxAttempts) {
        throw new LlmError("LLM_INVALID_JSON", `The model did not return valid JSON after ${attempt} attempt(s).`);
      }
      convo = [...messages, { role: "assistant", content: result.content.slice(0, 4000) }, { role: "user", content: "That was not valid JSON. Reply again with ONLY one complete, valid JSON object." }];
      continue;
    }
    const checked = validate(parsed);
    if (checked.ok) {
      return { data: checked.value, meta: { provider: p.describe().provider, model: result.model, attempts: attempt, usage } };
    }
    lastProblem = checked.errors.slice(0, 8).join("; ");
    if (attempt === maxAttempts) {
      throw new LlmError("LLM_SCHEMA_INVALID", `The model output failed validation after ${attempt} attempt(s): ${lastProblem}`);
    }
    convo = [
      ...messages,
      { role: "assistant", content: result.content.slice(0, 12000) },
      { role: "user", content: `Your JSON did not match the required structure: ${checked.errors.slice(0, 12).join("; ")}. Return the corrected, COMPLETE JSON object only.` },
    ];
  }
  throw new LlmError("LLM_SCHEMA_INVALID", lastProblem || "The model output was invalid.");
}

/** TEST ONLY: injects a fake provider. Refuses to run outside NODE_ENV=test so mocks can never serve real requests. */
function __setProviderForTests(fake) {
  if (!config.isTest) throw new Error("__setProviderForTests is only available when NODE_ENV=test.");
  override = fake;
}

module.exports = { status, assertConfigured, generateJson, parseJsonObject, LlmError, __setProviderForTests };
