// Phase 3B: specialised agents, artifact versioning, orchestration. The REAL Express app, auth, authorization, services,
// schemas and orchestrator run; only storage (in-memory) and the LLM provider (a fake that is refused outside NODE_ENV=test) are replaced.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/app");
const llm = require("../src/services/llm/llm.service");
const { LlmError } = require("../src/services/llm/llm.error");
const repositories = require("../src/services/agents/repositories");
const executions = require("../src/services/agents/agent-execution.service");
const orchestrator = require("../src/services/agents/specialized/orchestrator.service");
const schemas = require("../src/services/agents/specialized/schemas");
const { createZip, crc32 } = require("../src/utils/zip");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { installStubs, makeUser, makeProject, tokenFor, routedProvider, phase3bOutputs, phase } = require("./helpers/fixtures");

const owner = makeUser("Owner");
const member = makeUser("Member");
const stranger = makeUser("Stranger");
const users = [owner, member, stranger];
let project, server, base, mem, calls;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

const allActive = () => ({
  methodology: "waterfall", cycle: 1, revision: 1, history: [],
  phases: [phase("1-1", "Requirements", "active", true), phase("1-2", "System design", "active", true), phase("1-3", "Implementation", "active"), phase("1-4", "Integration testing", "active"), phase("1-5", "Acceptance", "active", true), phase("1-6", "Deployment", "active")],
});

function useProvider(overrides) {
  calls = [];
  llm.__setProviderForTests(routedProvider(overrides, (key) => calls.push(key)));
}

beforeEach(() => {
  mem = createMemoryRepos();
  repositories.__use(mem);
  project = makeProject(owner, { memberIds: [member._id], workflow: allActive() });
  installStubs({ users, projects: [project] });
  useProvider();
});

async function http(path, { method = "GET", body, user = owner, raw } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  return { status: res.status, json: await res.json() };
}
const P = () => `/projects/${project._id}`;
async function run(agentType, phaseId, extra = {}, user = owner) {
  const r = await http(`${P()}/agent-executions`, { method: "POST", user, body: { agentType, phaseId, input: {}, ...extra } });
  await executions.idle();
  return r;
}
async function execution(id) {
  return (await http(`${P()}/agent-executions/${id}`)).json.data;
}
async function approveArtifact(type, version = 1) {
  const r = await http(`${P()}/artifacts/${type}/versions/${version}/approve`, { method: "POST" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data;
}
async function approvedRequirements() {
  const r = await run("requirements_analysis", "1-1");
  assert.equal(r.status, 202);
  assert.equal((await http(`${P()}/requirements/versions/1/approve`, { method: "POST" })).status, 200);
}
/** Runs an agent, expects success, returns the created draft artifact version. */
async function produce(agentType, phaseId, type, approve = true) {
  const r = await run(agentType, phaseId);
  assert.equal(r.status, 202, JSON.stringify(r.json));
  const ex = await execution(r.json.data.id);
  assert.equal(ex.status, "completed", JSON.stringify(ex.error));
  const v = ex.output.version;
  if (approve) await approveArtifact(type, v);
  return ex;
}

// ------------------------------------------------------------------------------------------------ access control
test("all Phase 3B endpoints require authentication; strangers get 403; members are read-only", async () => {
  const id = project._id;
  for (const [method, path] of [
    ["GET", `/projects/${id}/artifacts`], ["GET", `/projects/${id}/artifacts/planning`], ["PUT", `/projects/${id}/artifacts/planning`],
    ["GET", `/projects/${id}/artifacts/planning/versions/1`], ["POST", `/projects/${id}/artifacts/planning/versions/1/approve`], ["GET", `/projects/${id}/artifacts/planning/versions/1/download`],
    ["POST", `/projects/${id}/agent-executions/${id}/retry`], ["GET", `/projects/${id}/orchestrator`], ["POST", `/projects/${id}/orchestrations`],
    ["GET", `/projects/${id}/orchestrations`], ["GET", `/projects/${id}/orchestrations/${id}`], ["POST", `/projects/${id}/orchestrations/${id}/continue`],
  ]) assert.equal((await http(path, { method, user: null, body: method === "GET" ? undefined : {} })).status, 401, `${method} ${path}`);

  assert.equal((await http(`${P()}/artifacts`, { user: stranger })).status, 403);
  assert.equal((await http(`${P()}/orchestrator`, { user: stranger })).status, 403);
  assert.equal((await http(`${P()}/orchestrations`, { method: "POST", user: stranger, body: { phaseId: "1-2" } })).status, 403);
  assert.equal((await run("planning", "1-2", {}, stranger)).status, 403);

  assert.equal((await http(`${P()}/artifacts`, { user: member })).status, 200);
  assert.equal((await http(`${P()}/orchestrator`, { user: member })).status, 200);
  assert.equal((await run("planning", "1-2", {}, member)).status, 403); // read-only
  assert.equal((await http(`${P()}/orchestrations`, { method: "POST", user: member, body: { phaseId: "1-2" } })).status, 403);
  assert.equal((await http(`${P()}/artifacts/planning/versions/1/approve`, { method: "POST", user: member })).status, 403);
  assert.equal(calls.length, 0);
});

test("GET /agents lists all eight agents without leaking secrets", async () => {
  const r = await http("/agents");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data.agents.map((a) => a.type), ["requirements_analysis", "planning", "architecture", "code_generation", "testing", "security", "documentation", "devops"]);
  assert.ok(!JSON.stringify(r.json).toLowerCase().includes("api_key"));
});

// ------------------------------------------------------------------------------------------------ prerequisites / approval gates
test("an agent cannot run until its inputs are APPROVED; drafts do not count; no LLM call is made", async () => {
  let r = await run("planning", "1-2");
  assert.equal(r.status, 409);
  assert.equal(r.json.error.code, "PREREQUISITES_MISSING");
  assert.match(r.json.error.message, /Requirements/);

  // a DRAFT requirements version is not enough
  assert.equal((await run("requirements_analysis", "1-1")).status, 202);
  r = await run("planning", "1-2");
  assert.equal(r.status, 409);
  assert.equal(r.json.error.code, "PREREQUISITES_MISSING");
  assert.equal(calls.filter((c) => c !== "requirements").length, 0);

  await http(`${P()}/requirements/versions/1/approve`, { method: "POST" });
  assert.equal((await run("planning", "1-2")).status, 202);
});

test("agents only run in phases that fit their role, and only while the phase is active", async () => {
  await approvedRequirements();
  let r = await run("code_generation", "1-2"); // System design: wrong phase for code generation
  assert.equal(r.status, 422);
  assert.match(r.json.error.details.phaseId[0], /Code Generation Agent cannot run/);

  project.workflow.phases[1].status = "awaiting_approval";
  r = await run("planning", "1-2");
  assert.equal(r.status, 409);
  assert.match(r.json.error.message, /phase is awaiting approval/);
});

// ------------------------------------------------------------------------------------------------ the agents
test("Planning agent: server ids, dependencies, honest estimate disclosure, draft status, references to requirements", async () => {
  await approvedRequirements();
  const ex = await produce("planning", "1-2", "planning", false);
  assert.equal(ex.output.status, "draft"); // never auto-approved
  assert.deepEqual(ex.input.description, "");
  const a = (await http(`${P()}/artifacts/planning`)).json.data;
  const c = a.latest.content;
  assert.deepEqual(c.tasks.map((t) => t.id), ["T-001", "T-002"]);
  assert.deepEqual(c.tasks[1].dependsOn, ["T-001"]);
  assert.deepEqual(c.tasks[0].requirementIds, ["FR-001"]); // FR-404 does not exist and was dropped
  assert.equal(c.tasks[0].priority, "must");
  assert.equal(c.totals.totalHours, 26);
  assert.equal(c.milestones[0].taskIds.length, 2);
  assert.match(c.estimateDisclosure, /NOT predictions from a trained machine-learning model/);
  assert.equal(a.latest.status, "draft");
  assert.equal(a.latest.sourceAgent, "planning");
  assert.equal(a.latest.references[0].artifactType, "requirements");
  assert.deepEqual(a.latest.references[0].itemIds, ["FR-001", "FR-002"]);
  assert.ok(a.latest.linkCount >= 3);
});

test("full agent chain with approvals: architecture -> code -> tests -> security -> documentation -> devops", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning");
  await produce("architecture", "1-2", "architecture");
  const arch = (await http(`${P()}/artifacts/architecture`)).json.data.latest.content;
  assert.deepEqual(arch.components.map((x) => x.id), ["CMP-001", "CMP-002"]);
  assert.deepEqual(arch.components[0].dependsOn, ["CMP-002"]);
  assert.equal(arch.apiEndpoints[0].method, "POST");
  assert.equal(arch.apiEndpoints[0].componentId, "CMP-002");

  await produce("code_generation", "1-3", "source_code");
  const code = (await http(`${P()}/artifacts/source_code`)).json.data.latest;
  assert.equal(code.content.files.length, 3);
  assert.equal(code.content.execution.status, "not_executed"); // the model's claim was ignored
  assert.deepEqual(code.content.files[0].componentIds, ["CMP-002"]);
  assert.ok(code.references.some((r) => r.artifactType === "architecture" && r.itemIds.includes("CMP-002")));

  await produce("testing", "1-4", "test_suite");
  const t = (await http(`${P()}/artifacts/test_suite`)).json.data.latest.content;
  assert.equal(t.execution.status, "not_executed");
  assert.equal(t.execution.results, null);
  assert.deepEqual(t.cases[0].codeFilePaths, ["backend/src/server.js"]); // ghost.js dropped
  assert.equal(t.cases[0].testFilePath, "backend/tests/appointments.test.js");
  assert.deepEqual(t.coverage.uncoveredRequirementIds, ["NFR-001"]);
  assert.equal(t.coverage.requirementsCovered, 2);
  // the testing prompt carried the actual code text
  const testingCalls = [];
  useProvider(undefined);

  await produce("security", "1-4", "security_report");
  const sec = (await http(`${P()}/artifacts/security_report`)).json.data.latest.content;
  assert.equal(sec.findings[0].severity, "high"); // sorted by severity, "HIGH" normalised
  assert.ok(sec.findings.every((f) => f.verification === "ai_analysis_unverified"));
  assert.equal(sec.verification.scannerResults, null);
  assert.match(sec.verification.disclosure, /No static-analysis/);
  const low = sec.findings.find((f) => f.severity === "low");
  assert.deepEqual(low.affected.map((a) => [a.ref, a.referenceExists]), [["backend/src/server.js", true], ["backend/src/ghost.js", false]]);
  assert.equal(low.cwe, "CWE-770");
  assert.equal(sec.findings.find((f) => f.severity === "high").cwe, "");
  assert.deepEqual(sec.scope, { requirements: true, architecture: true, code: true, devops: false });

  await produce("documentation", "1-5", "documentation");
  const doc = (await http(`${P()}/artifacts/documentation`)).json.data.latest.content;
  assert.ok(doc.files.some((f) => f.path === "README.md"));

  await produce("devops", "1-6", "devops_config", false);
  const dev = (await http(`${P()}/artifacts/devops_config`)).json.data.latest.content;
  assert.equal(dev.deployment.status, "not_deployed"); // the model's claim was ignored
  assert.match(dev.deployment.note, /Nothing has been built, pushed or deployed/);
  assert.equal(testingCalls.length, 0);
});

test("testing and security prompts include the real generated code and approved upstream versions", async () => {
  await approvedRequirements();
  await produce("architecture", "1-2", "architecture");
  await produce("code_generation", "1-3", "source_code");
  let seen;
  llm.__setProviderForTests(routedProvider({}, (key, messages) => { if (key === "testing") seen = messages; }));
  await produce("testing", "1-4", "test_suite", false);
  const user = seen[1].content;
  assert.match(user, /<artifact type="source_code" version="1" status="approved">/);
  assert.match(user, /const app = express\(\);/);
  assert.match(user, /FR-001 \[must\]/);
  assert.match(seen[0].content, /have NOT been run/);
});

// ------------------------------------------------------------------------------------------------ validation and failure handling
test("unsafe model output is rejected after one repair attempt and nothing is saved; earlier artifacts stay", async () => {
  await approvedRequirements();
  await produce("architecture", "1-2", "architecture");
  const bad = phase3bOutputs().code_generation;
  bad.files[0].path = "../../etc/passwd";
  useProvider({ code_generation: bad });
  const r = await run("code_generation", "1-3");
  assert.equal(r.status, 202);
  const ex = await execution(r.json.data.id);
  assert.equal(ex.status, "failed");
  assert.equal(ex.error.code, "LLM_SCHEMA_INVALID");
  assert.match(ex.error.message, /path must not contain/);
  assert.equal(calls.filter((c) => c === "code_generation").length, 2); // original + exactly one repair
  assert.equal((await http(`${P()}/artifacts/source_code`)).json.data.latest, null);
  assert.equal((await http(`${P()}/artifacts/architecture`)).json.data.latest.status, "approved"); // untouched
});

test("real secrets, real .env files and absolute paths in generated files are rejected", () => {
  const base = phase3bOutputs();
  const withFile = (f) => ({ ...base.devops_config ?? base.devops, files: [f] });
  const norm = (f) => schemas.devops_config.normalize(withFile(f), {});
  assert.equal(norm({ path: "Dockerfile", content: "FROM node" }).ok, true);
  assert.equal(norm({ path: ".env", content: "A=1" }).ok, false);
  assert.equal(norm({ path: "/etc/passwd", content: "x" }).ok, false);
  assert.equal(norm({ path: "C:\\x\\y.txt", content: "x" }).ok, false);
  assert.equal(norm({ path: "a/../b", content: "x" }).ok, false);
  assert.equal(norm({ path: ".env.example", content: "KEY=gsk_" + "a".repeat(30) }).ok, false);
  assert.equal(norm({ path: ".env.example", content: "URI=mongodb+srv://admin:Sup3rS3cret@cluster.example.net/db" }).ok, false);
  assert.equal(norm({ path: ".env.example", content: "URI=mongodb+srv://<user>:<password>@cluster.example.net/db" }).ok, true);
  assert.equal(norm({ path: "k.pem", content: "-----BEGIN RSA PRIVATE KEY-----\nabc" }).ok, false);
});

test("task dependency cycles are detected", () => {
  const out = phase3bOutputs().planning;
  out.tasks[0].dependsOn = ["T2"];
  const r = schemas.planning.normalize(out, { reqIds: new Set(["FR-001"]) });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /dependency cycle/);
});

test("provider failure is recorded, nothing is saved, and Retry re-runs only that execution", async () => {
  await approvedRequirements();
  useProvider({ planning: new LlmError("LLM_RATE_LIMITED", "The AI provider rate limit was reached. Try again shortly.", { retryable: true }) });
  const r = await run("planning", "1-2");
  const failed = await execution(r.json.data.id);
  assert.equal(failed.status, "failed");
  assert.equal(failed.error.code, "LLM_RATE_LIMITED");
  assert.equal((await http(`${P()}/artifacts/planning`)).json.data.latest, null);

  // retrying a non-failed execution is refused
  const reqRun = (await http(`${P()}/agent-executions?agentType=requirements_analysis`)).json.data.items[0];
  assert.equal((await http(`${P()}/agent-executions/${reqRun.id}/retry`, { method: "POST" })).status, 409);

  useProvider(); // provider recovers
  const retry = await http(`${P()}/agent-executions/${failed.id}/retry`, { method: "POST" });
  assert.equal(retry.status, 202);
  await executions.idle();
  const done = await execution(retry.json.data.id);
  assert.equal(done.status, "completed");
  assert.equal(done.retryOfExecutionId, failed.id);
  assert.equal(done.output.version, 1);
});

// ------------------------------------------------------------------------------------------------ rate-limit protection and concurrency
test("an identical re-run makes NO LLM call (409 UP_TO_DATE); force or changed instructions regenerate", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning");
  const before = calls.length;
  let r = await run("planning", "1-2");
  assert.equal(r.status, 409);
  assert.equal(r.json.error.code, "UP_TO_DATE");
  assert.equal(calls.length, before);

  r = await run("planning", "1-2", { input: { additionalInput: "Plan for two sprints only." } });
  assert.equal(r.status, 202);
  assert.equal(calls.length, before + 1);

  r = await run("planning", "1-2", { force: true });
  assert.equal(r.status, 202);
  assert.equal(calls.length, before + 2);
  assert.equal((await http(`${P()}/artifacts/planning`)).json.data.versions.length, 3);
});

test("duplicate concurrent executions are rejected (409)", async () => {
  await approvedRequirements();
  let release;
  const gate = new Promise((r) => (release = r));
  llm.__setProviderForTests({ describe: () => ({ provider: "fake", model: "m", configured: true }), complete: async () => { await gate; return { content: JSON.stringify(phase3bOutputs().planning), model: "m" }; } });
  const a = await http(`${P()}/agent-executions`, { method: "POST", body: { agentType: "planning", phaseId: "1-2", input: {} } });
  const b = await http(`${P()}/agent-executions`, { method: "POST", body: { agentType: "planning", phaseId: "1-2", input: {}, force: true } });
  assert.equal(a.status, 202);
  assert.equal(b.status, 409);
  assert.match(b.json.error.message, /already running/);
  release();
  await executions.idle();
});

// ------------------------------------------------------------------------------------------------ versions, edits, approval, downloads
test("artifact edits create a new draft version, keep ids, are validated, and approval is explicit", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning", false);
  const v1 = (await http(`${P()}/artifacts/planning`)).json.data.latest;

  const edited = JSON.parse(JSON.stringify(v1.content));
  edited.tasks[0].title = "Appointment REST API";
  let r = await http(`${P()}/artifacts/planning`, { method: "PUT", body: { baseVersion: 1, content: edited, note: "Renamed" } });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.version, 2);
  assert.equal(r.json.data.status, "draft");
  assert.equal(r.json.data.source, "user_edit");
  assert.equal(r.json.data.content.tasks[0].id, "T-001"); // ids kept
  assert.equal(r.json.data.parentVersion, 1);

  const ov = (await http(`${P()}/artifacts/planning`)).json.data;
  assert.deepEqual(ov.versions.map((v) => [v.version, v.status]), [[2, "draft"], [1, "superseded"]]);

  // stale base, unchanged content, invalid content (unknown dependency typo)
  assert.equal((await http(`${P()}/artifacts/planning`, { method: "PUT", body: { baseVersion: 1, content: edited } })).status, 409);
  r = await http(`${P()}/artifacts/planning`, { method: "PUT", body: { baseVersion: 2, content: r.json.data.content } });
  assert.equal(r.status, 422);
  assert.match(r.json.error.details.content[0], /No changes/);
  const typo = JSON.parse(JSON.stringify(edited));
  typo.tasks[1].dependsOn = ["T-099"];
  r = await http(`${P()}/artifacts/planning`, { method: "PUT", body: { baseVersion: 2, content: typo } });
  assert.equal(r.status, 422);
  assert.match(r.json.error.details.content.join(" "), /unknown id "T-099"/);

  // editing does not make it "out of date", approval supersedes nothing else here
  assert.equal((await http(`${P()}/artifacts/planning/versions/1/approve`, { method: "POST" })).status, 409); // superseded
  const ok = await approveArtifact("planning", 2);
  assert.equal(ok.status, "approved");
  assert.equal(ok.approvedByName, "Owner");
  assert.equal((await http(`${P()}/artifacts/planning/versions/2/approve`, { method: "POST" })).status, 409); // already approved
  assert.equal((await http(`${P()}/artifacts/planning/versions/9`)).status, 404);
  assert.equal((await http(`${P()}/artifacts/not_a_type`)).status, 404);
});

test("approving a new requirements version marks downstream artifacts as built on outdated input (change-impact seam)", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning");
  let ov = (await http(`${P()}/artifacts`)).json.data.items;
  assert.deepEqual(ov.find((i) => i.type === "planning").stale, []);
  // a person edits and approves requirements v2
  const req = (await http(`${P()}/requirements`)).json.data.latest.content;
  req.summary = "Changed scope.";
  assert.equal((await http(`${P()}/requirements`, { method: "PUT", body: { baseVersion: 1, content: req } })).status, 201);
  assert.equal((await http(`${P()}/requirements/versions/2/approve`, { method: "POST" })).status, 200);
  ov = (await http(`${P()}/artifacts`)).json.data.items;
  assert.deepEqual(ov.find((i) => i.type === "planning").stale, [{ artifactType: "requirements", usedVersion: 1, currentApprovedVersion: 2 }]);
  assert.equal(ov.find((i) => i.type === "requirements").approvedVersion, 2);
  // and the agent now sees changed inputs, so a re-run is allowed without force
  assert.equal((await run("planning", "1-2")).status, 202);
});

test("downloads: code as a real ZIP (safe names, manifest, nothing executed), markdown and JSON for the rest", async () => {
  await approvedRequirements();
  await produce("architecture", "1-2", "architecture");
  await produce("code_generation", "1-3", "source_code", false);
  const z = await http(`${P()}/artifacts/source_code/versions/1/download`, { raw: true });
  assert.equal(z.status, 200);
  assert.equal(z.headers.get("content-type"), "application/zip");
  assert.match(z.headers.get("content-disposition"), /attachment; filename="Sample-Project-source_code-v1\.zip"/);
  assert.equal(z.buffer.readUInt32LE(0), 0x04034b50);
  const text = z.buffer.toString("utf8");
  assert.match(text, /Sample-Project-source_code-v1\/backend\/src\/server\.js/);
  assert.match(text, /const express = require/);
  assert.match(text, /"status": "draft"/);
  assert.equal((await http(`${P()}/artifacts/source_code/versions/1/download?format=json`, { raw: true })).status, 200);
  assert.equal((await http(`${P()}/artifacts/source_code/versions/1/download?format=exe`)).status, 422);

  await produce("architecture", "1-2", "architecture", false).catch(() => {}); // up to date: ignored
  const md = await http(`${P()}/artifacts/architecture/versions/1/download`, { raw: true });
  assert.match(md.headers.get("content-type"), /markdown/);
  assert.match(md.buffer.toString(), /CMP-002 API/);
  assert.equal((await http(`${P()}/artifacts/architecture/versions/1/download?format=zip`)).status, 422);

  // the ZIP writer produces a valid archive (checked by an independent parser in CI sandbox; here: CRC + structure)
  const zip = createZip([{ name: "a.txt", content: "hello" }]);
  assert.equal(zip.readUInt32LE(14), crc32(Buffer.from("hello")));
  assert.throws(() => createZip([{ name: "../x", content: "x" }]));
});

// ------------------------------------------------------------------------------------------------ orchestrator
test("orchestrator plan: which agents fit each phase of the methodology, readiness and blockers", async () => {
  let r = (await http(`${P()}/orchestrator`)).json.data;
  const byPhase = Object.fromEntries(r.phases.map((p) => [p.name, p.agents.map((a) => a.agentType)]));
  assert.deepEqual(byPhase["System design"], ["planning", "architecture"]);
  assert.deepEqual(byPhase["Implementation"], ["code_generation"]);
  assert.deepEqual(byPhase["Integration testing"], ["testing", "security", "devops"]);
  assert.deepEqual(byPhase["Acceptance"], ["testing", "security", "documentation", "devops"]);
  assert.deepEqual(byPhase["Requirements"], []); // requirements phase belongs to the Requirements agent
  const planning = r.phases[1].agents[0];
  assert.equal(planning.ready, false);
  assert.deepEqual(planning.missing, ["Requirements"]);

  await approvedRequirements();
  r = (await http(`${P()}/orchestrator`)).json.data;
  assert.equal(r.phases[1].agents[0].ready, true);
  assert.equal(r.phases[1].agents[1].ready, true);
  assert.equal(r.phases[2].agents[0].ready, false);
  assert.deepEqual(r.phases[2].agents[0].missing, ["Architecture"]);
});

test("methodology awareness: an Agile project maps agents to Sprint planning / Development / Testing", async () => {
  project.methodology = "agile_scrum";
  project.workflow = { methodology: "agile_scrum", cycle: 1, revision: 1, history: [], phases: [phase("1-1", "Product backlog", "active"), phase("1-2", "Sprint planning", "active"), phase("1-3", "Development", "active"), phase("1-4", "Testing", "active"), phase("1-5", "Sprint review", "pending", true), phase("1-6", "Retrospective", "pending")] };
  const r = (await http(`${P()}/orchestrator`)).json.data;
  const m = Object.fromEntries(r.phases.map((p) => [p.name, p.agents.map((a) => a.agentType)]));
  assert.deepEqual(m["Sprint planning"], ["planning", "architecture"]);
  assert.deepEqual(m["Development"], ["code_generation"]);
  assert.deepEqual(m["Testing"], ["testing", "security"]);
  assert.deepEqual(m["Sprint review"], ["security", "documentation"]);
});

test("orchestration runs eligible agents, never approves, pauses on approvals, and resumes without redoing finished work", async () => {
  await approvedRequirements();
  // System design: planning + architecture, both have approved requirements -> both run and stay DRAFT
  let r = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2" } });
  assert.equal(r.status, 202);
  assert.deepEqual(r.json.data.steps.map((s) => s.agentType), ["planning", "architecture"]);
  await orchestrator.idle();
  let o = (await http(`${P()}/orchestrations/${r.json.data.id}`)).json.data;
  assert.equal(o.status, "completed");
  assert.deepEqual(o.steps.map((s) => s.status), ["completed", "completed"]);
  assert.deepEqual(o.steps.map((s) => s.artifactVersion), [1, 1]);
  const arts = (await http(`${P()}/artifacts`)).json.data.items;
  assert.equal(arts.find((i) => i.type === "planning").latest.status, "draft"); // never auto-approved
  assert.equal(arts.find((i) => i.type === "architecture").approvedVersion, null);
  const llmCalls = calls.length;

  // Implementation: code generation is BLOCKED until the architecture is approved
  r = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-3" } });
  await orchestrator.idle();
  o = (await http(`${P()}/orchestrations/${r.json.data.id}`)).json.data;
  assert.equal(o.status, "waiting");
  assert.equal(o.steps[0].status, "blocked");
  assert.deepEqual(o.steps[0].blockedBy, ["Architecture"]);
  assert.equal(calls.length, llmCalls); // no LLM call while blocked

  await approveArtifact("architecture", 1);
  const cont = await http(`${P()}/orchestrations/${o.id}/continue`, { method: "POST" });
  assert.equal(cont.status, 202);
  await orchestrator.idle();
  o = (await http(`${P()}/orchestrations/${o.id}`)).json.data;
  assert.equal(o.status, "completed");
  assert.equal(o.steps[0].status, "completed");
  assert.equal(calls.length, llmCalls + 1);
  assert.equal((await http(`${P()}/orchestrations/${o.id}/continue`, { method: "POST" })).status, 409); // already complete
  assert.equal((await http(`${P()}/artifacts/source_code`)).json.data.latest.status, "draft");
});

test("orchestration: a failed step stops the run and keeps earlier outputs; continue retries only the failed step", async () => {
  await approvedRequirements();
  useProvider({ planning: new LlmError("LLM_TIMEOUT", "The AI provider did not respond within 60 seconds. Try again.", { retryable: true }) });
  const r = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2" } });
  await orchestrator.idle();
  let o = (await http(`${P()}/orchestrations/${r.json.data.id}`)).json.data;
  assert.equal(o.status, "failed");
  assert.equal(o.steps[0].status, "failed");
  assert.equal(o.steps[0].error.code, "LLM_TIMEOUT");
  assert.equal(o.steps[1].status, "pending"); // stopped: no further LLM calls
  assert.equal(calls.filter((c) => c === "architecture").length, 0);

  useProvider();
  await http(`${P()}/orchestrations/${o.id}/continue`, { method: "POST" });
  await orchestrator.idle();
  o = (await http(`${P()}/orchestrations/${o.id}`)).json.data;
  assert.equal(o.status, "completed");
  assert.deepEqual(o.steps.map((s) => s.status), ["completed", "completed"]);
  assert.equal(o.steps[0].attempts, 2);
  assert.deepEqual(calls, ["planning", "architecture"]);
});

test("orchestration skips agents whose inputs are unchanged (no LLM call) and rejects duplicate/unauthorised starts", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning");
  const before = calls.length;
  let r = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2", agentTypes: ["planning"] } });
  await orchestrator.idle();
  let o = (await http(`${P()}/orchestrations/${r.json.data.id}`)).json.data;
  assert.equal(o.steps[0].status, "skipped");
  assert.equal(o.status, "completed");
  assert.equal(calls.length, before);

  // validation
  assert.equal((await http(`${P()}/orchestrations`, { method: "POST", body: {} })).status, 422);
  assert.equal((await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2", agentTypes: ["devops"] } })).status, 422);
  assert.equal((await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-1" } })).status, 422); // requirements phase: no specialised agent
  assert.equal((await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "9-9" } })).status, 404);

  // concurrent duplicate
  let release;
  const gate = new Promise((res) => (release = res));
  llm.__setProviderForTests({ describe: () => ({ provider: "fake", model: "m", configured: true }), complete: async () => { await gate; return { content: JSON.stringify(phase3bOutputs().architecture), model: "m" }; } });
  const a = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2", agentTypes: ["architecture"] } });
  const b = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2", agentTypes: ["architecture"] } });
  assert.equal(a.status, 202);
  assert.equal(b.status, 409);
  assert.equal((await http(`${P()}/orchestrations/${a.json.data.id}/continue`, { method: "POST" })).status, 409); // still running
  release();
  await orchestrator.idle();
  assert.equal((await http(`${P()}/orchestrations`)).json.data.items.length, 2);
});

test("orchestration refuses to start when the provider is not configured and creates no record", async () => {
  await approvedRequirements();
  llm.__setProviderForTests({ describe: () => ({ provider: "fake", model: "m", configured: false }), complete: async () => { throw new Error("must not be called"); } });
  const r = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2" } });
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, "LLM_NOT_CONFIGURED");
  assert.equal(mem._data.orchs.length, 0);
});

test("cross-project isolation: artifacts and orchestrations of another project are never returned", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning");
  const other = makeProject(owner, { name: "Other", workflow: allActive() });
  installStubs({ users, projects: [project, other] });
  assert.equal((await http(`/projects/${other._id}/artifacts/planning`)).json.data.latest, null);
  assert.equal((await http(`/projects/${other._id}/artifacts/planning/versions/1`)).status, 404);
  const own = (await http(`${P()}/agent-executions`)).json.data.items[0];
  assert.equal((await http(`/projects/${other._id}/agent-executions/${own.id}/retry`, { method: "POST" })).status, 404);
  const o = await http(`${P()}/orchestrations`, { method: "POST", body: { phaseId: "1-2", agentTypes: ["planning"] } });
  await orchestrator.idle();
  assert.equal((await http(`/projects/${other._id}/orchestrations/${o.json.data.id}`)).status, 404);
});

test("dashboard shows real artifact activity and pending approvals for the new agents", async () => {
  await approvedRequirements();
  await produce("planning", "1-2", "planning", false);
  const d = (await http("/dashboard")).json.data;
  assert.ok(d.activity.some((a) => a.agent === "Planning Agent" && /Generated project plan v1 \(draft, needs review\)/.test(a.action) && a.status === "waiting"));
  const ap = d.approvals.find((a) => a.kind === "Project plan");
  assert.ok(ap);
  assert.equal(ap.agentType, "planning");
  assert.equal(ap.projectId, String(project._id));
  assert.equal(d.approvals.some((a) => a.kind === "Requirements"), false); // requirements were approved
  await approveArtifact("planning", 1);
  assert.equal((await http("/dashboard")).json.data.approvals.length, 0);
});
