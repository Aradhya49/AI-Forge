const { LABELS } = require("./upstream.service");

const iso = (d) => (d ? new Date(d).toISOString() : undefined);

function baseArtifact(d) {
  return {
    id: String(d._id),
    projectId: String(d.projectId),
    type: d.type,
    label: LABELS[d.type] || d.type,
    version: d.version,
    parentVersion: d.parentVersion ?? null,
    status: d.status,
    source: d.source,
    sourceAgent: d.sourceAgent || "",
    executionId: d.executionId ? String(d.executionId) : null,
    orchestrationId: d.orchestrationId ? String(d.orchestrationId) : null,
    phaseId: d.phaseId,
    phaseName: d.phaseName,
    cycle: d.cycle,
    methodology: d.methodology,
    title: d.title || "",
    note: d.note || "",
    createdByName: d.createdByName || "",
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
    approvedByName: d.approvedByName,
    approvedAt: iso(d.approvedAt),
    contentHash: d.contentHash,
    provider: d.provider,
    model: d.model,
    references: (d.references || []).map((r) => ({ kind: r.kind, artifactType: r.artifactType, artifactId: String(r.artifactId), version: r.version, contentHash: r.contentHash, itemIds: r.itemIds || [] })),
  };
}

/** summarize(content) is supplied by the caller (schema.summarize) so this file does not depend on the registry. */
const toArtifactDTO = (d, summarize) => ({ ...baseArtifact(d), linkCount: (d.links || []).length, counts: d.content && summarize ? summarize(d.content) : undefined, content: d.content });
const toArtifactSummaryDTO = (d) => ({ ...baseArtifact(d) });

module.exports = { toArtifactDTO, toArtifactSummaryDTO };
