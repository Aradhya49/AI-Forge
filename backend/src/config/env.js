require("dotenv").config({ quiet: true });

const nodeEnv = process.env.NODE_ENV || "development";

const jwtSecret = process.env.JWT_SECRET || "";
if (jwtSecret.length < 32) {
  throw new Error(
    "JWT_SECRET is missing or shorter than 32 characters. Generate one with: " +
      "node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"",
  );
}

const port = Number(process.env.PORT) || 5000;

const intEnv = (name, fallback, min, max) => {
  const n = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const floatEnv = (name, fallback, min, max) => {
  const n = Number.parseFloat(process.env[name] || "");
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const config = {
  nodeEnv,
  isProd: nodeEnv === "production",
  isTest: nodeEnv === "test",
  port,
  // Validated when the server connects (see config/db.js) so offline tests can load the app.
  mongodbUri: process.env.MONGODB_URI || "",
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
  frontendOrigins: (process.env.FRONTEND_URL || "http://localhost:3000")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  // LLM settings (Phase 3A). The API key is optional at startup so the rest of the API keeps working;
  // starting an agent without it fails with a clear LLM_NOT_CONFIGURED error. Never sent to the frontend.
  llm: {
    provider: (process.env.LLM_PROVIDER || "groq").trim().toLowerCase(),
    groqApiKey: (process.env.GROQ_API_KEY || "").trim(),
    groqModel: (process.env.GROQ_MODEL || "openai/gpt-oss-120b").trim(),
    // Only sent for gpt-oss models (Groq "reasoning_effort": low | medium | high). Lower = fewer tokens, fewer rate-limit hits.
    groqReasoningEffort: (process.env.GROQ_REASONING_EFFORT || "low").trim().toLowerCase(),
    groqBaseUrl: (process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1").trim().replace(/\/+$/, ""),
    timeoutMs: intEnv("LLM_TIMEOUT_MS", 60000, 1000, 300000),
    maxOutputTokens: intEnv("LLM_MAX_OUTPUT_TOKENS", 8000, 256, 32000),
    // Used by agents that emit many files (code generation, tests, documentation).
    maxOutputTokensLarge: intEnv("LLM_MAX_OUTPUT_TOKENS_LARGE", 14000, 256, 32000),
    temperature: floatEnv("LLM_TEMPERATURE", 0.2, 0, 1),
  },
  // Phase 3B agent tuning.
  agents: {
    // Characters of generated source code sent to the testing and security agents (keeps prompts within Groq token limits).
    codeContextChars: intEnv("AGENT_CODE_CONTEXT_CHARS", 14000, 0, 80000),
  },
  bcryptRounds: 12,
  passwordResetTtlMs: 60 * 60 * 1000,
};

module.exports = config;
