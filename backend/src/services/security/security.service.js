/**
 * Phase 7B.1 - read-only, project-scoped Security Analysis view.
 * Three clearly separated finding origins:
 *  - "ai_analysis": stored Security Agent findings (unverified AI opinion).
 *  - "static_check": deterministic regex checks over stored source text (pattern matches, NOT confirmed vulnerabilities).
 *  - verified vulnerabilities: none. No scanner/SAST/dependency/dynamic tool is run and no code is executed.
 * Sensitive values are redacted from all evidence.
 */
const repos = require("../agents/repositories");
const { loadReadable } = require("../project.service");
const { toArtifactSummaryDTO } = require("../agents/specialized/artifact.serializers");

const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const DISCLOSURE = "AI findings are unverified model opinions. Static checks are simple pattern matches over stored source text and may be false positives or miss issues. No external security scanner was executed, no generated code was run, and no vulnerability has been verified.";

/** Redact anything that looks like a secret value from free text. */
function redact(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)/g, "$1[REDACTED]$2")
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abp]-[A-Za-z0-9-]{10,})/g, "[REDACTED]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/=-]{12,}/gi, "$1[REDACTED]")
    .replace(/(\b[\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|credential)[\w.-]*["']?\s*[:=]\s*)(["'`])[^"'`\n]+\2/gi, "$1$2[REDACTED]$2")
    .replace(/(:\/\/[^\s:\/@]+:)[^\s@\/]+(@)/g, "$1[REDACTED]$2");
}

const RULES = [
  { id: "SC-HARDCODED-SECRET", category: "hardcoded_credentials", severity: "high", cwe: "CWE-798", title: "Possible hardcoded credential or secret",
    test: (l) => /\b[\w.-]*(password|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key)[\w.-]*["']?\s*[:=]\s*["'`][^"'`\s]{6,}["'`]/i.test(l) && !/process\.env|os\.environ|getenv|config\.|example|changeme|your[_-]|<.*>|\$\{/i.test(l) && !/^\s*(\/\/|#|\*)/.test(l),
    fix: "Move secrets to environment variables or a secret manager and rotate any value that was committed." },
  { id: "SC-KNOWN-TOKEN", category: "hardcoded_credentials", severity: "high", cwe: "CWE-798", title: "Token or key in a recognised format",
    test: (l) => /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})/.test(l) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(l),
    fix: "Remove the value from source, rotate it, and load it from a secret store." },
  { id: "SC-PLAINTEXT-PASSWORD", category: "insecure_password_storage", severity: "high", cwe: "CWE-256", title: "Password possibly stored or compared in plaintext",
    test: (l) => /(password\s*[:=]\s*(req\.body|request\.(json|form)|body)\.?[\w.[\]'"]*password|\.password\s*(===?|!==?)\s*[\w.]*password|where\s*\(?\s*\{?[^}]*password\s*:\s*(req\.body|password))/i.test(l) && !/hash|bcrypt|argon|scrypt/i.test(l),
    fix: "Hash passwords with bcrypt, argon2 or scrypt and compare using the library's verify function." },
  { id: "SC-WEAK-HASH", category: "insecure_password_storage", severity: "medium", cwe: "CWE-328", title: "Weak hash algorithm (MD5/SHA-1)",
    test: (l) => /(createHash\(\s*["'](md5|sha1)["']|hashlib\.(md5|sha1)\(|\bMD5\(|\bSHA1\()/i.test(l),
    fix: "Use bcrypt/argon2/scrypt for passwords and SHA-256 or stronger for integrity." },
  { id: "SC-CORS-WILDCARD", category: "unsafe_configuration", severity: "medium", cwe: "CWE-942", title: "Wildcard CORS origin",
    test: (l) => /(origin\s*:\s*["']\*["']|Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*["']|allow_origins\s*=\s*\[\s*["']\*["'])/i.test(l) || /\bcors\(\s*\)/.test(l),
    fix: "Restrict allowed origins to known frontends." },
  { id: "SC-DEBUG-ENABLED", category: "unsafe_configuration", severity: "medium", cwe: "CWE-489", title: "Debug mode enabled",
    test: (l) => /\b(DEBUG\s*=\s*True|debug\s*:\s*true|app\.run\([^)]*debug\s*=\s*True)/.test(l),
    fix: "Disable debug mode outside local development." },
  { id: "SC-TLS-DISABLED", category: "unsafe_configuration", severity: "high", cwe: "CWE-295", title: "TLS certificate verification disabled",
    test: (l) => /(rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0)/.test(l),
    fix: "Keep certificate verification enabled; trust a proper CA instead." },
  { id: "SC-SQL-CONCAT", category: "injection", severity: "high", cwe: "CWE-89", title: "SQL built with string concatenation or interpolation",
    test: (l) => /(select\s+.+\s+from|insert\s+into|update\s+\w+\s+set|delete\s+from)/i.test(l) && (/["'`]\s*\+\s*\w/.test(l) || /\$\{[^}]+\}/.test(l) || /%s.*%\s*\(/.test(l) || /\bf["'].*\{[^}]+\}/.test(l)),
    fix: "Use parameterized queries / prepared statements." },
  { id: "SC-CMD-INJECTION", category: "injection", severity: "high", cwe: "CWE-78", title: "Shell command built from dynamic input",
    test: (l) => /\b(exec|execSync|spawn)\(\s*[`"'].*(\$\{|["']\s*\+)/.test(l) || /os\.system\(.*(\+|%|format|f["'])/.test(l) || /subprocess\.\w+\(.*shell\s*=\s*True/.test(l),
    fix: "Avoid the shell; pass arguments as an array and validate input." },
  { id: "SC-EVAL", category: "injection", severity: "high", cwe: "CWE-95", title: "Dynamic code evaluation",
    test: (l) => /(^|[^.\w])eval\s*\(\s*[^)'"\s]/.test(l) || /new Function\(/.test(l),
    fix: "Remove eval/new Function; parse data with a safe parser." },
  { id: "SC-NOSQL-INJECTION", category: "injection", severity: "medium", cwe: "CWE-943", title: "Request body passed directly into a database query",
    test: (l) => /\.(find|findOne|updateOne|deleteOne|findOneAndUpdate)\(\s*req\.(body|query)\s*[,)]/.test(l),
    fix: "Whitelist and validate fields; cast values to expected types." },
];
const RULE_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));

const SKIP_PATH = /(^|\/)(node_modules|dist|build|\.git)\/|\.(png|jpg|jpeg|gif|svg|ico|lock|md)$/i;
const TEST_PATH = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[a-z]+$/i;

/** Pure, deterministic. Never executes content. */
function staticChecks(files = []) {
  const out = [];
  for (const f of files) {
    if (!f || typeof f.path !== "string" || typeof f.content !== "string" || SKIP_PATH.test(f.path)) continue;
    const isTest = TEST_PATH.test(f.path);
    f.content.split("\n").forEach((line, i) => {
      if (line.length > 600) return;
      for (const r of RULES) {
        if (!r.test(line)) continue;
        out.push({
          ruleId: r.id, category: r.category, severity: isTest && r.severity === "high" ? "low" : r.severity, cwe: r.cwe, title: r.title,
          file: f.path, line: i + 1, evidence: redact(line.trim()).slice(0, 200), remediation: r.fix,
          requirementIds: f.requirementIds || [], componentIds: f.componentIds || [],
          origin: "static_check", verification: "pattern_match_unverified", verified: false,
          ...(isTest ? { note: "Located in a test file; severity reduced." } : {}),
        });
      }
    });
  }
  const seen = new Set();
  const deduped = out.filter((x) => { const k = `${x.ruleId}|${x.file}|${x.line}`; if (seen.has(k)) return false; seen.add(k); return true; });
  deduped.forEach((x, i) => { x.id = `SC-${String(i + 1).padStart(3, "0")}`; });
  const order = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));
  return deduped.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line).slice(0, 200);
}

function toAiFinding(f, filesByPath) {
  const affected = (f.affected || []).map((a) => ({ kind: a.kind, ref: redact(a.ref), referenceExists: a.referenceExists ?? null }));
  const affectedFiles = affected.filter((a) => a.kind === "file").map((a) => a.ref);
  const reqs = new Set(affected.filter((a) => a.kind === "requirement").map((a) => a.ref));
  for (const p of affectedFiles) for (const r of filesByPath.get(p)?.requirementIds || []) reqs.add(r);
  return {
    id: f.id, title: redact(f.title), severity: SEVERITIES.includes(f.severity) ? f.severity : "medium", category: f.category || "uncategorized",
    description: redact(f.description || ""), affected, affectedFiles, requirementIds: [...reqs],
    evidence: redact(f.evidence || ""), remediation: redact(f.remediation || ""), cwe: f.cwe || "", confidence: f.confidence || "medium", status: f.status || "open",
    origin: "ai_analysis", verification: "ai_analysis_unverified", verified: false,
  };
}

const countBy = (arr) => { const o = Object.fromEntries(SEVERITIES.map((s) => [s, 0])); for (const x of arr) o[x.severity] = (o[x.severity] || 0) + 1; return o; };

async function stalenessOf(pid, art) {
  if (!art) return [];
  const [approved, latestSrc] = await Promise.all([repos.artifacts.approvedPerType(pid), repos.artifacts.latest(pid, "source_code")]);
  const cur = Object.fromEntries(approved.map((d) => [d.type, d.version]));
  const reqApproved = await repos.requirements.latestApproved(pid);
  if (reqApproved) cur.requirements = reqApproved.version;
  if (latestSrc) cur.source_code = Math.max(cur.source_code || 0, latestSrc.version);
  const reasons = (art.references || []).filter((r) => cur[r.artifactType] && cur[r.artifactType] > r.version).map((r) => ({ artifactType: r.artifactType, usedVersion: r.version, currentVersion: cur[r.artifactType] }));
  // Source code newer than the security artifact even when it was never referenced.
  if (latestSrc && latestSrc.createdAt && art.createdAt && new Date(latestSrc.createdAt) > new Date(art.createdAt) && !reasons.some((r) => r.artifactType === "source_code"))
    reasons.push({ artifactType: "source_code", usedVersion: null, currentVersion: latestSrc.version });
  return reasons;
}

async function analyze(user, projectId) {
  const project = await loadReadable(projectId, user);
  const pid = project._id;
  const [latest, approved, versions, code, arch] = await Promise.all([
    repos.artifacts.latest(pid, "security_report"), repos.artifacts.latestApproved(pid, "security_report"), repos.artifacts.listSummaries(pid, "security_report"),
    repos.artifacts.latest(pid, "source_code"), repos.artifacts.latest(pid, "architecture"),
  ]);
  const files = Array.isArray(code?.content?.files) ? code.content.files : [];
  const filesByPath = new Map(files.map((f) => [f.path, f]));
  const aiFindings = (latest?.content?.findings || []).map((f) => toAiFinding(f, filesByPath));
  const staticFindings = staticChecks(files);
  const stale = await stalenessOf(pid, latest);

  const warnings = [];
  if (!latest) warnings.push({ code: "security_analysis_missing", message: "No security analysis exists. Run the Security Agent." });
  else if (!approved) warnings.push({ code: "security_analysis_unapproved", message: "The latest security analysis has not been approved." });
  if (!code) warnings.push({ code: "source_code_missing", message: "No source code artifact exists; deterministic checks could not run." });
  if (!arch) warnings.push({ code: "architecture_missing", message: "No architecture artifact exists." });
  if (stale.length) warnings.push({ code: "security_analysis_stale", message: "Upstream artifacts changed after the security analysis was generated." });

  return {
    projectId: String(pid),
    latest: latest ? { ...toArtifactSummaryDTO(latest), counts: { findings: aiFindings.length } } : null,
    approvedVersion: approved ? approved.version : null,
    versions: versions.map(toArtifactSummaryDTO),
    aiSummary: latest?.content?.summary ? redact(latest.content.summary) : null,
    aiFindings,
    staticChecks: { ran: !!code, sourceCodeVersion: code ? code.version : null, filesScanned: files.length, rules: RULES.map((r) => r.id), findings: staticFindings },
    verifiedVulnerabilities: { count: 0, findings: [], note: "None. No vulnerability has been verified by AI-Forge." },
    summary: {
      aiFindings: { total: aiFindings.length, bySeverity: countBy(aiFindings) },
      staticFindings: { total: staticFindings.length, bySeverity: countBy(staticFindings) },
      verified: { total: 0 },
    },
    externalScannersExecuted: false,
    disclosure: DISCLOSURE,
    stale: { isStale: stale.length > 0, reasons: stale },
    warnings,
  };
}

module.exports = { analyze, staticChecks, redact, RULE_BY_ID };
