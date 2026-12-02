/**
 * Builds the context handed to an agent. This is the single seam for future capabilities:
 *  - RAG: register a knowledge provider; its snippets appear in `ctx.knowledge` and the prompt.
 *  - Multi-agent orchestration (Phase 3B): the execution service resolves the APPROVED upstream artifacts of an agent
 *    (see specialized/artifact-agent.js) and passes them in as `ctx.upstream`; `loadUpstream` stays as the fallback.
 * RAG is not implemented; `ctx.knowledge` is still an empty array unless a provider is registered.
 */
const knowledgeProviders = [];

/** provider: async ({ project, phase, input }) => [{ source: string, text: string }] */
function registerKnowledgeProvider(provider) {
  knowledgeProviders.push(provider);
}

async function loadKnowledge(args) {
  const out = [];
  for (const provider of knowledgeProviders) out.push(...(await provider(args)));
  return out;
}

// eslint-disable-next-line no-unused-vars
async function loadUpstream(execution) {
  return []; // reserved for multi-agent orchestration
}

async function buildContext({ project, workflow, phase, input, execution, user, upstream, fingerprint }) {
  return {
    project: { id: String(project._id), name: project.name, description: project.description || "", methodology: project.methodology },
    workflow: { methodology: workflow.methodology, cycle: workflow.cycle, revision: workflow.revision },
    phase: { id: phase.id, name: phase.name, gate: phase.gate },
    input,
    user: { id: String(user._id), name: user.name },
    execution: { id: String(execution._id), orchestrationId: execution.orchestrationId ? String(execution.orchestrationId) : null },
    fingerprint: fingerprint || "",
    knowledge: await loadKnowledge({ project, phase, input }),
    upstream: upstream || (await loadUpstream(execution)),
  };
}

module.exports = { buildContext, registerKnowledgeProvider };
