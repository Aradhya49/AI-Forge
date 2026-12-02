/**
 * Structure, validation and ID normalisation for requirements artifacts.
 *
 * Two modes:
 *  - "ai":   the model supplies temporary ids; the server REASSIGNS stable ids (FR-001...) continuing from
 *            the per-prefix counters of the latest stored version, so an id never means two different things
 *            across versions. References are remapped.
 *  - "edit": a human edits an existing version. Existing ids must be kept as they are; new items (no id)
 *            get the next id. Unknown ids and dangling references are rejected.
 */

const PRIORITIES = ["must", "should", "could", "wont"];
const LEVELS = ["low", "medium", "high"];
const NFR_CATEGORIES = [
  "performance", "security", "usability", "reliability", "availability", "scalability",
  "maintainability", "compatibility", "compliance", "accessibility", "portability", "other",
];
const MAX_ITEMS = 60;

const str = (max, required = true) => ({ t: "str", max, required });
const enumOf = (values, norm) => ({ t: "enum", values, norm, required: true });
const ref = (to, required = true) => ({ t: "ref", to, required });
const refs = (to, min = 0) => ({ t: "refs", to, min });

const ALL_REFS = ["OBJ", "FR", "NFR", "US", "AM"];

/** Section definitions (single source of truth for validation, prompts and the frontend's shape). */
const SECTIONS = [
  { key: "objectives", prefix: "OBJ", min: 1, fields: { text: str(500) } },
  {
    key: "functionalRequirements", prefix: "FR", min: 1,
    fields: { title: str(200), description: str(1500), priority: enumOf(PRIORITIES), rationale: str(500, false) },
  },
  {
    key: "nonFunctionalRequirements", prefix: "NFR", min: 1,
    fields: { category: enumOf(NFR_CATEGORIES), description: str(1500), priority: enumOf(PRIORITIES), metric: str(300, false) },
  },
  {
    key: "userStories", prefix: "US", min: 1,
    fields: { role: str(150), goal: str(400), benefit: str(400), priority: enumOf(PRIORITIES), requirementIds: refs(["FR", "NFR"], 1) },
  },
  {
    key: "acceptanceCriteria", prefix: "AC", min: 1,
    fields: { targetId: ref(["FR", "NFR", "US"]), given: str(500), when: str(500), then: str(500) },
  },
  { key: "assumptions", prefix: "AS", min: 0, fields: { text: str(500) } },
  { key: "constraints", prefix: "CN", min: 0, fields: { text: str(500) } },
  {
    key: "risks", prefix: "RK", min: 0,
    fields: { description: str(600), likelihood: enumOf(LEVELS), impact: enumOf(LEVELS), mitigation: str(500, false), relatedIds: refs(ALL_REFS) },
  },
  { key: "ambiguities", prefix: "AM", min: 0, fields: { text: str(600), relatedIds: refs(ALL_REFS) } },
  { key: "clarificationQuestions", prefix: "Q", min: 0, fields: { question: str(600), relatedIds: refs(ALL_REFS) } },
];

const PREFIXES = SECTIONS.map((s) => s.prefix);
const ID_RE = /^([A-Z]+)-(\d+)$/;

function normalizeEnum(field, raw) {
  if (typeof raw !== "string") return undefined;
  const v = raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (field.values === PRIORITIES) {
    if (/^must( have)?$/.test(v)) return "must";
    if (/^should( have)?$/.test(v)) return "should";
    if (/^could( have)?$/.test(v)) return "could";
    if (/^(won'?t|wont)( have)?$/.test(v) || /^will not( have)?$/.test(v)) return "wont";
    return undefined;
  }
  if (field.values === NFR_CATEGORIES) {
    const c = v.replace(/ /g, "");
    return NFR_CATEGORIES.includes(c) ? c : "other";
  }
  return field.values.includes(v) ? v : undefined;
}

const pad = (n) => String(n).padStart(3, "0");
const counterOf = (counters, prefix) => Number((counters && counters[prefix]) || 0);

/** Highest numeric id per prefix across a content object (used to seed counters). */
function countersFromContent(content) {
  const counters = {};
  for (const section of SECTIONS) {
    for (const item of (content && content[section.key]) || []) {
      const m = ID_RE.exec(item.id || "");
      if (m && m[1] === section.prefix) counters[section.prefix] = Math.max(counters[section.prefix] || 0, Number(m[2]));
    }
  }
  return counters;
}

function collectIds(content) {
  const ids = new Set();
  for (const section of SECTIONS) for (const item of (content && content[section.key]) || []) if (item.id) ids.add(item.id);
  return ids;
}

/**
 * @param raw     untrusted object (model output or user edit)
 * @param opts    { mode: "ai"|"edit", counters?: {FR: n,...}, knownIds?: Set<string> (edit mode: ids of the base version) }
 * @returns { ok: true, value: content, counters } | { ok: false, errors: string[] }
 */
function normalizeContent(raw, { mode = "ai", counters = {}, knownIds = new Set() } = {}) {
  const errors = [];
  const err = (msg) => {
    if (errors.length < 40) errors.push(msg);
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["Content must be an object."] };

  const out = { summary: "" };
  if (typeof raw.summary !== "string" || !raw.summary.trim()) err("summary: required text.");
  else if (raw.summary.length > 1500) err("summary: at most 1500 characters.");
  else out.summary = raw.summary.trim();

  const next = { ...counters };
  const idMap = new Map(); // supplied id -> final id (ai) / identity (edit)
  const finalIds = new Set();
  const pendingRefs = []; // resolved in pass 2

  // Pass 1: fields and ids
  for (const section of SECTIONS) {
    const list = raw[section.key] === undefined ? [] : raw[section.key];
    if (!Array.isArray(list)) {
      err(`${section.key}: must be an array.`);
      continue;
    }
    if (list.length > MAX_ITEMS) err(`${section.key}: at most ${MAX_ITEMS} items.`);
    if (mode === "ai" && list.length < section.min) err(`${section.key}: at least ${section.min} item(s) required.`);

    out[section.key] = [];
    const seen = new Set();
    list.slice(0, MAX_ITEMS).forEach((rawItem, index) => {
      const where = `${section.key}[${index}]`;
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
        err(`${where}: must be an object.`);
        return;
      }
      const item = {};
      // id handling
      const supplied = typeof rawItem.id === "string" ? rawItem.id.trim() : undefined;
      if (rawItem.id !== undefined && typeof rawItem.id !== "string") err(`${where}.id: must be a string.`);
      if (mode === "edit" && supplied) {
        const m = ID_RE.exec(supplied);
        if (!m || m[1] !== section.prefix) err(`${where}.id: "${supplied}" is not a valid ${section.prefix} id.`);
        else if (!knownIds.has(supplied)) err(`${where}.id: "${supplied}" does not exist in the version being edited; omit the id for new items.`);
        else if (seen.has(supplied)) err(`${where}.id: duplicate id ${supplied}.`);
        seen.add(supplied);
        item.id = supplied;
        idMap.set(supplied, supplied);
      } else {
        if (mode === "ai" && supplied) {
          if (idMap.has(supplied)) err(`${where}.id: duplicate id "${supplied}".`);
        }
        next[section.prefix] = counterOf(next, section.prefix) + 1;
        item.id = `${section.prefix}-${pad(next[section.prefix])}`;
        if (supplied && mode === "ai") idMap.set(supplied, item.id);
      }
      finalIds.add(item.id);

      for (const [name, spec] of Object.entries(section.fields)) {
        const value = rawItem[name];
        if (spec.t === "str") {
          if (value === undefined || value === null || value === "") {
            if (spec.required) err(`${where}.${name}: required text.`);
          } else if (typeof value !== "string") err(`${where}.${name}: must be text.`);
          else if (value.trim().length > spec.max) err(`${where}.${name}: at most ${spec.max} characters.`);
          else if (value.trim()) item[name] = value.trim();
          else if (spec.required) err(`${where}.${name}: required text.`);
        } else if (spec.t === "enum") {
          const v = normalizeEnum(spec, value);
          if (v === undefined) err(`${where}.${name}: must be one of ${spec.values.join(", ")}.`);
          else item[name] = v;
        } else if (spec.t === "ref") {
          if (typeof value !== "string" || !value.trim()) err(`${where}.${name}: required reference id.`);
          else pendingRefs.push({ item, name, value: value.trim(), spec, where, many: false });
        } else if (spec.t === "refs") {
          if (value !== undefined && !Array.isArray(value)) err(`${where}.${name}: must be an array of ids.`);
          else pendingRefs.push({ item, name, value: (value || []).filter((x) => typeof x === "string").map((x) => x.trim()), spec, where, many: true });
        }
      }
      out[section.key].push(item);
    });
  }

  // Pass 2: references
  for (const r of pendingRefs) {
    const resolve = (v) => {
      const target = idMap.get(v) || (mode === "edit" && finalIds.has(v) ? v : undefined);
      const prefix = ID_RE.exec(target || "")?.[1];
      return target && r.spec.to.includes(prefix) ? target : undefined;
    };
    if (r.many) {
      const resolved = [...new Set(r.value.map(resolve).filter(Boolean))];
      const dropped = r.value.filter((v) => !resolve(v));
      if (mode === "edit" && dropped.length) err(`${r.where}.${r.name}: unknown or invalid reference(s): ${dropped.join(", ")}.`);
      if (resolved.length < r.spec.min) err(`${r.where}.${r.name}: needs at least ${r.spec.min} valid reference(s) (${r.spec.to.join("/")}).`);
      r.item[r.name] = resolved; // optional relatedIds that do not resolve are dropped rather than invented
    } else {
      const target = resolve(r.value);
      if (!target) err(`${r.where}.${r.name}: "${r.value}" does not reference an existing ${r.spec.to.join("/")} item.`);
      else r.item[r.name] = target;
    }
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: out, counters: next };
}

function summarize(content) {
  const c = {};
  for (const s of SECTIONS) c[s.key] = (content[s.key] || []).length;
  return c;
}

module.exports = { SECTIONS, PRIORITIES, LEVELS, NFR_CATEGORIES, PREFIXES, normalizeContent, countersFromContent, collectIds, summarize };
