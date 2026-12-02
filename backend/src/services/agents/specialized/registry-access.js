// Thin indirection so artifact.service.js can reach the agent registry without a circular require at load time.
module.exports = {
  byArtifactType: (type) => {
    const agent = require("../registry").list().find((a) => a.artifactType === type);
    if (!agent) throw new Error(`No agent registered for artifact type ${type}`);
    return agent;
  },
};
