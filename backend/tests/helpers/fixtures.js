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

const fakeProvider = (completeFn, configured = true) => ({
  describe: () => ({ provider: "fake", model: "fake-model", configured }),
  complete: completeFn,
});

module.exports = { installStubs, makeUser, makeProject, tokenFor, validModelOutput, fakeProvider, phase };
