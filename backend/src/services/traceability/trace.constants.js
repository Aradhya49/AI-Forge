/** Phase 5A constants: node / edge vocabularies, SDLC phases, and the impact-direction table. Domain independent. */

const NODE_TYPES = ["requirement", "user_story", "acceptance_criterion", "task", "component", "data_entity", "api_endpoint", "source_file", "test_case", "test_file", "security_finding", "documentation", "deployment_artifact"];
const EDGE_TYPES = ["IMPLEMENTS", "DEPENDS_ON", "TESTS", "VALIDATES", "DOCUMENTS", "DERIVED_FROM", "MITIGATES", "DEPLOYS", "AFFECTS"];

/** Canonical SDLC phase of each artifact type (independent from the project's methodology-specific phase names). */
const ARTIFACT_PHASE = { requirements: "requirements", planning: "planning", architecture: "design", source_code: "implementation", test_suite: "testing", security_report: "security", documentation: "documentation", devops_config: "deployment" };
const PHASE_ORDER = ["requirements", "planning", "design", "implementation", "testing", "security", "documentation", "deployment"];
const ARTIFACT_ORDER = ["requirements", "planning", "architecture", "source_code", "test_suite", "security_report", "documentation", "devops_config"];

/**
 * Every edge is stored as "source <TYPE> target", meaning the SOURCE relies on the TARGET (task IMPLEMENTS requirement).
 * A change therefore flows from the TARGET to the SOURCE ("reverse" = follow edges backwards). The table exists so a future
 * relationship type can declare the opposite flow without changing the traversal code.
 */
const IMPACT_FLOW = Object.fromEntries(EDGE_TYPES.map((t) => [t, "target_to_source"]));
/** Strong functional coupling: used by the severity rules. */
const HARD_EDGE_TYPES = new Set(["IMPLEMENTS", "DEPENDS_ON", "DEPLOYS"]);

const MAX_SCOPE_NODES = 20000;

module.exports = { NODE_TYPES, EDGE_TYPES, ARTIFACT_PHASE, PHASE_ORDER, ARTIFACT_ORDER, IMPACT_FLOW, HARD_EDGE_TYPES, MAX_SCOPE_NODES };
