/**
 * Compact text projections of artifacts for prompts. Sending whole JSON documents would waste tokens (and Groq rate
 * limit); these keep ids, priorities and the facts agents need, with hard caps.
 */
const config = require("../../../config/env");

const cut = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const list = (items, n, fn) => (items || []).slice(0, n).map(fn);

function requirements(c) {
  const out = [`Summary: ${cut(c.summary, 400)}`];
  out.push("Objectives:", ...list(c.objectives, 8, (o) => `- ${o.id} ${cut(o.text, 200)}`));
  out.push("Functional requirements:", ...list(c.functionalRequirements, 40, (r) => `- ${r.id} [${r.priority}] ${cut(r.title, 80)}: ${cut(r.description, 220)}`));
  out.push("Non-functional requirements:", ...list(c.nonFunctionalRequirements, 20, (r) => `- ${r.id} [${r.priority}] (${r.category}) ${cut(r.description, 180)}${r.metric ? ` | target: ${cut(r.metric, 60)}` : ""}`));
  out.push("User stories:", ...list(c.userStories, 20, (u) => `- ${u.id} [${u.priority}] As ${cut(u.role, 40)} I want ${cut(u.goal, 120)} (${(u.requirementIds || []).join(",")})`));
  out.push("Acceptance criteria:", ...list(c.acceptanceCriteria, 40, (a) => `- ${a.id} for ${a.targetId}: given ${cut(a.given, 90)}; when ${cut(a.when, 90)}; then ${cut(a.then, 110)}`));
  if ((c.constraints || []).length) out.push("Constraints:", ...list(c.constraints, 8, (x) => `- ${x.id} ${cut(x.text, 160)}`));
  if ((c.assumptions || []).length) out.push("Assumptions:", ...list(c.assumptions, 6, (x) => `- ${x.id} ${cut(x.text, 140)}`));
  return out.join("\n");
}

function planning(c) {
  const out = [`Summary: ${cut(c.summary, 300)}`, "Milestones:", ...list(c.milestones, 12, (m) => `- ${m.id} ${cut(m.title, 100)}`)];
  out.push("Tasks:", ...list(c.tasks, 60, (t) => `- ${t.id} [${t.priority}/${t.type}] ${cut(t.title, 100)} (~${t.estimate?.hours}h) reqs:${(t.requirementIds || []).join(",")} deps:${(t.dependsOn || []).join(",")}`));
  return out.join("\n");
}

function architecture(c) {
  const out = [`Style: ${cut(c.style, 120)}. ${cut(c.summary, 400)}`];
  out.push("Components:", ...list(c.components, 25, (x) => `- ${x.id} ${x.name} (${x.type}) [${(x.technologies || []).join(", ")}]: ${cut(x.responsibility, 160)} deps:${(x.dependsOn || []).join(",")} reqs:${(x.requirementIds || []).join(",")}`));
  out.push("Tech stack:", ...list(c.techStack, 20, (t) => `- ${t.layer}: ${t.choice}`));
  out.push("Data model:", ...list(c.dataModel, 25, (e) => `- ${e.id} ${e.name}(${(e.fields || []).map((f) => `${f.name}:${f.type}`).join(", ")})`));
  out.push("API endpoints:", ...list(c.apiEndpoints, 50, (e) => `- ${e.id} ${e.method} ${e.path} auth:${cut(e.auth, 30)} ${cut(e.description, 90)}`));
  out.push("Decisions:", ...list(c.decisions, 10, (d) => `- ${d.id} ${cut(d.title, 100)}`));
  return out.join("\n");
}

/** withContent: include (truncated) file bodies up to `budget` characters in total; otherwise only the listing. */
function code(c, { withContent = false, budget = config.agents.codeContextChars } = {}) {
  const out = [`Stack: ${c.stack?.language || ""} / ${c.stack?.framework || ""} / ${c.stack?.runtime || ""}. ${cut(c.summary, 300)}`];
  out.push("Files:", ...list(c.files, 30, (f) => `- ${f.path}${f.purpose ? ` — ${cut(f.purpose, 100)}` : ""}`));
  out.push("Dependencies:", ...list(c.dependencies, 40, (d) => `- ${d.name}${d.version ? `@${d.version}` : ""}${d.dev ? " (dev)" : ""}`));
  if ((c.setupInstructions || []).length) out.push("Setup:", ...list(c.setupInstructions, 10, (s) => `- ${cut(s, 200)}`));
  if ((c.runInstructions || []).length) out.push("Run:", ...list(c.runInstructions, 8, (s) => `- ${cut(s, 200)}`));
  if (withContent && budget > 0) {
    let left = budget;
    const per = Math.max(1200, Math.floor(budget / Math.max(1, Math.min(c.files.length, 8))));
    out.push("File contents (truncated):");
    for (const f of c.files) {
      if (left < 300) break;
      const body = f.content.length > per ? `${f.content.slice(0, Math.min(per, left))}\n/* …truncated… */` : f.content.slice(0, left);
      left -= body.length;
      out.push(`=== ${f.path} ===`, body);
    }
  }
  return out.join("\n");
}

function tests(c) {
  const out = [`Strategy: ${cut(c.strategy, 300)}`, "Test cases:", ...list(c.cases, 60, (t) => `- ${t.id} [${t.type}] ${cut(t.title, 100)} reqs:${(t.requirementIds || []).join(",")}`)];
  out.push(`Test files: ${(c.files || []).map((f) => f.path).join(", ")}`, `Execution status: ${c.execution?.status}`);
  return out.join("\n");
}

function security(c) {
  return [`Summary: ${cut(c.summary, 300)} (AI analysis, unverified)`, ...list(c.findings, 25, (f) => `- ${f.id} [${f.severity}] ${cut(f.title, 100)}`)].join("\n");
}

function files(c) {
  return [`Summary: ${cut(c.summary, 300)}`, ...list(c.files, 20, (f) => `- ${f.path}${f.purpose ? ` — ${cut(f.purpose, 100)}` : ""}`)].join("\n");
}

function devops(c) {
  return [files(c), "Environment variables:", ...list(c.environmentVariables, 30, (e) => `- ${e.name}${e.required ? " (required)" : ""}: ${cut(e.description, 80)}`)].join("\n");
}

const BY_TYPE = { requirements, planning, architecture, source_code: code, test_suite: tests, security_report: security, documentation: files, devops_config: devops };

/** Renders an upstream list as the <artifacts> block of a prompt. `codeContent` adds code bodies (tests, security). */
function render(upstream, { codeContent = false } = {}) {
  return upstream
    .map((u) => {
      const body = u.type === "source_code" ? code(u.content, { withContent: codeContent }) : BY_TYPE[u.type](u.content);
      return `<artifact type="${u.type}" version="${u.version}" status="${u.status}">\n${body}\n</artifact>`;
    })
    .join("\n\n");
}

module.exports = { render, cut };
