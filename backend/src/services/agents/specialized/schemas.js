/**
 * Output schemas for the seven Phase 3B artifacts. Each `normalize(raw, n)` validates and cleans an UNTRUSTED object
 * (model output or a person's edit) and returns { ok: true, value } | { ok: false, errors: string[] }.
 *
 *   n.mode      "ai" (ids are renumbered by the server, unknown references dropped) | "edit" (ids are kept)
 *   n.reqIds    Set of requirement ids (FR/NFR/US/OBJ) of the approved requirements used as input
 *   n.reqUniverse  FR/NFR ids that tests should cover
 *   n.filePaths Set of generated source-file paths (from the approved code artifact, when there is one)
 *   n.componentIds Set of architecture component ids (from the approved architecture, when there is one)
 *
 * Server-controlled facts (execution/deployment status, disclosures, totals, coverage, ...) are always recomputed here,
 * never trusted from the model, so an AI cannot claim that tests passed or that something was deployed.
 */
const S = require("./schema.lib");

const { Check, isObj, str, text, num, bool, oneOf, arr, strs, assignIds, mapRefs, filterRefs, findCycle, files } = S;

const PRIORITIES = ["must", "should", "could", "wont"];
const fail = (c) => ({ ok: false, errors: c.errors });
const done = (c, value) => (c.ok ? { ok: true, value } : fail(c));
const topLevel = (raw) => {
  const c = new Check();
  if (!isObj(raw)) c.err("root", "must be a JSON object");
  return c;
};
const priority = (v, c, p) => oneOf(typeof v === "string" ? v.replace(/\s*have\s*$/i, "").replace(/^won'?t.*/i, "wont") : v, c, p, PRIORITIES, "should");

// ------------------------------------------------------------------------------------------------ planning
const TASK_TYPES = ["feature", "backend", "frontend", "database", "infrastructure", "testing", "documentation", "security", "research", "other"];

function planning(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const mode = n.mode || "ai";
  const reqIds = n.reqIds;

  const milestones = arr(raw.milestones, c, "milestones", (m, p) => isObj(m) ? { id: m.id, title: str(m.title, c, `${p}.title`, { max: 160 }), description: str(m.description, c, `${p}.description`, { max: 600, optional: true }), targetPhase: str(m.targetPhase, c, `${p}.targetPhase`, { max: 120, optional: true }) } : void c.err(p, "must be an object"), { min: 1, max: 20 });
  const mMap = assignIds(milestones, "MS", mode, c, "milestones");

  const rawTasks = arr(raw.tasks, c, "tasks", (t, p) => {
    if (!isObj(t)) return void c.err(p, "must be an object");
    const e = isObj(t.estimate) ? t.estimate : {};
    return {
      id: t.id,
      title: str(t.title, c, `${p}.title`, { max: 200 }),
      description: str(t.description, c, `${p}.description`, { max: 800, optional: true }),
      type: oneOf(t.type, c, `${p}.type`, TASK_TYPES, "other"),
      priority: priority(t.priority, c, `${p}.priority`),
      requirementIds: filterRefs(t.requirementIds, reqIds),
      _dependsOn: t.dependsOn,
      _milestone: t.milestoneId,
      estimate: {
        hours: num(e.hours ?? t.estimateHours, c, `${p}.estimate.hours`, { min: 0.5, max: 400 }),
        confidence: oneOf(e.confidence, c, `${p}.estimate.confidence`, ["low", "medium", "high"], "low"),
        rationale: str(e.rationale, c, `${p}.estimate.rationale`, { max: 300, optional: true }),
      },
    };
  }, { min: 1, max: 60 });
  const tMap = assignIds(rawTasks, "T", mode, c, "tasks");
  const tasks = rawTasks.map(({ _dependsOn, _milestone, ...t }) => {
    const m = _milestone ? S.lookup(mMap, _milestone) : undefined;
    if (_milestone && !m && mode === "edit") c.err(`tasks.${t.id}.milestoneId`, `refers to unknown milestone "${_milestone}"`);
    return { ...t, dependsOn: mapRefs(_dependsOn, tMap, mode, c, `tasks.${t.id}.dependsOn`).filter((d) => d !== t.id), milestoneId: m || null };
  });
  const cycle = findCycle(tasks);
  if (cycle) c.err("tasks", `dependency cycle: ${cycle.join(" -> ")}`);
  for (const m of milestones) m.taskIds = tasks.filter((t) => t.milestoneId === m.id).map((t) => t.id);

  const sprints = arr(raw.sprints, c, "sprints", (s, p) => isObj(s) ? { id: s.id, name: str(s.name, c, `${p}.name`, { max: 120 }), kind: oneOf(s.kind, c, `${p}.kind`, ["sprint", "phase", "increment", "iteration", "spiral_cycle"], "iteration"), goal: str(s.goal, c, `${p}.goal`, { max: 400, optional: true }), durationDays: num(s.durationDays, c, `${p}.durationDays`, { min: 1, max: 365, optional: true }), _tasks: s.taskIds } : void c.err(p, "must be an object"), { min: 1, max: 20 });
  assignIds(sprints, "SP", mode, c, "sprints");
  const sprintsOut = sprints.map(({ _tasks, ...s }) => ({ ...s, taskIds: mapRefs(_tasks, tMap, mode, c, `sprints.${s.id}.taskIds`) }));

  const risks = arr(raw.risks, c, "risks", (r, p) => isObj(r) ? { id: r.id, description: str(r.description, c, `${p}.description`, { max: 500 }), mitigation: str(r.mitigation, c, `${p}.mitigation`, { max: 500, optional: true }) } : void c.err(p, "must be an object"), { max: 15 });
  assignIds(risks, "PR", mode, c, "risks");

  const totalHours = Math.round(tasks.reduce((a, t) => a + (t.estimate.hours || 0), 0) * 10) / 10;
  const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, tasks.filter((t) => t.priority === p).length]));
  return done(c, {
    summary: str(raw.summary, c, "summary", { max: 1200 }),
    assumptions: strs(raw.assumptions, { max: 12 }),
    milestones,
    tasks,
    sprints: sprintsOut,
    risks,
    totals: { tasks: tasks.length, totalHours, byPriority },
    estimateDisclosure: "Effort figures are rough planning estimates produced by a large language model from the requirements text. They are NOT predictions from a trained machine-learning model and have not been calibrated against historical data.",
  });
}
const planningSummary = (x) => ({ tasks: x.tasks.length, milestones: x.milestones.length, sprints: x.sprints.length, estimatedHours: x.totals?.totalHours ?? 0 });

// ------------------------------------------------------------------------------------------------ architecture
const COMPONENT_TYPES = ["frontend", "backend", "api", "service", "database", "cache", "queue", "storage", "external", "infrastructure", "other"];
const HTTP = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

function architecture(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const mode = n.mode || "ai";
  const reqIds = n.reqIds;

  const comps = arr(raw.components, c, "components", (x, p) => isObj(x) ? { id: x.id, name: str(x.name, c, `${p}.name`, { max: 120 }), type: oneOf(x.type, c, `${p}.type`, COMPONENT_TYPES, "other"), responsibility: str(x.responsibility, c, `${p}.responsibility`, { max: 600 }), technologies: strs(x.technologies, { max: 8, len: 60 }), requirementIds: filterRefs(x.requirementIds, reqIds), _deps: x.dependsOn } : void c.err(p, "must be an object"), { min: 1, max: 25 });
  const cMap = assignIds(comps, "CMP", mode, c, "components");
  const components = comps.map(({ _deps, ...x }) => ({ ...x, dependsOn: mapRefs(_deps, cMap, mode, c, `components.${x.id}.dependsOn`).filter((d) => d !== x.id) }));

  const techStack = arr(raw.techStack, c, "techStack", (t, p) => isObj(t) ? { layer: str(t.layer, c, `${p}.layer`, { max: 80 }), choice: str(t.choice, c, `${p}.choice`, { max: 120 }), rationale: str(t.rationale, c, `${p}.rationale`, { max: 400, optional: true }), alternatives: strs(t.alternatives, { max: 4, len: 80 }) } : void c.err(p, "must be an object"), { min: 1, max: 20 });

  const entities = arr(raw.dataModel, c, "dataModel", (e, p) => isObj(e) ? { id: e.id, name: str(e.name, c, `${p}.name`, { max: 80 }), description: str(e.description, c, `${p}.description`, { max: 400, optional: true }), fields: arr(e.fields, c, `${p}.fields`, (f, fp) => isObj(f) ? { name: str(f.name, c, `${fp}.name`, { max: 80 }), type: str(f.type, c, `${fp}.type`, { max: 60 }), required: bool(f.required), description: str(f.description, c, `${fp}.description`, { max: 200, optional: true }) } : void c.err(fp, "must be an object"), { min: 1, max: 40 }), relations: strs(e.relations, { max: 10, len: 200 }), requirementIds: filterRefs(e.requirementIds, reqIds) } : void c.err(p, "must be an object"), { max: 30 });
  assignIds(entities, "ENT", mode, c, "dataModel");

  const endpoints = arr(raw.apiEndpoints, c, "apiEndpoints", (e, p) => {
    if (!isObj(e)) return void c.err(p, "must be an object");
    const method = typeof e.method === "string" ? e.method.trim().toUpperCase() : "";
    if (!HTTP.includes(method)) c.err(`${p}.method`, `must be one of ${HTTP.join(", ")}`);
    const path = str(e.path, c, `${p}.path`, { max: 200 });
    if (path && !path.startsWith("/")) c.err(`${p}.path`, "must start with /");
    return { id: e.id, method, path, description: str(e.description, c, `${p}.description`, { max: 400 }), auth: str(e.auth, c, `${p}.auth`, { max: 100, optional: true, fallback: "required" }), request: str(e.request, c, `${p}.request`, { max: 600, optional: true }), response: str(e.response, c, `${p}.response`, { max: 600, optional: true }), requirementIds: filterRefs(e.requirementIds, reqIds), _comp: e.componentId };
  }, { max: 60 });
  assignIds(endpoints, "API", mode, c, "apiEndpoints");
  const apiEndpoints = endpoints.map(({ _comp, ...e }) => ({ ...e, componentId: _comp ? S.lookup(cMap, _comp) || null : null }));

  const decisions = arr(raw.decisions, c, "decisions", (d, p) => isObj(d) ? { id: d.id, title: str(d.title, c, `${p}.title`, { max: 200 }), context: str(d.context, c, `${p}.context`, { max: 600 }), decision: str(d.decision, c, `${p}.decision`, { max: 600 }), consequences: str(d.consequences, c, `${p}.consequences`, { max: 600, optional: true }), status: oneOf(d.status, c, `${p}.status`, ["proposed", "accepted", "superseded"], "proposed") } : void c.err(p, "must be an object"), { min: 1, max: 20 });
  assignIds(decisions, "ADR", mode, c, "decisions");

  const nfrAddressing = arr(raw.nfrAddressing, c, "nfrAddressing", (a) => (isObj(a) && typeof a.requirementId === "string" && (!reqIds || reqIds.has(a.requirementId.trim())) ? { requirementId: a.requirementId.trim(), approach: str(a.approach, c, "nfrAddressing.approach", { max: 500 }) } : undefined), { max: 30 });

  return done(c, {
    summary: str(raw.summary, c, "summary", { max: 1200 }),
    style: str(raw.style, c, "style", { max: 160 }),
    components,
    techStack,
    dataModel: entities,
    apiEndpoints,
    decisions,
    nfrAddressing,
    diagram: str(raw.diagram, c, "diagram", { max: 4000, optional: true }), // Mermaid source shown as text; not rendered in this phase
    risks: strs(raw.risks, { max: 10 }),
  });
}
const architectureSummary = (x) => ({ components: x.components.length, entities: x.dataModel.length, endpoints: x.apiEndpoints.length, decisions: x.decisions.length });

// ------------------------------------------------------------------------------------------------ source code
const NOT_EXECUTED_CODE = "Generated by an AI model. AI-Forge has not compiled, run or tested this code. Review it before use.";

function sourceCode(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const stack = isObj(raw.stack) ? raw.stack : {};
  const fileList = files(raw.files, c, "files", {
    maxFiles: 16, maxFileChars: 30000, maxTotalChars: 120000,
    extra: (f, p) => ({ requirementIds: filterRefs(f.requirementIds, n.reqIds), componentIds: filterRefs(f.componentIds, n.componentIds) }),
  });
  const deps = arr(raw.dependencies, c, "dependencies", (d, p) => isObj(d) ? { name: str(d.name, c, `${p}.name`, { max: 100 }), version: str(d.version, c, `${p}.version`, { max: 40, optional: true }), purpose: str(d.purpose, c, `${p}.purpose`, { max: 200, optional: true }), dev: bool(d.dev) } : void c.err(p, "must be an object"), { max: 60 });
  return done(c, {
    summary: str(raw.summary, c, "summary", { max: 1200 }),
    stack: { language: str(stack.language, c, "stack.language", { max: 60 }), framework: str(stack.framework, c, "stack.framework", { max: 100, optional: true }), runtime: str(stack.runtime, c, "stack.runtime", { max: 100, optional: true }) },
    files: fileList,
    dependencies: deps,
    setupInstructions: strs(raw.setupInstructions, { max: 15, len: 300 }),
    runInstructions: strs(raw.runInstructions, { max: 10, len: 300 }),
    notes: strs(raw.notes, { max: 10, len: 400 }),
    limitations: strs(raw.limitations, { max: 10, len: 400 }),
    execution: { status: "not_executed", note: NOT_EXECUTED_CODE },
  });
}
const sourceCodeSummary = (x) => ({ files: x.files.length, lines: x.files.reduce((a, f) => a + f.content.split("\n").length, 0), dependencies: x.dependencies.length });

// ------------------------------------------------------------------------------------------------ tests
const TEST_TYPES = ["functional", "unit", "integration", "edge_case", "negative", "security", "performance", "other"];

function testSuite(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const mode = n.mode || "ai";
  const fileList = files(raw.files, c, "files", { min: 0, maxFiles: 12, maxFileChars: 30000, maxTotalChars: 100000 });
  const testPaths = new Set(fileList.map((f) => f.path));
  const raws = arr(raw.cases, c, "cases", (t, p) => isObj(t) ? {
    id: t.id,
    title: str(t.title, c, `${p}.title`, { max: 200 }),
    type: oneOf(t.type, c, `${p}.type`, TEST_TYPES, "functional"),
    description: str(t.description, c, `${p}.description`, { max: 500, optional: true }),
    preconditions: strs(t.preconditions, { max: 6, len: 200 }),
    steps: strs(t.steps, { max: 10, len: 250 }),
    expected: str(t.expected, c, `${p}.expected`, { max: 500 }),
    priority: priority(t.priority, c, `${p}.priority`),
    requirementIds: filterRefs(t.requirementIds, n.reqIds),
    codeFilePaths: filterRefs(t.codeFilePaths, n.filePaths),
    testFilePath: typeof t.testFilePath === "string" && testPaths.has(t.testFilePath.trim()) ? t.testFilePath.trim() : null,
    automated: bool(t.automated, false),
  } : void c.err(p, "must be an object"), { min: 3, max: 60 });
  assignIds(raws, "TC", mode, c, "cases");
  const covered = new Set(raws.flatMap((t) => t.requirementIds));
  const universe = n.reqUniverse || [];
  const uncovered = universe.filter((id) => !covered.has(id));
  return done(c, {
    summary: str(raw.summary, c, "summary", { max: 1200 }),
    strategy: str(raw.strategy, c, "strategy", { max: 1500 }),
    framework: str(raw.framework, c, "framework", { max: 100, optional: true }),
    files: fileList,
    cases: raws,
    coverage: { requirementsInScope: universe.length, requirementsCovered: universe.length - uncovered.length, uncoveredRequirementIds: uncovered, byType: Object.fromEntries(TEST_TYPES.map((t) => [t, raws.filter((x) => x.type === t).length]).filter(([, v]) => v > 0)) },
    // Facts controlled by the server. Nothing here claims that any test was run.
    execution: { status: "not_executed", results: null, note: "These tests were generated by an AI model and have NOT been executed. There are no pass/fail results." },
  });
}
const testSummary = (x) => ({ cases: x.cases.length, testFiles: x.files.length, requirementsCovered: x.coverage?.requirementsCovered ?? 0, requirementsInScope: x.coverage?.requirementsInScope ?? 0 });

// ------------------------------------------------------------------------------------------------ security
const SEVERITIES = ["critical", "high", "medium", "low", "info"];

function securityReport(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const mode = n.mode || "ai";
  const exists = { requirement: n.reqIds, component: n.componentIds, file: n.filePaths };
  const findings = arr(raw.findings, c, "findings", (f, p) => {
    if (!isObj(f)) return void c.err(p, "must be an object");
    const cwe = typeof f.cwe === "string" && /^CWE-\d{1,5}$/i.test(f.cwe.trim()) ? f.cwe.trim().toUpperCase() : "";
    return {
      id: f.id,
      title: str(f.title, c, `${p}.title`, { max: 200 }),
      severity: oneOf(f.severity, c, `${p}.severity`, SEVERITIES, "medium"),
      category: str(f.category, c, `${p}.category`, { max: 100, optional: true }),
      description: str(f.description, c, `${p}.description`, { max: 900 }),
      affected: arr(f.affectedComponents ?? f.affected, c, `${p}.affected`, (a) => {
        const o = isObj(a) ? a : { ref: a };
        const ref = typeof o.ref === "string" ? o.ref.trim() : "";
        if (!ref) return undefined;
        const kind = oneOf(o.kind, c, `${p}.affected.kind`, ["requirement", "component", "file", "endpoint", "other"], "other");
        // verified: does the thing named by the model actually exist in the supplied artifacts? null = cannot be checked.
        const set = exists[kind];
        return { kind, ref: ref.slice(0, 160), referenceExists: set && set.size ? set.has(ref) : null };
      }, { max: 8 }),
      evidence: str(f.evidence, c, `${p}.evidence`, { max: 500, optional: true }),
      remediation: str(f.remediation, c, `${p}.remediation`, { max: 800 }),
      cwe,
      confidence: oneOf(f.confidence, c, `${p}.confidence`, ["low", "medium", "high"], "medium"),
      status: oneOf(f.status, c, `${p}.status`, ["open", "accepted", "fixed", "false_positive"], "open"),
      verification: "ai_analysis_unverified",
    };
  }, { max: 40 });
  assignIds(findings, "SEC", mode, c, "findings");
  const order = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));
  if (mode === "ai") findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return done(c, {
    summary: str(raw.summary, c, "summary", { max: 1200 }),
    scope: { requirements: true, architecture: !!n.hasArchitecture, code: !!n.hasCode, devops: !!n.hasDevops },
    findings,
    positives: strs(raw.positives, { max: 8, len: 300 }),
    counts: Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length])),
    verification: {
      type: "ai_analysis",
      scannerResults: null,
      disclosure: "These findings come from an AI model reading the requirements, architecture and code. No static-analysis (SAST), dependency, secret or dynamic scanner was run, so findings are unverified and may include false positives or miss real issues.",
    },
  });
}
const securitySummary = (x) => ({ findings: x.findings.length, ...x.counts });

// ------------------------------------------------------------------------------------------------ documentation
const DOC_KINDS = ["readme", "setup", "api", "technical", "user_guide", "contributing", "other"];

function documentation(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const fileList = files(raw.files ?? raw.documents, c, "files", {
    maxFiles: 8, maxFileChars: 30000, maxTotalChars: 100000,
    extra: (f, p) => ({ kind: oneOf(f.kind, c, `${p}.kind`, DOC_KINDS, "other") }),
  });
  if (fileList.length && !fileList.some((f) => /(^|\/)readme\.md$/i.test(f.path))) c.err("files", "must include a README.md");
  return done(c, { summary: str(raw.summary, c, "summary", { max: 800 }), files: fileList });
}
const documentationSummary = (x) => ({ documents: x.files.length, characters: x.files.reduce((a, f) => a + f.content.length, 0) });

// ------------------------------------------------------------------------------------------------ devops
const DEVOPS_KINDS = ["dockerfile", "compose", "ci", "env_template", "kubernetes", "script", "docs", "other"];

function devopsConfig(raw, n = {}) {
  const c = topLevel(raw);
  if (!c.ok) return fail(c);
  const fileList = files(raw.files, c, "files", {
    maxFiles: 12, maxFileChars: 15000, maxTotalChars: 80000,
    extra: (f, p) => ({ kind: oneOf(f.kind, c, `${p}.kind`, DEVOPS_KINDS, "other") }),
  });
  const envVars = arr(raw.environmentVariables, c, "environmentVariables", (e, p) => {
    if (!isObj(e)) return void c.err(p, "must be an object");
    const name = typeof e.name === "string" ? e.name.trim() : "";
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(name)) c.err(`${p}.name`, "must be UPPER_SNAKE_CASE");
    const example = str(e.example, c, `${p}.example`, { max: 200, optional: true });
    if (S.containsSecretLike(example)) c.err(`${p}.example`, "must be a placeholder, not a real secret");
    return { name, description: str(e.description, c, `${p}.description`, { max: 300 }), required: bool(e.required, true), secret: bool(e.secret, false), example };
  }, { max: 40 });
  const steps = arr(raw.deploymentSteps, c, "deploymentSteps", (s, p) => isObj(s) ? { title: str(s.title, c, `${p}.title`, { max: 160 }), commands: strs(s.commands, { max: 8, len: 250 }), notes: str(s.notes, c, `${p}.notes`, { max: 400, optional: true }) } : void c.err(p, "must be an object"), { min: 1, max: 15 }).map((s, i) => ({ order: i + 1, ...s }));
  return done(c, {
    summary: str(raw.summary, c, "summary", { max: 1000 }),
    prerequisites: strs(raw.prerequisites, { max: 10, len: 250 }),
    files: fileList,
    environmentVariables: envVars,
    deploymentSteps: steps,
    deployment: { status: "not_deployed", note: "These are generated configuration files and instructions. Nothing has been built, pushed or deployed by AI-Forge." },
  });
}
const devopsSummary = (x) => ({ files: x.files.length, environmentVariables: x.environmentVariables.length, deploymentSteps: x.deploymentSteps.length });

module.exports = {
  planning: { normalize: planning, summarize: planningSummary },
  architecture: { normalize: architecture, summarize: architectureSummary },
  source_code: { normalize: sourceCode, summarize: sourceCodeSummary },
  test_suite: { normalize: testSuite, summarize: testSummary },
  security_report: { normalize: securityReport, summarize: securitySummary },
  documentation: { normalize: documentation, summarize: documentationSummary },
  devops_config: { normalize: devopsConfig, summarize: devopsSummary },
};
