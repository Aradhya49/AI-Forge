// Phase 7B.1 tests: security analysis view (real Express app/auth; in-memory repos; no MongoDB/network; nothing executed).
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "offline-test-secret-offline-test-secret-0123456789";
process.env.FRONTEND_URL = "http://localhost:3000";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/app");
const repositories = require("../src/services/agents/repositories");
const store = require("../src/services/traceability/trace.store");
const { createMemoryRepos } = require("./helpers/memory-repos");
const { createMemoryTraceStore } = require("./helpers/memory-trace-store");
const { installStubs, makeUser, makeProject, tokenFor } = require("./helpers/fixtures");
const { staticChecks, redact } = require("../src/services/security/security.service");

const owner = makeUser("Owner"), member = makeUser("Member"), stranger = makeUser("Stranger");
let project, other, server, base, pid, repos;
before(async () => { server = createApp().listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => server.close());
beforeEach(() => {
  repos = createMemoryRepos(); repositories.__use(repos); store.__use(createMemoryTraceStore());
  project = makeProject(owner, { memberIds: [member._id] }); other = makeProject(stranger); pid = String(project._id);
  installStubs({ users: [owner, member, stranger], projects: [project, other] });
});
async function http(path, { user = owner } = {}) {
  const res = await fetch(base + path, { headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {} });
  return { status: res.status, json: await res.json() };
}
const addArt = (type, version, content, extra = {}) => repos.artifacts.insert({ projectId: pid, type, version, status: "approved", content, contentHash: "h" + type + version, references: [], links: [], ...extra });
const url = () => `/projects/${pid}/security`;

const SECRET = "SuperSecretValue123";
const code = (files) => ({ summary: "s", files });
const finding = (o = {}) => ({ id: "SEC-001", title: "Weak auth", severity: "high", category: "auth", description: "d", affected: [{ kind: "file", ref: "src/auth.js", referenceExists: true }, { kind: "requirement", ref: "FR-1", referenceExists: null }], evidence: `password = "${SECRET}"`, remediation: "Use bcrypt", cwe: "CWE-798", confidence: "medium", status: "open", ...o });
const sec = (findings) => ({ summary: "ai summary", findings });

test("empty project: missing analysis warnings, no fabricated results", async () => {
  const r = await http(url());
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.equal(d.latest, null); assert.equal(d.aiFindings.length, 0); assert.equal(d.staticChecks.ran, false);
  assert.equal(d.externalScannersExecuted, false); assert.equal(d.verifiedVulnerabilities.count, 0);
  const codes = d.warnings.map((w) => w.code);
  for (const c of ["security_analysis_missing", "source_code_missing", "architecture_missing"]) assert.ok(codes.includes(c), c);
});

test("AI findings are labelled, redacted, counted and linked to files/requirements", async () => {
  await addArt("source_code", 1, code([{ path: "src/auth.js", content: "x = 1", requirementIds: ["FR-2"], componentIds: [] }]));
  await addArt("security_report", 1, sec([finding(), finding({ id: "SEC-002", severity: "low", title: "t2", evidence: "" })]));
  const d = (await http(url())).json.data;
  assert.equal(d.latest.version, 1); assert.equal(d.approvedVersion, 1);
  assert.equal(d.summary.aiFindings.total, 2); assert.equal(d.summary.aiFindings.bySeverity.high, 1); assert.equal(d.summary.aiFindings.bySeverity.low, 1);
  const f = d.aiFindings[0];
  assert.equal(f.origin, "ai_analysis"); assert.equal(f.verified, false); assert.equal(f.verification, "ai_analysis_unverified");
  assert.deepEqual(f.affectedFiles, ["src/auth.js"]); assert.deepEqual(f.requirementIds.sort(), ["FR-1", "FR-2"]);
  assert.ok(!JSON.stringify(d).includes(SECRET)); assert.match(f.evidence, /REDACTED/);
  assert.equal(f.remediation, "Use bcrypt");
});

test("deterministic checks find credentials, weak storage, config and injection; values redacted; nothing executed", () => {
  const src = [
    `const password = "${SECRET}";`,
    `const user = await User.findOne({ password: req.body.password });`,
    `const h = crypto.createHash("md5").update(p);`,
    `app.use(cors({ origin: "*" }));`,
    `db.query("SELECT * FROM users WHERE id = " + req.params.id);`,
    `exec(\`ls \${req.query.dir}\`);`,
    `const ok = process.env.API_KEY || "";`,
    `const t = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";`,
    `process.exit(99); // would be caught if executed`,
  ].join("\n");
  const f = staticChecks([{ path: "src/a.js", content: src, requirementIds: ["FR-1"] }, { path: "node_modules/x.js", content: `password = "${SECRET}"` }]);
  const ids = f.map((x) => x.ruleId);
  for (const id of ["SC-HARDCODED-SECRET", "SC-PLAINTEXT-PASSWORD", "SC-WEAK-HASH", "SC-CORS-WILDCARD", "SC-SQL-CONCAT", "SC-CMD-INJECTION", "SC-KNOWN-TOKEN"]) assert.ok(ids.includes(id), id);
  assert.ok(!f.some((x) => x.line === 7), "env lookup is not a hardcoded secret");
  assert.ok(!f.some((x) => x.file.includes("node_modules")));
  assert.ok(f.every((x) => x.origin === "static_check" && x.verified === false));
  assert.ok(!JSON.stringify(f).includes(SECRET) && !JSON.stringify(f).includes("ghp_abcdef"));
  assert.deepEqual(f.find((x) => x.ruleId === "SC-WEAK-HASH").requirementIds, ["FR-1"]);
  assert.equal(redact("postgres://u:hunter2pw@h/db"), "postgres://u:[REDACTED]@h/db");
});

test("static findings are served separately from AI findings and counted", async () => {
  await addArt("source_code", 1, code([{ path: "src/c.js", content: `const apiKey = "${SECRET}";\nconst safe = 1;` }]));
  const d = (await http(url())).json.data;
  assert.equal(d.staticChecks.ran, true); assert.equal(d.staticChecks.filesScanned, 1);
  assert.equal(d.summary.staticFindings.total, 1); assert.equal(d.summary.staticFindings.bySeverity.high, 1);
  assert.equal(d.staticChecks.findings[0].file, "src/c.js"); assert.equal(d.staticChecks.findings[0].line, 1);
  assert.equal(d.aiFindings.length, 0); assert.equal(d.summary.verified.total, 0);
  assert.ok(!JSON.stringify(d).includes(SECRET));
  assert.ok(d.warnings.some((w) => w.code === "security_analysis_missing"));
});

test("stale security artifact and unapproved warnings", async () => {
  await addArt("security_report", 1, sec([]), { status: "draft", references: [{ kind: "artifact", artifactType: "source_code", artifactId: "x", version: 1, itemIds: [] }] });
  await addArt("source_code", 2, code([]));
  const d = (await http(url())).json.data;
  assert.equal(d.stale.isStale, true); assert.equal(d.stale.reasons[0].artifactType, "source_code"); assert.equal(d.stale.reasons[0].currentVersion, 2);
  const codes = d.warnings.map((w) => w.code);
  assert.ok(codes.includes("security_analysis_stale")); assert.ok(codes.includes("security_analysis_unapproved"));
  assert.equal(d.approvedVersion, null);
});

test("auth, project isolation and existing Testing route preserved", async () => {
  assert.equal((await http(url(), { user: null })).status, 401);
  assert.equal((await http(url(), { user: stranger })).status, 403);
  assert.equal((await http(`/projects/${other._id}/security`)).status, 403);
  assert.equal((await http(url(), { user: member })).status, 200);
  assert.equal((await http(`/projects/${pid}/testing`)).status, 200);
});
