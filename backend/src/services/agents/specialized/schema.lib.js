/**
 * Small validation toolkit shared by the Phase 3B agent schemas. Every helper records problems in `c.errors`
 * (human-readable, fed back to the model for one repair attempt, or shown to a person editing an artifact)
 * and returns a normalised value, so a schema reads top to bottom without throwing.
 */
const MAX_ERRORS = 25;

class Check {
  constructor() {
    this.errors = [];
  }
  err(path, msg) {
    if (this.errors.length < MAX_ERRORS) this.errors.push(`${path}: ${msg}`);
  }
  get ok() {
    return this.errors.length === 0;
  }
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Short prose field: trimmed; over-long text is cut (never an error), missing required text is an error. */
function str(v, c, path, { max = 2000, optional = false, fallback = "" } = {}) {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) {
    if (!optional) c.err(path, "is required");
    return fallback;
  }
  if (typeof v === "number" || typeof v === "boolean") v = String(v);
  if (typeof v !== "string") {
    c.err(path, "must be text");
    return fallback;
  }
  const t = v.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Large text such as source code: not trimmed, line endings normalised, over-long text is an error (cannot be cut safely). */
function text(v, c, path, { max = 60000, optional = false } = {}) {
  if (v === undefined || v === null || v === "") {
    if (!optional) c.err(path, "is required");
    return "";
  }
  if (typeof v !== "string") {
    c.err(path, "must be text");
    return "";
  }
  const t = v.replace(/\r\n/g, "\n");
  if (t.length > max) c.err(path, `is longer than ${max} characters`);
  return t;
}

function num(v, c, path, { min = 0, max = 1e6, optional = false, fallback = null } = {}) {
  if (v === undefined || v === null || v === "") {
    if (!optional) c.err(path, "is required");
    return fallback;
  }
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) {
    c.err(path, "must be a number");
    return fallback;
  }
  return Math.min(max, Math.max(min, n));
}

function bool(v, fallback = false) {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return fallback;
}

/** Case/space/hyphen-insensitive enum. Unknown values fall back when a fallback is given, otherwise are an error. */
function oneOf(v, c, path, values, fallback) {
  const k = typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  if (values.includes(k)) return k;
  if (fallback !== undefined) return fallback;
  c.err(path, `must be one of: ${values.join(", ")}`);
  return values[0];
}

function arr(v, c, path, item, { min = 0, max = 100 } = {}) {
  if (v === undefined || v === null) v = [];
  if (!Array.isArray(v)) {
    c.err(path, "must be a list");
    return [];
  }
  const out = [];
  v.slice(0, max).forEach((x, i) => {
    const r = item(x, `${path}[${i}]`);
    if (r !== undefined) out.push(r);
  });
  if (out.length < min) c.err(path, `needs at least ${min} item(s)`);
  return out;
}

/** List of short strings; non-text entries are skipped. */
function strs(v, { max = 20, len = 500 } = {}) {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x) => typeof x === "string" && x.trim())
    .slice(0, max)
    .map((x) => (x.trim().length > len ? `${x.trim().slice(0, len - 1)}…` : x.trim()));
}

const pad = (n) => String(n).padStart(3, "0");

/**
 * Assigns stable server ids (T-001, CMP-002, ...).
 *  ai mode:   always renumbered 1..n in order; returns map oldId -> newId so references can be rewritten.
 *  edit mode: valid unique ids are kept; missing/duplicate ones get the next free number (so edits never shift ids).
 */
function assignIds(items, prefix, mode, c, path) {
  const map = new Map();
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  if (mode === "edit") {
    const used = new Set();
    let max = 0;
    for (const it of items) {
      const m = typeof it.id === "string" && re.exec(it.id.trim());
      if (m && !used.has(it.id.trim())) {
        used.add(it.id.trim());
        max = Math.max(max, Number(m[1]));
      }
    }
    const seen = new Set();
    for (const it of items) {
      const given = typeof it.id === "string" ? it.id.trim() : "";
      if (given && re.test(given) && !seen.has(given)) {
        seen.add(given);
        it.id = given;
      } else {
        max += 1;
        it.id = `${prefix}-${pad(max)}`;
      }
      map.set(given || it.id, it.id);
      map.set(it.id, it.id);
    }
  } else {
    items.forEach((it, i) => {
      const old = typeof it.id === "string" ? it.id.trim() : "";
      it.id = `${prefix}-${pad(i + 1)}`;
      if (old) map.set(old.toUpperCase(), it.id);
      map.set(it.id, it.id);
    });
  }
  return map;
}

const lookup = (map, ref) => map.get(String(ref).trim()) || map.get(String(ref).trim().toUpperCase());

/**
 * Internal references (e.g. task dependsOn). Unknown refs are dropped from model output (ai mode) but are an error
 * when a person edits, so a typo is never silently discarded.
 */
function mapRefs(list, map, mode, c, path) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list) {
    if (typeof r !== "string" && typeof r !== "number") continue;
    const mapped = lookup(map, r);
    if (mapped) {
      if (!out.includes(mapped)) out.push(mapped);
    } else if (mode === "edit") c.err(path, `refers to unknown id "${r}"`);
  }
  return out;
}

/** References into another artifact (requirement ids, file paths): unknown values are dropped. */
function filterRefs(list, validSet, max = 30) {
  if (!Array.isArray(list) || !validSet) return [];
  const out = [];
  for (const r of list) {
    const k = typeof r === "string" ? r.trim() : "";
    if (k && validSet.has(k) && !out.includes(k)) out.push(k);
  }
  return out.slice(0, max);
}

/** Finds a dependency cycle among items {id, dependsOn[]}; returns the ids on the cycle or null. */
function findCycle(items, key = "dependsOn") {
  const deps = new Map(items.map((i) => [i.id, i[key] || []]));
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return stack.slice(stack.indexOf(id)).concat(id);
    state.set(id, 1);
    stack.push(id);
    for (const d of deps.get(id) || []) {
      const hit = deps.has(d) ? visit(d) : null;
      if (hit) return hit;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of deps.keys()) {
    const hit = visit(id);
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------- files (source code, tests, docs, devops)

const SECRET_PATTERNS = [
  /gsk_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{30,}/,
  /sk-[A-Za-z0-9]{32,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /mongodb(?:\+srv)?:\/\/[^\s:@/<${]+:(?!<|\$|\{|%|your|password|changeme|xxx|secret|example)[^\s@/]{4,}@/i,
];
const containsSecretLike = (t) => SECRET_PATTERNS.some((re) => re.test(t));

/** Returns a safe relative path with forward slashes, or an error string. Prevents traversal, absolute paths and real .env files. */
function checkPath(raw) {
  if (typeof raw !== "string" || !raw.trim()) return { error: "path is required" };
  const p = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (p.length > 160) return { error: "path is too long" };
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return { error: "path must be relative" };
  if (p.split("/").some((s) => s === "" || s === "." || s === "..")) return { error: "path must not contain empty, . or .. segments" };
  if (/[<>:"|?*\u0000-\u001f]/.test(p)) return { error: "path contains invalid characters" };
  if (/(^|\/)\.git(\/|$)/.test(p)) return { error: "path must not point into .git" };
  if (/(^|\/)\.env(\.[^/]*)?$/i.test(p) && !/\.(example|sample|template)$/i.test(p)) {
    return { error: "real .env files are not allowed; use .env.example with placeholders" };
  }
  return { path: p };
}

const LANG_BY_EXT = { js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", py: "python", java: "java", go: "go", rs: "rust", rb: "ruby", php: "php", cs: "csharp", json: "json", md: "markdown", yml: "yaml", yaml: "yaml", sh: "shell", ps1: "powershell", html: "html", css: "css", sql: "sql", toml: "toml", xml: "xml", env: "dotenv", example: "dotenv", dockerfile: "dockerfile", tf: "terraform" };
function guessLanguage(p) {
  const base = p.split("/").pop().toLowerCase();
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return "dockerfile";
  const ext = base.includes(".") ? base.split(".").pop() : "";
  return LANG_BY_EXT[ext] || "text";
}

/**
 * Normalises [{path, content, language?, purpose?, ...extra}]. `extra(rawFile, path)` may add fields (kind, requirementIds...).
 */
function files(v, c, path, { maxFiles = 15, maxFileChars = 40000, maxTotalChars = 160000, min = 1, extra } = {}) {
  const seen = new Set();
  let total = 0;
  const out = arr(
    v,
    c,
    path,
    (f, p) => {
      if (!isObj(f)) {
        c.err(p, "must be an object");
        return undefined;
      }
      const chk = checkPath(f.path);
      if (chk.error) {
        c.err(`${p}.path`, chk.error);
        return undefined;
      }
      const key = chk.path.toLowerCase();
      if (seen.has(key)) {
        c.err(`${p}.path`, `duplicate path "${chk.path}"`);
        return undefined;
      }
      seen.add(key);
      const content = text(f.content, c, `${p}.content`, { max: maxFileChars });
      total += content.length;
      if (containsSecretLike(content)) c.err(`${p}.content`, "looks like it contains a real secret/credential; use clearly fake placeholders instead");
      const lang = typeof f.language === "string" && f.language.trim() ? f.language.trim().toLowerCase().slice(0, 30) : guessLanguage(chk.path);
      return { path: chk.path, language: lang, purpose: str(f.purpose, c, `${p}.purpose`, { max: 300, optional: true }), ...(extra ? extra(f, `${p}`) : {}), content };
    },
    { min, max: maxFiles },
  );
  if (total > maxTotalChars) c.err(path, `total file content is larger than ${maxTotalChars} characters; generate fewer or smaller files`);
  return out;
}

module.exports = { Check, isObj, str, text, num, bool, oneOf, arr, strs, assignIds, mapRefs, filterRefs, findCycle, files, checkPath, containsSecretLike, guessLanguage, pad, lookup };
