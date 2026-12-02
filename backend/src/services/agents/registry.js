const agents = new Map();

function register(agent) {
  if (agents.has(agent.type)) throw new Error(`Agent "${agent.type}" is already registered.`);
  agents.set(agent.type, agent);
}
const get = (type) => agents.get(type);
const list = () => [...agents.values()];

// Register built-in agents here. Future agents (planning, architecture, ...) are added with one line each.
register(require("./requirements/requirements.agent"));
for (const agent of require("./specialized/agents")) register(agent);

/** True when at least one agent recognises the phase name (used to let custom hybrid phases accept any specialised agent). */
const anyAgentMatches = (phase) => list().some((a) => (a.phasePattern ? a.phasePattern.test(phase.name) : /requirement|backlog|objective|scope and priorit/i.test(phase.name)));

module.exports = { register, get, list, anyAgentMatches };
