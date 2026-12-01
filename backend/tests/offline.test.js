// Tests that need NO database: routing, envelopes, validation, auth middleware, CORS, security headers.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { createApp } = require("../src/app");
const { METHODOLOGIES } = require("../src/config/constants");
const v = require("../src/utils/validators");

let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

const call = (path, { method = "GET", body, headers = {} } = {}) =>
  fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });

test("GET /health returns the success envelope", async () => {
  const res = await call("/health");
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.success, true);
  assert.equal(json.data.status, "ok");
});

test("unknown route returns NOT_FOUND envelope", async () => {
  const res = await call("/nope");
  assert.equal(res.status, 404);
  const json = await res.json();
  assert.equal(json.success, false);
  assert.equal(json.error.code, "NOT_FOUND");
});

test("protected endpoints reject missing, malformed, wrongly-signed, expired and alg=none tokens", async () => {
  const valid = "507f1f77bcf86cd799439011";
  const tokens = {
    none: undefined,
    garbage: "Bearer not.a.jwt",
    wrongSecret: "Bearer " + jwt.sign({ sub: valid }, "x".repeat(40)),
    expired: "Bearer " + jwt.sign({ sub: valid }, process.env.JWT_SECRET, { expiresIn: -10 }),
    algNone: "Bearer " + jwt.sign({ sub: valid }, "", { algorithm: "none" }),
    wrongScheme: "Basic abc",
  };
  for (const [name, header] of Object.entries(tokens)) {
    for (const path of ["/auth/me", "/projects", "/dashboard"]) {
      const res = await call(path, { headers: header ? { Authorization: header } : {} });
      assert.equal(res.status, 401, `${name} ${path}`);
      assert.equal((await res.json()).error.code, "UNAUTHORIZED", `${name} ${path}`);
    }
  }
});

test("project write endpoints require auth", async () => {
  assert.equal((await call("/projects", { method: "POST", body: {} })).status, 401);
  assert.equal((await call("/projects/507f1f77bcf86cd799439011", { method: "PATCH", body: {} })).status, 401);
  assert.equal((await call("/projects/507f1f77bcf86cd799439011", { method: "DELETE" })).status, 401);
});

test("register: invalid input gives 422 with field details", async () => {
  const res = await call("/auth/register", { method: "POST", body: { name: "A", email: "bad", password: "short" } });
  assert.equal(res.status, 422);
  const { success, error } = await res.json();
  assert.equal(success, false);
  assert.equal(error.code, "VALIDATION_ERROR");
  assert.ok(error.details.name && error.details.email && error.details.password);
  assert.ok(Array.isArray(error.details.email));
});

test("register: password needs a letter and a number", async () => {
  const noNumber = await (await call("/auth/register", { method: "POST", body: { name: "Ann", email: "a@b.co", password: "abcdefghij" } })).json();
  assert.match(noNumber.error.details.password.join(" "), /number/);
  const noLetter = await (await call("/auth/register", { method: "POST", body: { name: "Ann", email: "a@b.co", password: "1234567890" } })).json();
  assert.match(noLetter.error.details.password.join(" "), /letter/);
});

test("login and forgot-password validate input", async () => {
  assert.equal((await call("/auth/login", { method: "POST", body: {} })).status, 422);
  assert.equal((await call("/auth/forgot-password", { method: "POST", body: { email: "nope" } })).status, 422);
});

test("malformed JSON gives 400 VALIDATION_ERROR envelope", async () => {
  const res = await call("/auth/login", { method: "POST", body: "{bad json" });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
});

test("CORS: allows the frontend origin and Authorization/Content-Type, refuses others", async () => {
  const ok = await fetch(base + "/projects", {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:3000",
      "Access-Control-Request-Method": "PATCH",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:3000");
  assert.match(ok.headers.get("access-control-allow-headers").toLowerCase(), /authorization/);
  assert.match(ok.headers.get("access-control-allow-headers").toLowerCase(), /content-type/);
  assert.match(ok.headers.get("access-control-allow-methods"), /PATCH/);
  assert.match(ok.headers.get("access-control-allow-methods"), /DELETE/);

  const bad = await fetch(base + "/health", { headers: { Origin: "http://evil.example" } });
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
});

test("Helmet headers are set and X-Powered-By is removed", async () => {
  const res = await call("/health");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-powered-by"), null);
});

test("validators accept all seven methodologies and reject unknown ones", () => {
  assert.equal(METHODOLOGIES.length, 7);
  for (const methodology of METHODOLOGIES) {
    assert.equal(v.validateCreateProject({ name: "Proj", methodology }).methodology, methodology);
  }
  assert.throws(() => v.validateCreateProject({ name: "Proj", methodology: "kanban" }), /check the highlighted/);
});

test("validators: update needs a known field; status and pagination are checked", () => {
  assert.throws(() => v.validateUpdateProject({}));
  assert.throws(() => v.validateUpdateProject({ status: "deleted" }));
  assert.deepEqual(v.validateUpdateProject({ status: "active", role: "admin" }), { status: "active" });
  assert.deepEqual(v.validateListQuery({}), { page: 1, pageSize: 20, status: undefined });
  assert.throws(() => v.validateListQuery({ page: "0" }));
  assert.throws(() => v.validateListQuery({ pageSize: "101" }));
  assert.throws(() => v.validateListQuery({ status: "bogus" }));
});

test("register validator ignores a client-supplied role", () => {
  const out = v.validateRegister({ name: "Ann", email: "ANN@Example.com ", password: "abcdefg1", role: "admin" });
  assert.deepEqual(out, { name: "Ann", email: "ann@example.com", password: "abcdefg1" });
});

test("invalid ObjectId in the route is NOT_FOUND (checked before any DB call)", () => {
  assert.throws(() => v.parseObjectId("not-an-id"), (e) => e.status === 404);
  assert.equal(v.parseObjectId("507f1f77bcf86cd799439011"), "507f1f77bcf86cd799439011");
});

test("serializers expose only allow-listed fields (no secrets, no _id/__v)", () => {
  const { toUserDTO, toProjectDTO } = require("../src/utils/serializers");
  const oid = "507f1f77bcf86cd799439011";
  const now = new Date("2026-01-01T00:00:00Z");
  const user = toUserDTO({ _id: oid, name: "A", email: "a@b.co", role: "developer", passwordHash: "secret", passwordResetTokenHash: "x", createdAt: now, updatedAt: now, __v: 0 });
  assert.deepEqual(Object.keys(user).sort(), ["createdAt", "email", "id", "name", "role", "updatedAt"]);
  assert.equal(user.createdAt, "2026-01-01T00:00:00.000Z");
  const project = toProjectDTO({ _id: oid, name: "P", methodology: "hybrid", status: "planning", ownerId: oid, memberIds: [oid], createdAt: now, updatedAt: now, __v: 0 });
  assert.deepEqual(project.memberIds, [oid]);
  assert.ok(!("currentPhase" in project) && !("_id" in project) && !("__v" in project));
});

test("mongoose schemas: enums enforced, secret fields not selected by default", () => {
  const Project = require("../src/models/Project");
  const User = require("../src/models/User");
  const bad = new Project({ name: "P", methodology: "kanban", status: "nope", ownerId: "507f1f77bcf86cd799439011" });
  const err = bad.validateSync();
  assert.ok(err.errors.methodology && err.errors.status);
  assert.equal(new User({ name: "Ann", email: "A@B.co", passwordHash: "h" }).role, "developer");
  assert.equal(User.schema.path("passwordHash").options.select, false);
  assert.equal(User.schema.path("passwordResetTokenHash").options.select, false);
  assert.ok(User.schema.indexes().some(([f, o]) => f.email === 1 && o.unique));
});
