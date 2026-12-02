export type FindingSeverity = "high" | "medium" | "low";
export type FindingClassification = "confirmed_inconsistency" | "missing_traceability";
export type FindingType =
  | "stale_downstream_artifact" | "requirement_without_implementation" | "requirement_without_test" | "unlinked_artifact"
  | "reference_to_removed_requirement" | "reference_to_unknown_requirement" | "invalid_artifact_reference"
  | "missing_upstream_artifact" | "circular_dependency";

export interface ConsistencyArtifact {
  artifactType?: string; itemId?: string; entityKey?: string; nodeKey?: string; version?: number; title?: string;
}
export interface ConsistencyFinding {
  id: string;
  type: FindingType;
  severity: FindingSeverity;
  classification: FindingClassification;
  artifact: ConsistencyArtifact;
  evidence: Record<string, unknown>;
  recommendedAction: string;
}
export interface ConsistencySummary {
  totalFindings: number;
  bySeverity: Record<FindingSeverity, number>;
  byType: Record<string, number>;
  byClassification: Record<FindingClassification, number>;
  overallSeverity: FindingSeverity | "none";
  consistent: boolean;
}
export interface ConsistencyResult {
  projectId: string;
  readOnly: boolean;
  summary: ConsistencySummary;
  findings: ConsistencyFinding[];
  method?: { type: string; note?: string };
}
