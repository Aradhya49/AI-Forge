// Real-MongoDB checks for the Phase 3A data layer (indexes and queries the in-memory tests can only simulate).
// Skipped unless MONGODB_TEST_URI is set. SAFETY: the database named in the URI is DROPPED at the end,
// so its name must contain "test".   $env:MONGODB_TEST_URI="mongodb+srv://user:pass@cluster.mongodb.net/aiforge_test?retryWrites=true&w=majority"
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "integration-secret-integration-secret-0123456789";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.MONGODB_TEST_URI;
const skip = !uri ? "MONGODB_TEST_URI not set" : false;
let repos;

before(async () => {
  if (skip) return;
  const dbName = new URL(uri.replace(/^mongodb(\+srv)?:/, "http:")).pathname.replace("/", "");
  assert.ok(/test/i.test(dbName), `Refusing to run: database name "${dbName}" must contain "test"`);
  await require("../src/config/db").connectDB(uri);
  repos = require("../src/services/agents/repositories");
});
after(async () => {
  if (skip) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const oid = () => new mongoose.Types.ObjectId();
const exec = (projectId, status = "running") => ({ projectId, startedBy: oid(), agentType: "requirements_analysis", phaseId: "1-1", cycle: 1, status, input: {}, startedAt: new Date() });

test("unique partial index allows only one RUNNING execution per project+agent+phase+cycle", { skip }, async () => {
  const projectId = oid();
  await repos.executions.insert(exec(projectId));
  await assert.rejects(repos.executions.insert(exec(projectId)), (e) => e.code === 11000);
  await repos.executions.insert(exec(oid())); // other project: fine
  const running = await repos.executions.findRunning({ projectId, agentType: "requirements_analysis", phaseId: "1-1", cycle: 1 });
  await repos.executions.finish(running._id, { status: "completed" });
  await repos.executions.insert(exec(projectId)); // slot released
  await repos.executions.insert(exec(projectId, "completed")); // finished runs never conflict
});

test("requirement versions: unique per project; latest/approve/supersede queries behave", { skip }, async () => {
  const projectId = oid();
  const base = { projectId, source: "ai", content: { summary: "x" }, contentHash: "h", counters: {} };
  await repos.requirements.insert({ ...base, version: 1 });
  await assert.rejects(repos.requirements.insert({ ...base, version: 1 }), (e) => e.code === 11000);
  await repos.requirements.insert({ ...base, version: 2, parentVersion: 1 });
  await repos.requirements.supersedeDrafts(projectId, 2);
  assert.equal((await repos.requirements.getVersion(projectId, 1)).status, "superseded");
  assert.equal((await repos.requirements.latest(projectId)).version, 2);
  assert.ok(await repos.requirements.approve(projectId, 2, { approvedByName: "T", approvedAt: new Date() }));
  assert.equal(await repos.requirements.approve(projectId, 2, {}), null); // only drafts can be approved
  const latestMany = await repos.requirements.latestForProjects([projectId]);
  assert.equal(latestMany.length, 1);
  assert.equal(latestMany[0].version, 2);
  assert.equal(latestMany[0].content, undefined);
});
