// Phase 5B.1 tests: pure diff logic + HTTP API (real Express app/auth/authorization; in-memory storage; no MongoDB/network).
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/app");
const repositories = require("../src/services/agents/repositories");
const { diffContent } = require("../src/services/agents/requirements/requirements.compare");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { installStubs, makeUser, makeProject, tokenFor } = require("./helpers/fixtures");

const fr = (id, title, extra = {}) => ({ id, title, description: `${title} desc`, priority: "must", ...extra });
const content = (frs, extra = {}) => ({ summary: "s", functionalRequirements: frs, userStories: [], ...extra });

test("diffContent detects added, removed, modified and unchanged items with previous/updated values", () => {
  const v1 = content([fr("FR-001", "Login"), fr("FR-002", "Reminders"), fr("FR-003", "Billing")], {
    risks: [{ id: "RK-001", description: "r", likelihood: "low", impact: "low", relatedIds: ["FR-001", "FR-002"] }],
  });
  const v2 = content([fr("FR-001", "Login"), fr("FR-002", "Reminders", { priority: "should", rationale: "new" }), fr("FR-004", "Export")], {
    risks: [{ id: "RK-001", description: "r", likelihood: "low", impact: "low", relatedIds: ["FR-002", "FR-001"] }], // same set, other order
  });
  const d = diffContent(v1, v2);
  assert.deepEqual(d.summary, { added: 1, removed: 1, modified: 1, unchanged: 2 });
  assert.deepEqual(d.added.map((x) => x.id), ["FR-004"]);
  assert.equal(d.added[0].item.title, "Export");
  assert.deepEqual(d.removed.map((x) => x.id), ["FR-003"]);
  assert.deepEqual(d.unchanged.map((x) => x.id), ["FR-001", "RK-001"]);
  assert.deepEqual(d.modified[0], {
    id: "FR-002", section: "functionalRequirements",
    changes: [{ field: "priority", previous: "must", updated: "should" }, { field: "rationale", previous: null, updated: "new" }],
  });
});

test("diffContent is deterministic and handles identical / empty content", () => {
  const a = content([fr("FR-010", "B"), fr("FR-002", "A")]);
  assert.deepEqual(diffContent(a, a), diffContent(JSON.parse(JSON.stringify(a)), a));
  assert.deepEqual(diffContent(a, a).unchanged.map((x) => x.id), ["FR-002", "FR-010"]);
  assert.deepEqual(diffContent({}, {}).summary, { added: 0, removed: 0, modified: 0, unchanged: 0 });
});

// ---- API
const owner = makeUser("Owner");
const member = makeUser("Member");
const stranger = makeUser("Stranger");
const admin = makeUser("Admin", "admin");
let project, other, mem, server, base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

const seed = (p, version, c) => mem.requirements.insert({ projectId: p._id, version, status: "draft", source: "user_edit", content: c, counters: {}, contentHash: `h${version}` });
beforeEach(async () => {
  mem = createMemoryRepos();
  repositories.__use(mem);
  project = makeProject(owner, { memberIds: [member._id] });
  other = makeProject(stranger);
  installStubs({ users: [owner, member, stranger, admin], projects: [project, other] });
  await seed(project, 1, content([fr("FR-001", "Login"), fr("FR-002", "Old")]));
  await seed(project, 2, content([fr("FR-001", "Login v2"), fr("FR-003", "New")]));
  await seed(other, 1, content([fr("FR-001", "Other project")]));
});

async function get(path, user) {
  const res = await fetch(base + path, { headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {} });
  return { status: res.status, json: await res.json() };
}
const url = (p, q) => `/projects/${p._id}/requirements/compare${q}`;

test("GET compare returns the diff between two versions of the project", async () => {
  const r = await get(url(project, "?from=1&to=2"), owner);
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.projectId, String(project._id));
  assert.equal(d.from.version, 1);
  assert.equal(d.to.version, 2);
  assert.deepEqual(d.summary, { added: 1, removed: 1, modified: 1, unchanged: 0 });
  assert.equal(d.added[0].id, "FR-003");
  assert.equal(d.removed[0].id, "FR-002");
  assert.deepEqual(d.modified[0].changes.find((c) => c.field === "title"), { field: "title", previous: "Login", updated: "Login v2" });
});

test("compare requires authentication and project access (members and admins may read)", async () => {
  assert.equal((await get(url(project, "?from=1&to=2"))).status, 401);
  assert.equal((await get(url(project, "?from=1&to=2"), stranger)).status, 403);
  assert.equal((await get(url(project, "?from=1&to=2"), member)).status, 200);
  assert.equal((await get(url(project, "?from=1&to=2"), admin)).status, 200);
});

test("compare validates parameters and never reads versions of another project", async () => {
  assert.equal((await get(url(project, ""), owner)).status, 422);
  assert.equal((await get(url(project, "?from=abc&to=2"), owner)).status, 422);
  assert.equal((await get(url(project, "?from=0&to=2"), owner)).status, 422);
  assert.equal((await get(url(project, "?from=1&to=9"), owner)).status, 404);
  // the other project's v1 is not reachable through this project, and vice versa
  assert.equal((await get(url(other, "?from=1&to=2"), stranger)).status, 404);
  const same = await get(url(project, "?from=1&to=1"), owner);
  assert.equal(same.json.data.summary.modified, 0);
  assert.equal((await get(`/projects/${"0".repeat(24)}/requirements/compare?from=1&to=2`, owner)).status, 404);
});
