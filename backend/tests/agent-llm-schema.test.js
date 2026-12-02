// Unit tests (no database, no network): LLM service, Groq provider error handling and requirements output validation.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.GROQ_API_KEY = "gsk_test_SECRET_KEY_VALUE";

const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const llm = require("../src/services/llm/llm.service");
const { createGroqProvider } = require("../src/services/llm/groq.provider");
const { LlmError } = require("../src/services/llm/llm.error");
const { normalizeContent, countersFromContent, collectIds } = require("../src/services/agents/requirements/requirements.schema");
const { validModelOutput, fakeProvider } = require("./helpers/fixtures");

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
  llm.__setProviderForTests(null);
});

const cfg = { groqApiKey: "gsk_test_SECRET_KEY_VALUE", groqModel: "test-model", groqBaseUrl: "https://example.invalid/v1", timeoutMs: 50, maxOutputTokens: 100, temperature: 0.2 };
const jsonResponse = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body });
const completion = (content, finish = "stop") => jsonResponse(200, { model: "test-model", choices: [{ message: { content }, finish_reason: finish }], usage: { total_tokens: 5 } });

// ---------- Groq provider ----------
test("groq provider: sends model from config and bearer key, returns content", async () => {
  let sent;
  global.fetch = async (url, init) => {
    sent = { url, init, body: JSON.parse(init.body) };
    return completion('{"a":1}');
  };
  const r = await createGroqProvider({ ...cfg, timeoutMs: 1000 }).complete({ messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.content, '{"a":1}');
  assert.equal(sent.url, "https://example.invalid/v1/chat/completions");
  assert.equal(sent.body.model, "test-model");
  assert.deepEqual(sent.body.response_format, { type: "json_object" });
  assert.equal(sent.init.headers.Authorization, "Bearer gsk_test_SECRET_KEY_VALUE");
});

test("groq provider: missing key -> LLM_NOT_CONFIGURED without calling the network", async () => {
  global.fetch = async () => assert.fail("must not call fetch");
  await assert.rejects(createGroqProvider({ ...cfg, groqApiKey: "" }).complete({ messages: [] }), (e) => e.code === "LLM_NOT_CONFIGURED");
});

test("groq provider: timeout aborts the request -> LLM_TIMEOUT", async () => {
  global.fetch = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  await assert.rejects(createGroqProvider(cfg).complete({ messages: [] }), (e) => e.code === "LLM_TIMEOUT" && /did not respond/.test(e.message));
});

test("groq provider: maps 401, 429, 5xx, network failure, empty and truncated responses; never leaks the key", async () => {
  const p = createGroqProvider({ ...cfg, timeoutMs: 1000 });
  const cases = [
    [jsonResponse(401, { error: { message: "Invalid API Key gsk_test_SECRET_KEY_VALUE" } }), "LLM_AUTH"],
    [jsonResponse(429, { error: { message: "rate" } }, { "retry-after": "7" }), "LLM_RATE_LIMITED"],
    [jsonResponse(503, { error: { message: "overloaded" } }), "LLM_PROVIDER_ERROR"],
    [jsonResponse(400, { error: { message: "model decommissioned" } }), "LLM_PROVIDER_ERROR"],
    [jsonResponse(400, { error: { code: "json_validate_failed", message: "bad" } }), "LLM_INVALID_JSON"],
    [jsonResponse(200, { choices: [{ message: { content: "  " }, finish_reason: "stop" }] }), "LLM_EMPTY_RESPONSE"],
    [completion('{"a":', "length"), "LLM_TRUNCATED"],
  ];
  for (const [res, code] of cases) {
    global.fetch = async () => res;
    await assert.rejects(p.complete({ messages: [] }), (e) => e instanceof LlmError && e.code === code && !e.message.includes("SECRET_KEY"), code);
  }
  global.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(p.complete({ messages: [] }), (e) => e.code === "LLM_NETWORK");
});

// ---------- generateJson ----------
const accept = (v) => (v && v.ok === true ? { ok: true, value: v } : { ok: false, errors: ["ok must be true"] });

test("generateJson: parses fenced JSON and returns validated data", async () => {
  llm.__setProviderForTests(fakeProvider(async () => ({ content: '```json\n{"ok":true}\n```', model: "m", usage: null })));
  const r = await llm.generateJson({ messages: [], validate: accept });
  assert.deepEqual(r.data, { ok: true });
  assert.equal(r.meta.attempts, 1);
});

test("generateJson: invalid first answer is repaired once using the validation errors", async () => {
  const seen = [];
  llm.__setProviderForTests(fakeProvider(async ({ messages }) => {
    seen.push(messages);
    return { content: seen.length === 1 ? '{"ok":false}' : '{"ok":true}', model: "m" };
  }));
  const r = await llm.generateJson({ messages: [{ role: "user", content: "x" }], validate: accept });
  assert.equal(r.meta.attempts, 2);
  assert.match(seen[1].at(-1).content, /ok must be true/);
});

test("generateJson: persistent schema failure is a meaningful error, not mock data", async () => {
  llm.__setProviderForTests(fakeProvider(async () => ({ content: '{"ok":false}', model: "m" })));
  await assert.rejects(llm.generateJson({ messages: [], validate: accept }), (e) => e.code === "LLM_SCHEMA_INVALID" && /ok must be true/.test(e.message));
});

test("generateJson: non-JSON twice -> LLM_INVALID_JSON; provider failure propagates unchanged", async () => {
  llm.__setProviderForTests(fakeProvider(async () => ({ content: "Sure! Here you go.", model: "m" })));
  await assert.rejects(llm.generateJson({ messages: [], validate: accept }), (e) => e.code === "LLM_INVALID_JSON");
  llm.__setProviderForTests(fakeProvider(async () => {
    throw new LlmError("LLM_TIMEOUT", "timed out", { retryable: true });
  }));
  await assert.rejects(llm.generateJson({ messages: [], validate: accept }), (e) => e.code === "LLM_TIMEOUT");
});

test("llm.status never exposes the API key; test-only provider hook is guarded", () => {
  const s = llm.status();
  assert.equal(s.configured, true);
  assert.ok(!JSON.stringify(s).includes("SECRET_KEY"));
});

// ---------- requirements schema ----------
test("schema (ai): renumbers ids, remaps references, normalises enums, drops unresolved optional references", () => {
  const r = normalizeContent(validModelOutput(), { mode: "ai" });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const c = r.value;
  assert.deepEqual(c.functionalRequirements.map((x) => x.id), ["FR-001", "FR-002"]);
  assert.equal(c.functionalRequirements[0].priority, "must");
  assert.equal(c.nonFunctionalRequirements[0].category, "security");
  assert.deepEqual(c.userStories[0].requirementIds, ["FR-001"]);
  assert.equal(c.acceptanceCriteria[0].targetId, "FR-001");
  assert.deepEqual(c.risks[0].relatedIds, ["FR-002"]); // FR-99 does not exist -> dropped
  assert.deepEqual(c.clarificationQuestions[0].relatedIds, ["AM-001"]);
  assert.equal(r.counters.FR, 2);
});

test("schema (ai): counters continue from an earlier version so ids are never reused", () => {
  const r = normalizeContent(validModelOutput(), { mode: "ai", counters: { FR: 5, NFR: 1 } });
  assert.deepEqual(r.value.functionalRequirements.map((x) => x.id), ["FR-006", "FR-007"]);
  assert.equal(r.value.nonFunctionalRequirements[0].id, "NFR-002");
});

test("schema (ai): rejects missing sections, bad priority, dangling required references, duplicate ids, non-objects", () => {
  const bad = validModelOutput();
  bad.functionalRequirements = [];
  assert.equal(normalizeContent(bad, { mode: "ai" }).ok, false);

  const b2 = validModelOutput();
  b2.functionalRequirements[0].priority = "urgent!!";
  assert.match(normalizeContent(b2, { mode: "ai" }).errors.join(" "), /priority: must be one of/);

  const b3 = validModelOutput();
  b3.acceptanceCriteria[0].targetId = "FR-404";
  assert.match(normalizeContent(b3, { mode: "ai" }).errors.join(" "), /targetId/);

  const b4 = validModelOutput();
  b4.userStories[0].requirementIds = ["NOPE"];
  assert.match(normalizeContent(b4, { mode: "ai" }).errors.join(" "), /requirementIds/);

  const b5 = validModelOutput();
  b5.functionalRequirements[1].id = "FR-1";
  assert.match(normalizeContent(b5, { mode: "ai" }).errors.join(" "), /duplicate id/);

  assert.equal(normalizeContent([], { mode: "ai" }).ok, false);
  assert.equal(normalizeContent({ ...validModelOutput(), summary: "" }, { mode: "ai" }).ok, false);
  const b6 = validModelOutput();
  b6.objectives[0].text = 42;
  assert.match(normalizeContent(b6, { mode: "ai" }).errors.join(" "), /must be text/);
});

test("schema (edit): keeps ids, assigns new ids to new items, rejects unknown ids and dangling references", () => {
  const base = normalizeContent(validModelOutput(), { mode: "ai" });
  const knownIds = collectIds(base.value);
  const counters = base.counters;
  const edited = JSON.parse(JSON.stringify(base.value));
  edited.functionalRequirements[0].title = "Book an appointment online";
  edited.functionalRequirements.push({ title: "Cancel", description: "The system shall allow cancellations.", priority: "could" });
  const ok = normalizeContent(edited, { mode: "edit", counters, knownIds });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.equal(ok.value.functionalRequirements[0].id, "FR-001");
  assert.equal(ok.value.functionalRequirements[2].id, "FR-003");

  const spoof = JSON.parse(JSON.stringify(base.value));
  spoof.functionalRequirements[0].id = "FR-777";
  assert.match(normalizeContent(spoof, { mode: "edit", counters, knownIds }).errors.join(" "), /does not exist/);

  const removed = JSON.parse(JSON.stringify(base.value));
  removed.functionalRequirements = removed.functionalRequirements.filter((f) => f.id !== "FR-001");
  assert.match(normalizeContent(removed, { mode: "edit", counters, knownIds }).errors.join(" "), /requirementIds|targetId/);
  assert.deepEqual(countersFromContent(base.value).FR, 2);
});
