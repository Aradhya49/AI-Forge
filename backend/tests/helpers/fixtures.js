// Test fixtures: stubs the User and Project lookups (so the REAL auth middleware, authorization rules, routes,
// services and validators run) and builds sample data. Used ONLY by automated tests.
const jwt = require("jsonwebtoken");
const { oid } = require("./memory-repos");

const query = (result) => {
  const q = { sort: () => q, limit: () => q, select: () => q, lean: () => q, then: (res, rej) => Promise.resolve(result).then(res, rej) };
  return q;
};

function installStubs({ users, projects }) {
  const User = require("../../src/models/User");
  const Project = require("../../src/models/Project");
  User.findById = (id) => query(users.find((u) => String(u._id) === String(id)) || null);
  Project.findById = (id) => query(projects.find((p) => String(p._id) === String(id)) || null);
  Project.find = () => query(projects.map((p) => ({ _id: p._id, name: p.name, ...p })));
  Project.aggregate = () => Promise.resolve([]);
}

const makeUser = (name, role = "developer") => ({ _id: oid(), name, email: `${name.toLowerCase()}@example.com`, role });
const tokenFor = (user) => jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });

const phase = (id, name, status, gate = false) => ({ id, name, status, gate, dependsOn: [] });
function makeProject(owner, overrides = {}) {
  return {
    _id: oid(),
    name: "Sample Project",
    description: "A web platform where small clinics manage appointments, patient reminders and billing.",
    methodology: "waterfall",
    status: "active",
    ownerId: owner._id,
    memberIds: [],
    workflow: {
      methodology: "waterfall",
      cycle: 1,
      revision: 3,
      history: [],
      phases: [phase("1-1", "Requirements", "active", true), phase("1-2", "System design", "pending", true), phase("1-3", "Implementation", "pending")],
    },
    ...overrides,
  };
}

/** A valid model response (temporary ids on purpose: the server must re-number them). */
const validModelOutput = () => ({
  summary: "A clinic appointment and billing platform.",
  objectives: [{ id: "OBJ-1", text: "Reduce missed appointments." }],
  functionalRequirements: [
    { id: "FR-1", title: "Book appointment", description: "The system shall let staff book appointments.", priority: "Must have" },
    { id: "FR-2", title: "Send reminders", description: "The system shall send appointment reminders.", priority: "should" },
  ],
  nonFunctionalRequirements: [{ id: "NFR-1", category: "Security", description: "Patient data shall be encrypted at rest.", priority: "must", metric: "AES-256" }],
  userStories: [{ id: "US-1", role: "receptionist", goal: "book an appointment", benefit: "patients are scheduled quickly", priority: "must", requirementIds: ["FR-1"] }],
  acceptanceCriteria: [{ id: "AC-1", targetId: "FR-1", given: "a free slot", when: "staff books it", then: "the slot is reserved" }],
  assumptions: [{ id: "AS-1", text: "Clinics have internet access." }],
  constraints: [],
  risks: [{ id: "RK-1", description: "Reminder delivery may fail.", likelihood: "medium", impact: "high", relatedIds: ["FR-2", "FR-99"] }],
  ambiguities: [{ id: "AM-1", text: "Which reminder channels?", relatedIds: ["FR-2"] }],
  clarificationQuestions: [{ id: "Q-1", question: "Is SMS required?", relatedIds: ["AM-1"] }],
});

/** Valid model outputs for the seven Phase 3B agents (temporary ids on purpose; the server renumbers them). */
const phase3bOutputs = () => ({
  planning: {
    summary: "Plan for the clinic platform.",
    assumptions: ["One team of three developers."],
    milestones: [{ id: "M1", title: "Booking MVP", description: "Appointments work end to end." }],
    tasks: [
      { id: "T1", title: "Appointment API", description: "CRUD for appointments", type: "backend", priority: "Must have", requirementIds: ["FR-001", "FR-404"], milestoneId: "M1", estimate: { hours: 16, confidence: "medium", rationale: "Similar CRUD work" } },
      { id: "T2", title: "Reminder job", type: "backend", priority: "should", requirementIds: ["FR-002"], dependsOn: ["T1"], milestoneId: "M1", estimate: { hours: 10, confidence: "low", rationale: "Provider unknown" } },
    ],
    sprints: [{ id: "S1", name: "Sprint 1", kind: "sprint", goal: "Booking", durationDays: 14, taskIds: ["T1", "T2"] }],
    risks: [{ id: "R1", description: "SMS provider cost", mitigation: "Start with email" }],
  },
  architecture: {
    summary: "Modular monolith with an SPA.",
    style: "Modular monolith",
    components: [
      { id: "C1", name: "Web app", type: "frontend", responsibility: "UI", technologies: ["Next.js"], dependsOn: ["C2"], requirementIds: ["FR-001"] },
      { id: "C2", name: "API", type: "backend", responsibility: "Business logic", technologies: ["Express"], requirementIds: ["FR-001", "FR-002"] },
    ],
    techStack: [{ layer: "Database", choice: "MongoDB", rationale: "Flexible documents", alternatives: ["PostgreSQL"] }],
    dataModel: [{ id: "E1", name: "Appointment", fields: [{ name: "slot", type: "date", required: true }], relations: [] }],
    apiEndpoints: [{ id: "A1", method: "post", path: "/api/appointments", description: "Book", auth: "required", componentId: "C2", requirementIds: ["FR-001"] }],
    decisions: [{ id: "D1", title: "Use a monolith", context: "Small team", decision: "Single deployable", consequences: "Simple ops" }],
    nfrAddressing: [{ requirementId: "NFR-001", approach: "Encrypt at rest" }],
    diagram: "graph TD; Web-->API",
  },
  code_generation: {
    summary: "Express API for appointments.",
    stack: { language: "JavaScript", framework: "Express", runtime: "Node 22" },
    files: [
      { path: "backend/src/server.js", purpose: "Entry", requirementIds: ["FR-001"], componentIds: ["CMP-002"], content: "const express = require('express');\nconst app = express();\napp.listen(5000);\n" },
      { path: "backend/package.json", content: '{"name":"clinic","version":"1.0.0"}' },
      { path: "backend/.env.example", content: "PORT=5000\nMONGODB_URI=mongodb+srv://<user>:<password>@cluster.example.net/db\n" },
    ],
    dependencies: [{ name: "express", version: "^4.19.0", purpose: "HTTP" }],
    setupInstructions: ["cd backend", "npm install"],
    runInstructions: ["node src/server.js"],
    // A model claiming it executed the code must be ignored:
    execution: { status: "passed" },
  },
  testing: {
    summary: "Tests for booking.",
    strategy: "Unit and API tests.",
    framework: "node:test",
    files: [{ path: "backend/tests/appointments.test.js", content: "const test = require('node:test');\n" }],
    cases: [
      { id: "TC1", title: "Book a free slot", type: "functional", steps: ["POST /api/appointments"], expected: "201", priority: "must", requirementIds: ["FR-001"], codeFilePaths: ["backend/src/server.js", "backend/src/ghost.js"], testFilePath: "backend/tests/appointments.test.js", automated: true },
      { id: "TC2", title: "Double booking rejected", type: "edge_case", steps: ["Book same slot twice"], expected: "409", priority: "must", requirementIds: ["FR-001"] },
      { id: "TC3", title: "Reminder is sent", type: "integration", steps: ["Trigger job"], expected: "Email queued", priority: "should", requirementIds: ["FR-002"] },
    ],
    // Must be ignored; only the server decides execution facts:
    execution: { status: "passed", results: { passed: 3 } },
  },
  security: {
    summary: "Several issues.",
    findings: [
      { id: "F1", title: "No rate limiting", severity: "Low", category: "Availability", description: "Booking endpoint can be flooded.", affectedComponents: [{ kind: "file", ref: "backend/src/server.js" }, { kind: "file", ref: "backend/src/ghost.js" }], evidence: "server.js has no limiter", remediation: "Add express-rate-limit", cwe: "CWE-770", confidence: "medium" },
      { id: "F2", title: "Unauthenticated booking", severity: "HIGH", description: "No auth middleware.", affectedComponents: [{ kind: "component", ref: "CMP-002" }], remediation: "Require JWT", cwe: "not-a-cwe" },
    ],
    positives: ["Uses environment variables"],
  },
  documentation: {
    summary: "Docs",
    files: [
      { path: "README.md", kind: "readme", content: "# Clinic\nTests have not been executed.\n" },
      { path: "docs/API.md", kind: "api", content: "# API\nPOST /api/appointments\n" },
    ],
  },
  devops: {
    summary: "Docker and CI",
    prerequisites: ["Docker 24+"],
    files: [
      { path: "Dockerfile", kind: "dockerfile", content: "FROM node:22-alpine\nWORKDIR /app\nCMD [\"node\",\"src/server.js\"]\n" },
      { path: ".env.example", kind: "env_template", content: "MONGODB_URI=mongodb+srv://<user>:<password>@cluster.example.net/db\n" },
    ],
    environmentVariables: [{ name: "MONGODB_URI", description: "Database", required: true, secret: true, example: "mongodb+srv://<user>:<password>@host/db" }],
    deploymentSteps: [{ title: "Build image", commands: ["docker build -t clinic ."] }],
    // Must be ignored:
    deployment: { status: "deployed" },
  },
});

/** Fake provider that answers according to which agent's system prompt it receives. `overrides` replaces an agent's output. */
const routedProvider = (overrides = {}, onCall = () => {}) => {
  const outputs = { ...phase3bOutputs(), ...overrides };
  return {
    describe: () => ({ provider: "fake", model: "fake-model", configured: true }),
    complete: async ({ messages }) => {
      const sys = messages[0].content;
      const key = sys.includes("Requirements Analysis Agent") ? "requirements" : sys.includes("Planning Agent") ? "planning" : sys.includes("Architecture Agent") ? "architecture" : sys.includes("Code Generation Agent") ? "code_generation" : sys.includes("Testing Agent") ? "testing" : sys.includes("Security Agent") ? "security" : sys.includes("Documentation Agent") ? "documentation" : "devops";
      onCall(key, messages);
      const out = key === "requirements" ? validModelOutput() : outputs[key];
      if (out instanceof Error) throw out;
      return { content: JSON.stringify(typeof out === "function" ? out() : out), model: "fake-model", usage: { total_tokens: 1 } };
    },
  };
};

const fakeProvider = (completeFn, configured = true) => ({
  describe: () => ({ provider: "fake", model: "fake-model", configured }),
  complete: completeFn,
});

module.exports = { installStubs, makeUser, makeProject, tokenFor, validModelOutput, fakeProvider, phase, phase3bOutputs, routedProvider };
