/**
 * Pure functions (no I/O): turn the STORED content of one artifact version into graph node descriptors and
 * edge CANDIDATES, then resolve candidates to concrete target versions. Nothing is guessed: a candidate whose target
 * cannot be found in the artifact itself or in the upstream versions it recorded is reported as skipped, never linked.
 */
const crypto = require("crypto");
const { ARTIFACT_PHASE } = require("./trace.constants");

const clip = (s, n = 160) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 32);
const list = (v) => (Array.isArray(v) ? v : []);
const asIds = (v) => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim());

const entityKeyOf = (artifactType, itemId) => `${artifactType}:${itemId}`;
const nodeKeyOf = (artifactType, itemId, version) => `${artifactType}:${itemId}@v${version}`;
const edgeKeyOf = (sourceKey, type, targetKey) => sha(`${sourceKey}|${type}|${targetKey}`);

/** Declarative description of how each artifact type's sections become nodes and which fields are links. */
const FILE_NODE = { source_code: "source_file", documentation: "documentation", devops_config: "deployment_artifact" };

const REQ_SECTIONS = [
  { key: "functionalRequirements", nodeType: "requirement", title: (i) => `${i.id}: ${i.title}`, attrs: (i) => ({ category: "functional", priority: i.priority }) },
  { key: "nonFunctionalRequirements", nodeType: "requirement", title: (i) => `${i.id}: ${clip(i.description, 90)}`, attrs: (i) => ({ category: "non_functional", nfrCategory: i.category, priority: i.priority }) },
  { key: "userStories", nodeType: "user_story", title: (i) => `${i.id}: As ${i.role}, ${clip(i.goal, 90)}`, attrs: (i) => ({ priority: i.priority }), links: [["requirementIds", "DERIVED_FROM"]] },
  { key: "acceptanceCriteria", nodeType: "acceptance_criterion", title: (i) => `${i.id}: Given ${clip(i.given, 50)} then ${clip(i.then, 60)}`, attrs: () => ({}), links: [["targetId", "VALIDATES"]] },
];

/** @returns [{ itemId, nodeType, title, attributes, section, raw }] for one artifact version. */
function extractNodes(artifactType, content) {
  const c = content || {};
  const out = [];
  const push = (itemId, nodeType, title, attributes, section, raw) => itemId && out.push({ itemId: String(itemId), nodeType, title: clip(title, 200), attributes: attributes || {}, section, raw });
  if (artifactType === "requirements") {
    for (const s of REQ_SECTIONS) for (const i of list(c[s.key])) if (i && i.id) push(i.id, s.nodeType, s.title(i), s.attrs(i), s.key, i);
  } else if (artifactType === "planning") {
    for (const i of list(c.tasks)) if (i && i.id) push(i.id, "task", `${i.id}: ${i.title}`, { type: i.type, priority: i.priority, hours: i.estimate && i.estimate.hours }, "tasks", i);
  } else if (artifactType === "architecture") {
    for (const i of list(c.components)) if (i && i.id) push(i.id, "component", `${i.id}: ${i.name}`, { componentType: i.type }, "components", i);
    for (const i of list(c.dataModel)) if (i && i.id) push(i.id, "data_entity", `${i.id}: ${i.name}`, { fields: list(i.fields).length }, "dataModel", i);
    for (const i of list(c.apiEndpoints)) if (i && i.id) push(i.id, "api_endpoint", `${i.id}: ${i.method} ${i.path}`, { method: i.method, path: i.path }, "apiEndpoints", i);
  } else if (artifactType === "test_suite") {
    for (const i of list(c.cases)) if (i && i.id) push(i.id, "test_case", `${i.id}: ${i.title}`, { testType: i.type, priority: i.priority, automated: !!i.automated }, "cases", i);
    for (const f of list(c.files)) if (f && f.path) push(f.path, "test_file", f.path, { purpose: f.purpose }, "files", f);
  } else if (artifactType === "security_report") {
    for (const i of list(c.findings)) if (i && i.id) push(i.id, "security_finding", `${i.id}: ${i.title}`, { severity: i.severity, verification: i.verification }, "findings", i);
  } else if (FILE_NODE[artifactType]) {
    for (const f of list(c.files)) if (f && f.path) push(f.path, FILE_NODE[artifactType], f.path, { purpose: f.purpose, kind: f.kind }, "files", f);
  }
  return out;
}

/**
 * Candidate edges stated by the content itself (origin "explicit").
 * @returns [{ fromItemId, toRef, type, field, section }]
 */
function extractExplicitCandidates(artifactType, content) {
  const c = content || {};
  const out = [];
  const add = (from, refs, type, field, section) => asIds(refs).forEach((to) => out.push({ fromItemId: String(from), toRef: to, type, field, section }));
  const nodes = extractNodes(artifactType, content);
  for (const n of nodes) {
    const i = n.raw;
    if (artifactType === "requirements") {
      const sec = REQ_SECTIONS.find((s) => s.key === n.section);
      for (const [field, type] of sec.links || []) add(n.itemId, i[field], type, field, n.section);
    } else if (artifactType === "planning") {
      add(n.itemId, i.requirementIds, "IMPLEMENTS", "requirementIds", n.section);
      add(n.itemId, i.dependsOn, "DEPENDS_ON", "dependsOn", n.section);
    } else if (artifactType === "architecture") {
      add(n.itemId, i.requirementIds, "IMPLEMENTS", "requirementIds", n.section);
      if (n.section === "components") add(n.itemId, i.dependsOn, "DEPENDS_ON", "dependsOn", n.section);
      if (n.section === "apiEndpoints") add(n.itemId, i.componentId, "DEPENDS_ON", "componentId", n.section);
    } else if (artifactType === "source_code") {
      add(n.itemId, i.requirementIds, "IMPLEMENTS", "requirementIds", n.section);
      add(n.itemId, i.componentIds, "IMPLEMENTS", "componentIds", n.section);
    } else if (artifactType === "test_suite") {
      if (n.nodeType === "test_case") {
        add(n.itemId, i.requirementIds, "VALIDATES", "requirementIds", n.section);
        add(n.itemId, i.codeFilePaths, "TESTS", "codeFilePaths", n.section);
        // the test FILE implements the test case: stored as file -> case so that a changed case impacts its file
        if (i.testFilePath) out.push({ fromItemId: String(i.testFilePath), toRef: n.itemId, type: "IMPLEMENTS", field: "testFilePath", section: n.section });
      }
    } else if (artifactType === "security_report") {
      for (const a of list(i.affected)) if (a && a.ref && a.referenceExists !== false) add(n.itemId, a.ref, "AFFECTS", "affected", n.section);
    }
  }
  void c;
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentionRe = (token) => new RegExp(`(?<![A-Za-z0-9_./-])${escapeRe(token)}(?![A-Za-z0-9_-])`);

/**
 * Inferred candidates for free-text artifacts (documentation / deployment files): a file that literally mentions the exact id or
 * path of an item of an upstream version it was generated from. `index` = [{ itemId, nodeType, artifactType, version }].
 */
function extractMentionCandidates(artifactType, content, index) {
  if (artifactType !== "documentation" && artifactType !== "devops_config") return [];
  const out = [];
  for (const f of list((content || {}).files)) {
    if (!f || !f.path || typeof f.content !== "string") continue;
    let n = 0;
    for (const t of index) {
      if (n >= 200) break;
      if (t.itemId === f.path || t.itemId.length < 4) continue;
      if (artifactType === "devops_config" && !["source_file", "component"].includes(t.nodeType)) continue;
      if (artifactType === "documentation" && !["requirement", "component", "api_endpoint", "data_entity", "source_file", "task"].includes(t.nodeType)) continue;
      const m = mentionRe(t.itemId).exec(f.content);
      if (!m) continue;
      const start = Math.max(0, m.index - 30);
      out.push({ fromItemId: f.path, toRef: t.itemId, type: artifactType === "devops_config" ? "DEPLOYS" : "DOCUMENTS", field: "content", section: "files", excerpt: clip(f.content.slice(start, m.index + t.itemId.length + 30), 100), mention: t });
      n++;
    }
  }
  return out;
}

module.exports = { clip, entityKeyOf, nodeKeyOf, edgeKeyOf, extractNodes, extractExplicitCandidates, extractMentionCandidates, ARTIFACT_PHASE, asIds };
