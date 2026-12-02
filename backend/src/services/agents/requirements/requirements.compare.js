/**
 * Phase 5B.1 - deterministic comparison of two stored requirement versions of one project.
 * Items are matched by their stable ids (FR-001, NFR-002, ...). Pure diff logic + a thin service wrapper.
 */
const ApiError = require("../../../utils/ApiError");
const repos = require("../repositories");
const { loadReadable } = require("../../project.service");
const { SECTIONS } = require("./requirements.schema");

const idNumber = (id) => Number((/-(\d+)$/.exec(id) || [])[1] || 0);

/** Canonical form for equality: arrays of strings are order-insensitive, object keys are sorted. */
function canon(v) {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) {
    const items = v.map(canon);
    return items.every((x) => typeof x === "string") ? [...items].sort() : items;
  }
  if (typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
}
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const plain = (v) => (v === undefined ? null : v);

/** Pure diff of two requirement `content` objects. Output order is deterministic (section order, then id number). */
function diffContent(fromContent, toContent) {
  const added = [];
  const removed = [];
  const modified = [];
  const unchanged = [];

  for (const section of SECTIONS) {
    const a = new Map(((fromContent && fromContent[section.key]) || []).map((i) => [i.id, i]));
    const b = new Map(((toContent && toContent[section.key]) || []).map((i) => [i.id, i]));
    const ids = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => idNumber(x) - idNumber(y) || x.localeCompare(y));

    for (const id of ids) {
      const before = a.get(id);
      const after = b.get(id);
      if (!before) added.push({ id, section: section.key, item: after });
      else if (!after) removed.push({ id, section: section.key, item: before });
      else {
        const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => f !== "id").sort();
        const changes = fields.filter((f) => !same(before[f], after[f])).map((f) => ({ field: f, previous: plain(before[f]), updated: plain(after[f]) }));
        if (changes.length) modified.push({ id, section: section.key, changes });
        else unchanged.push({ id, section: section.key });
      }
    }
  }
  return {
    summary: { added: added.length, removed: removed.length, modified: modified.length, unchanged: unchanged.length },
    added, removed, modified, unchanged,
  };
}

function parseVersionParam(name, v) {
  if (typeof v !== "string" || !/^\d{1,6}$/.test(v) || Number(v) < 1) {
    throw ApiError.validation({ [name]: [`${name} must be a positive integer version number`] });
  }
  return Number(v);
}

const meta = (d) => ({ version: d.version, status: d.status, source: d.source, contentHash: d.contentHash, createdAt: d.createdAt || null, createdByName: d.createdByName || "" });

/** Compares two stored versions of the same project. Read access to the project is enough (same as reading a version). */
async function compare(user, projectId, query = {}) {
  const project = await loadReadable(projectId, user);
  const errors = {};
  let from;
  let to;
  try { from = parseVersionParam("from", query.from); } catch (e) { errors.from = e.details.from; }
  try { to = parseVersionParam("to", query.to); } catch (e) { errors.to = e.details.to; }
  if (Object.keys(errors).length) throw ApiError.validation(errors);

  const [a, b] = await Promise.all([repos.requirements.getVersion(project._id, from), repos.requirements.getVersion(project._id, to)]);
  if (!a) throw ApiError.notFound(`Requirements version ${from} not found.`);
  if (!b) throw ApiError.notFound(`Requirements version ${to} not found.`);

  return { projectId: String(project._id), from: meta(a), to: meta(b), ...diffContent(a.content, b.content) };
}

module.exports = { compare, diffContent };
