// End-to-end API tests against a REAL MongoDB. Skipped unless MONGODB_TEST_URI is set.
// SAFETY: the database named in the URI is DROPPED at the end, so its name must contain "test".
//   $env:MONGODB_TEST_URI="mongodb+srv://user:pass@cluster.mongodb.net/aiforge_test?retryWrites=true&w=majority"
//   npm test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "integration-secret-integration-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const uri = process.env.MONGODB_TEST_URI;
const skip = !uri ? "MONGODB_TEST_URI not set" : false;

let server;
let base;
let User;

before(async () => {
  if (skip) return;
  const dbName = new URL(uri.replace(/^mongodb(\+srv)?:/, "http:")).pathname.replace("/", "");
  assert.ok(/test/i.test(dbName), `Refusing to run: database name "${dbName}" must contain "test"`);
  const { connectDB } = require("../src/config/db");
  await connectDB(uri);
  User = require("../src/models/User");
  const { createApp } = require("../src/app");
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (skip) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server.close();
});

async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

const alice = { name: "Alice Test", email: "Alice@Example.com", password: "Passw0rdAlice" };
const bob = { name: "Bob Test", email: "bob@example.com", password: "Passw0rdBobby" };
let aliceToken, bobToken, aliceId, projectId;

test("register: 201, token, developer role, no secrets, role in body ignored", { skip }, async () => {
  const { status, json } = await api("/auth/register", { method: "POST", body: { ...alice, role: "admin" } });
  assert.equal(status, 201);
  assert.equal(json.success, true);
  assert.equal(typeof json.data.token, "string");
  assert.equal(json.data.user.role, "developer");
  assert.equal(json.data.user.email, "alice@example.com");
  assert.match(json.data.user.id, /^[a-f0-9]{24}$/);
  assert.deepEqual(Object.keys(json.data.user).sort(), ["createdAt", "email", "id", "name", "role", "updatedAt"]);
  assert.ok(!JSON.stringify(json).toLowerCase().includes("passwordhash"));
  aliceToken = json.data.token;
  aliceId = json.data.user.id;

  const b = await api("/auth/register", { method: "POST", body: bob });
  bobToken = b.json.data.token;
});

test("register: duplicate email (any case) gives 409 CONFLICT with details", { skip }, async () => {
  const { status, json } = await api("/auth/register", { method: "POST", body: { ...alice, email: "ALICE@example.com" } });
  assert.equal(status, 409);
  assert.equal(json.error.code, "CONFLICT");
  assert.ok(json.error.details.email);
});

test("password is stored as a bcrypt hash", { skip }, async () => {
  const doc = await User.findOne({ email: "alice@example.com" }).select("+passwordHash");
  assert.match(doc.passwordHash, /^\$2[aby]\$12\$/);
  assert.notEqual(doc.passwordHash, alice.password);
});

test("login: success, and identical generic 401 for wrong password and unknown email", { skip }, async () => {
  const ok = await api("/auth/login", { method: "POST", body: { email: "alice@example.com", password: alice.password } });
  assert.equal(ok.status, 200);
  assert.equal(typeof ok.json.data.token, "string");
  const wrongPw = await api("/auth/login", { method: "POST", body: { email: "alice@example.com", password: "WrongPass123" } });
  const noUser = await api("/auth/login", { method: "POST", body: { email: "ghost@example.com", password: "WrongPass123" } });
  assert.equal(wrongPw.status, 401);
  assert.equal(noUser.status, 401);
  assert.deepEqual(wrongPw.json, noUser.json);
});

test("GET /auth/me returns the user; token for a deleted user is rejected", { skip }, async () => {
  const me = await api("/auth/me", { token: aliceToken });
  assert.equal(me.status, 200);
  assert.equal(me.json.data.id, aliceId);

  const temp = await api("/auth/register", { method: "POST", body: { name: "Temp User", email: "temp@example.com", password: "Passw0rdTemp" } });
  await User.deleteOne({ _id: temp.json.data.user.id });
  assert.equal((await api("/auth/me", { token: temp.json.data.token })).status, 401);
});

test("forgot-password: identical 200 for existing and unknown email; stores only a hashed, expiring token", { skip }, async () => {
  const a = await api("/auth/forgot-password", { method: "POST", body: { email: "alice@example.com" } });
  const b = await api("/auth/forgot-password", { method: "POST", body: { email: "ghost@example.com" } });
  assert.equal(a.status, 200);
  assert.deepEqual(a.json, b.json);
  assert.ok(!/email (has been|was) sent/i.test(a.json.data.message.replace("no email was sent", "")));
  const doc = await User.findOne({ email: "alice@example.com" }).select("+passwordResetTokenHash +passwordResetExpiresAt");
  assert.match(doc.passwordResetTokenHash, /^[a-f0-9]{64}$/);
  assert.ok(doc.passwordResetExpiresAt > new Date());
  const me = await api("/auth/me", { token: aliceToken });
  assert.ok(!JSON.stringify(me.json).includes("passwordReset"));
});

test("projects: create with defaults and exact frontend shape", { skip }, async () => {
  const { status, json } = await api("/projects", { method: "POST", token: aliceToken, body: { name: "Alpha", methodology: "agile_scrum" } });
  assert.equal(status, 201);
  const p = json.data;
  assert.equal(p.status, "planning");
  assert.equal(p.description, "");
  assert.equal(p.ownerId, aliceId);
  assert.deepEqual(p.memberIds, []);
  assert.match(p.id, /^[a-f0-9]{24}$/);
  assert.ok(!Number.isNaN(Date.parse(p.createdAt)) && !Number.isNaN(Date.parse(p.updatedAt)));
  assert.ok(!("_id" in p) && !("__v" in p));
  projectId = p.id;
});

test("projects: all seven methodologies are accepted; invalid gives field errors", { skip }, async () => {
  const { METHODOLOGIES } = require("../src/config/constants");
  for (const methodology of METHODOLOGIES.filter((m) => m !== "agile_scrum")) {
    const r = await api("/projects", { method: "POST", token: aliceToken, body: { name: `P ${methodology}`, methodology } });
    assert.equal(r.status, 201, methodology);
  }
  const bad = await api("/projects", { method: "POST", token: aliceToken, body: { name: "x", methodology: "kanban" } });
  assert.equal(bad.status, 422);
  assert.ok(bad.json.error.details.name && bad.json.error.details.methodology);
});

test("projects: pagination and status filter", { skip }, async () => {
  const page1 = await api("/projects?page=1&pageSize=3", { token: aliceToken });
  assert.equal(page1.status, 200);
  assert.equal(page1.json.data.items.length, 3);
  assert.equal(page1.json.data.total, 7);
  assert.equal(page1.json.data.page, 1);
  assert.equal(page1.json.data.pageSize, 3);
  const page3 = await api("/projects?page=3&pageSize=3", { token: aliceToken });
  assert.equal(page3.json.data.items.length, 1);
  const patched = await api(`/projects/${projectId}`, { method: "PATCH", token: aliceToken, body: { status: "active", name: "Alpha 2", currentPhase: "ignored" } });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.data.status, "active");
  assert.equal(patched.json.data.name, "Alpha 2");
  assert.ok(!("currentPhase" in patched.json.data));
  const active = await api("/projects?status=active", { token: aliceToken });
  assert.equal(active.json.data.total, 1);
  assert.equal((await api("/projects?status=bogus", { token: aliceToken })).status, 422);
});

test("isolation: another user cannot list, read, update or delete Alice's project", { skip }, async () => {
  const list = await api("/projects", { token: bobToken });
  assert.equal(list.json.data.total, 0);
  assert.equal((await api(`/projects/${projectId}`, { token: bobToken })).status, 403);
  const patch = await api(`/projects/${projectId}`, { method: "PATCH", token: bobToken, body: { name: "Hacked" } });
  assert.equal(patch.status, 403);
  assert.equal((await api(`/projects/${projectId}`, { method: "DELETE", token: bobToken })).status, 403);
  const still = await api(`/projects/${projectId}`, { token: aliceToken });
  assert.equal(still.json.data.name, "Alpha 2");
});

test("members get read access but cannot modify or delete", { skip }, async () => {
  const Project = require("../src/models/Project");
  const bobId = (await api("/auth/me", { token: bobToken })).json.data.id;
  await Project.updateOne({ _id: projectId }, { $push: { memberIds: bobId } });
  assert.equal((await api(`/projects/${projectId}`, { token: bobToken })).status, 200);
  assert.equal((await api("/projects", { token: bobToken })).json.data.total, 1);
  assert.equal((await api(`/projects/${projectId}`, { method: "PATCH", token: bobToken, body: { name: "No" } })).status, 403);
  assert.equal((await api(`/projects/${projectId}`, { method: "DELETE", token: bobToken })).status, 403);
  await Project.updateOne({ _id: projectId }, { $pull: { memberIds: bobId } });
});

test("admin (set directly in the DB) can access any project", { skip }, async () => {
  const admin = await api("/auth/register", { method: "POST", body: { name: "Admin Test", email: "admin@example.com", password: "Passw0rdAdmin" } });
  assert.equal(admin.json.data.user.role, "developer"); // cannot self-promote
  await User.updateOne({ email: "admin@example.com" }, { role: "admin" });
  assert.equal((await api(`/projects/${projectId}`, { token: admin.json.data.token })).status, 200);
});

test("invalid and missing ids give 404", { skip }, async () => {
  assert.equal((await api("/projects/not-an-id", { token: aliceToken })).status, 404);
  assert.equal((await api("/projects/507f1f77bcf86cd799439011", { token: aliceToken })).status, 404);
  assert.equal((await api("/projects/507f1f77bcf86cd799439011", { method: "DELETE", token: aliceToken })).status, 404);
});

test("dashboard: real stats, empty approvals/activity, shape matches DashboardData", { skip }, async () => {
  const { status, json } = await api("/dashboard", { token: aliceToken });
  assert.equal(status, 200);
  const d = json.data;
  assert.equal(d.projects.length, 5);
  assert.deepEqual(d.approvals, []);
  assert.deepEqual(d.activity, []);
  assert.equal(d.stats.totalProjects, 7);
  assert.equal(d.stats.activeProjects, 1);
  assert.equal(d.stats.byStatus.planning, 6);
  assert.equal(d.stats.byStatus.on_hold, 0);
  assert.equal(Object.keys(d.stats.byMethodology).length, 7);
  assert.equal(d.stats.methodologiesInUse.length, 7);
  const bobDash = (await api("/dashboard", { token: bobToken })).json.data;
  assert.equal(bobDash.stats.totalProjects, 0);
  assert.deepEqual(bobDash.projects, []);
});

test("delete: owner deletes; project is gone", { skip }, async () => {
  const del = await api(`/projects/${projectId}`, { method: "DELETE", token: aliceToken });
  assert.equal(del.status, 200);
  assert.deepEqual(del.json.data, { id: projectId });
  assert.equal((await api(`/projects/${projectId}`, { token: aliceToken })).status, 404);
});
