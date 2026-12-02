const agents = new Map();

function register(agent) {
  if (agents.has(agent.type)) throw new Error(`Agent "${agent.type}" is already registered.`);
  agents.set(agent.type, agent);
}
const get = (type) => agents.get(type);
const list = () => [...agents.values()];

// Register built-in agents here. Future agents (planning, architecture, ...) are added with one line each.
register(require("./requirements/requirements.agent"));

module.exports = { register, get, list };
