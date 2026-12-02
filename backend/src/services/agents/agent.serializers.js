const { summarize } = require("./requirements/requirements.schema");
const iso = (d) => (d ? new Date(d).toISOString() : undefined);

function toExecutionDTO(e) {
  const dto = {
    id: String(e._id),
    projectId: String(e.projectId),
    agentType: e.agentType,
    phaseId: e.phaseId,
    phaseName: e.phaseName || "",
    cycle: e.cycle,
    methodology: e.methodology || "",
    status: e.status,
    input: { description: e.input?.description ?? "", additionalInput: e.input?.additionalInput ?? "" },
    output: e.output || null,
    orchestrationId: e.orchestrationId ? String(e.orchestrationId) : null,
    retryOfExecutionId: e.retryOfExecutionId ? String(e.retryOfExecutionId) : null,
    inputArtifacts: (e.inputArtifacts || []).map((a) => ({ type: a.type, id: a.id, version: a.version, status: a.status })),
    error: e.error && e.error.message ? { code: e.error.code || "AGENT_FAILED", message: e.error.message } : null,
    startedBy: e.startedByName || "",
    provider: e.provider,
    model: e.model,
    startedAt: iso(e.startedAt),
    completedAt: iso(e.completedAt),
    durationMs: e.durationMs ?? null,
  };
  return dto;
}

function baseSet(d) {
  return {
    id: String(d._id),
    projectId: String(d.projectId),
    version: d.version,
    parentVersion: d.parentVersion ?? null,
    status: d.status,
    source: d.source,
    executionId: d.executionId ? String(d.executionId) : null,
    phaseId: d.phaseId,
    cycle: d.cycle,
    methodology: d.methodology,
    note: d.note || "",
    createdByName: d.createdByName || "",
    createdAt: iso(d.createdAt),
    approvedByName: d.approvedByName,
    approvedAt: iso(d.approvedAt),
    contentHash: d.contentHash,
    provider: d.provider,
    model: d.model,
  };
}

const toRequirementSetDTO = (d) => ({ ...baseSet(d), content: d.content, counts: summarize(d.content || {}) });
const toRequirementSummaryDTO = (d) => ({ ...baseSet(d), counts: d.content ? summarize(d.content) : undefined });

module.exports = { toExecutionDTO, toRequirementSetDTO, toRequirementSummaryDTO };
