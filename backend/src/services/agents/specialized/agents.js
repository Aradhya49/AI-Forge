const ArtifactAgent = require("./artifact-agent");
const schemas = require("./schemas");
const { PROMPT_VERSION, buildMessages } = require("./prompts");

/**
 * The seven Phase 3B agents. Phase patterns cover the phase names of all seven methodology templates
 * (see services/workflow.engine.js); a custom hybrid phase that matches NO agent accepts any of them.
 *
 *   agile_scrum  Product backlog | Sprint planning | Development | Testing | Sprint review | Retrospective
 *   waterfall    Requirements | System design | Implementation | Integration testing | Acceptance | Deployment | Maintenance
 *   v_model      Requirements | System design | Architecture | Module design | Implementation | Unit/Integration/System verification | Acceptance
 *   spiral       Objectives | Risk assessment | Prototype | Evaluation
 *   iterative    Initial requirements | Design | Implementation | Evaluation | Refinement
 *   incremental  Scope and priorities | Increment design | Implementation | Integration testing | Increment acceptance | Delivery
 *   hybrid       Requirements | Planning | Development | Verification | Release approval | Delivery
 */
const def = (cfg) => new ArtifactAgent({ promptVersion: PROMPT_VERSION, ...cfg });

const planning = def({
  type: "planning",
  label: "Planning Agent",
  description: "Turns approved requirements into prioritised tasks, milestones, dependencies, sprint/iteration plans and rough LLM-produced effort estimates (not ML predictions).",
  artifactType: "planning",
  phasePattern: /planning|system design|increment design|^design$|risk assessment/i,
  phaseHint: "Sprint planning, Planning, System design, Increment design, Design, Risk assessment",
  required: ["requirements"],
  schema: schemas.planning,
  buildMessages: (ctx) => buildMessages("planning", ctx),
});

const architecture = def({
  type: "architecture",
  label: "Architecture Agent",
  description: "Designs the system architecture: components, technology recommendations, database schema, API specification and architecture decisions.",
  artifactType: "architecture",
  phasePattern: /design|architecture|prototype|planning/i,
  phaseHint: "System design, Architecture, Module design, Design, Increment design, Prototype, Sprint planning, Planning",
  required: ["requirements"],
  optional: ["planning"],
  schema: schemas.architecture,
  buildMessages: (ctx) => buildMessages("architecture", ctx),
});

const codeGeneration = def({
  type: "code_generation",
  label: "Code Generation Agent",
  description: "Generates source code files (with paths, dependencies and setup instructions) from approved requirements and architecture. Code is never executed by AI-Forge.",
  artifactType: "source_code",
  phasePattern: /implementation|development|prototype|refinement/i,
  phaseHint: "Implementation, Development, Prototype, Refinement",
  required: ["requirements", "architecture"],
  optional: ["planning"],
  large: true,
  schema: schemas.source_code,
  buildMessages: (ctx) => buildMessages("code_generation", ctx),
});

const testing = def({
  type: "testing",
  label: "Testing Agent",
  description: "Generates functional, unit, integration and edge-case tests linked to requirements and generated code. Tests are generated, not executed.",
  artifactType: "test_suite",
  phasePattern: /test|verification|evaluation|acceptance/i,
  phaseHint: "Testing, Integration testing, Unit/Integration/System verification, Verification, Evaluation, Acceptance",
  required: ["requirements", "source_code"],
  optional: ["architecture"],
  large: true,
  schema: schemas.test_suite,
  buildMessages: (ctx) => buildMessages("testing", ctx, { codeContent: true }),
});

const security = def({
  type: "security",
  label: "Security Agent",
  description: "Analyses requirements, architecture and generated code for potential security issues. Findings are AI analysis, not verified scanner results.",
  artifactType: "security_report",
  phasePattern: /risk assessment|test|verification|evaluation|review|acceptance|release/i,
  phaseHint: "Risk assessment, Testing, Verification, Evaluation, Sprint review, Acceptance, Release approval",
  required: ["requirements"],
  requireAnyOf: [["architecture", "source_code"]],
  optional: ["architecture", "source_code", "devops_config"],
  schema: schemas.security_report,
  buildMessages: (ctx) => buildMessages("security", ctx, { codeContent: true }),
});

const documentation = def({
  type: "documentation",
  label: "Documentation Agent",
  description: "Writes the README, setup instructions, API documentation and technical documentation from the actual project artifacts.",
  artifactType: "documentation",
  phasePattern: /documentation|review|retrospective|acceptance|evaluation|refinement|delivery|deployment|release|maintenance/i,
  phaseHint: "Sprint review, Retrospective, Acceptance, Evaluation, Refinement, Delivery, Deployment, Release approval, Maintenance",
  required: ["requirements", "architecture"],
  optional: ["planning", "source_code", "test_suite", "security_report", "devops_config"],
  large: true,
  schema: schemas.documentation,
  buildMessages: (ctx) => buildMessages("documentation", ctx),
});

const devops = def({
  type: "devops",
  label: "DevOps Agent",
  description: "Generates Dockerfiles, CI/CD configuration, environment variable templates and deployment instructions. It never deploys anything.",
  artifactType: "devops_config",
  phasePattern: /deploy|delivery|release|integration|acceptance|evaluation|prototype/i,
  phaseHint: "Deployment, Delivery, Release approval, Integration testing/verification, Acceptance, Evaluation, Prototype",
  required: ["requirements", "architecture"],
  optional: ["source_code"],
  large: true,
  schema: schemas.devops_config,
  buildMessages: (ctx) => buildMessages("devops", ctx),
});

// Order = dependency order, also used by the orchestrator.
module.exports = [planning, architecture, codeGeneration, testing, security, documentation, devops];
