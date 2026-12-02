// Offline checks of the Phase 3B Mongoose schemas (no database connection needed).
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Artifact = require("../src/models/Artifact");
const Orchestration = require("../src/models/Orchestration");
const AgentExecution = require("../src/models/AgentExecution");

const oid = () => new mongoose.Types.ObjectId();

test("Artifact schema: required fields, enums and the version uniqueness index", () => {
  const ok = new Artifact({ projectId: oid(), type: "planning", version: 1, source: "ai", content: { a: 1 }, contentHash: "h", references: [{ kind: "requirements", artifactType: "requirements", artifactId: oid(), version: 1, itemIds: ["FR-001"] }] });
  assert.equal(ok.validateSync(), undefined);
  assert.equal(ok.status, "draft"); // default is never approved
  const bad = new Artifact({ projectId: oid(), type: "nonsense", version: 0, source: "robot", status: "approved-ish", content: {}, contentHash: "h" });
  const err = bad.validateSync();
  assert.ok(err.errors.type && err.errors.version && err.errors.source && err.errors.status);
  const idx = Artifact.schema.indexes().find(([k]) => k.projectId && k.type && k.version);
  assert.deepEqual(idx[0], { projectId: 1, type: 1, version: 1 });
  assert.equal(idx[1].unique, true);
});

test("Orchestration schema: step statuses and one running orchestration per project", () => {
  const ok = new Orchestration({ projectId: oid(), startedBy: oid(), phaseId: "1-2", cycle: 1, startedAt: new Date(), steps: [{ agentType: "planning" }] });
  assert.equal(ok.validateSync(), undefined);
  assert.equal(ok.steps[0].status, "pending");
  assert.ok(new Orchestration({ projectId: oid(), startedBy: oid(), phaseId: "x", cycle: 1, startedAt: new Date(), steps: [{ agentType: "a", status: "done" }] }).validateSync().errors["steps.0.status"]);
  const idx = Orchestration.schema.indexes().find(([, o]) => o.name === "one_running_orchestration_per_project");
  assert.deepEqual(idx[1].partialFilterExpression, { status: "running" });
  assert.equal(idx[1].unique, true);
});

test("AgentExecution keeps its Phase 3A unique running index and gains orchestration/input fields", () => {
  assert.ok(AgentExecution.schema.indexes().some(([, o]) => o.name === "one_running_per_project_phase_agent"));
  for (const f of ["orchestrationId", "inputArtifacts", "inputFingerprint", "retryOfExecutionId"]) assert.ok(AgentExecution.schema.path(f), f);
});
