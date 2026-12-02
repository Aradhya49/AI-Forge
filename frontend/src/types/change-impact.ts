export type ChangeType = "added" | "removed" | "modified" | "unchanged";
export type Severity = "high" | "medium" | "low" | "none";

export interface CmpVersionMeta { version: number; status: string; source: string; createdAt: string | null; createdByName: string }
export interface CmpFieldChange { field: string; previous: unknown; updated: unknown }
export interface CmpItem { id: string; section: string; item?: Record<string, unknown>; changes?: CmpFieldChange[] }
export interface RequirementsComparison {
  projectId: string;
  from: CmpVersionMeta;
  to: CmpVersionMeta;
  summary: { added: number; removed: number; modified: number; unchanged: number };
  added: CmpItem[];
  removed: CmpItem[];
  modified: CmpItem[];
  unchanged: CmpItem[];
}

export interface PathStep {
  from?: string; to?: string; source?: string; target?: string; type?: string; edgeId?: string;
  evidence?: { origin?: string; inferenceRule?: string; evidence?: Record<string, unknown>; versionMismatch?: boolean };
  [k: string]: unknown;
}
export interface Cause { requirementId: string; changeType: string; depth: number; impactType: string; severity: Severity; rules: string[]; requirementVersionBasis: string[]; path: PathStep[] }
export interface AffectedArtifact {
  node: { id: string; nodeKey?: string; nodeType: string; title?: string; version?: number; entityKey?: string };
  entityKey: string; depth: number; impactType: "direct" | "indirect"; severity: Severity; existsInCurrentGraph?: boolean; causedBy: Cause[];
}
export interface ImpactRequirement {
  requirementId: string; changeType: string; title?: string; section?: string; notes?: string[]; missingTraceability: boolean;
  changes?: CmpFieldChange[];
  impact: { affected: Array<{ node: AffectedArtifact["node"]; entityKey: string; depth: number; impactType: string; severity: Severity; path: PathStep[] }>; truncated: boolean; summary: { direct: number; indirect: number; total: number; severity: Severity } };
}
export interface ImpactSummary { totalAffectedArtifacts: number; direct: number; indirect: number; severity: Severity; bySeverity: { high: number; medium: number; low: number } }
export interface ChangeImpactResult {
  mode: string; summary: ImpactSummary & Record<string, unknown>; requirements: ImpactRequirement[]; affectedArtifacts: AffectedArtifact[];
  requestedButNotChanged?: string[]; notFound?: string[]; changeType?: string; hypothetical?: boolean; persisted?: boolean;
  method?: { disclosure?: string };
}
