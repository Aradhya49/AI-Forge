/** Phase 5A: mirrors the /traceability API (see API_CONTRACT.md). */
export type TraceScope = "current" | "approved" | "all";
export type TraceStatus = "draft" | "approved" | "superseded";
export type Severity = "high" | "medium" | "low" | "none";

export interface TraceNode {
  id: string; // nodeKey, e.g. "requirements:FR-001@v1"
  entityKey: string;
  itemId: string;
  nodeType: string;
  artifactType: string;
  version: number;
  status: TraceStatus;
  phase: string;
  phaseName: string;
  title: string;
  attributes: Record<string, unknown>;
}
export interface TraceEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  origin: "explicit" | "inferred";
  inferenceRule: string;
  sourceVersion: number;
  targetVersion: number;
  resolvedTargetVersion?: number;
  versionMismatch?: boolean;
  provenance: Record<string, unknown>;
  evidence: Record<string, unknown>;
}
export interface TraceGraph {
  scope: TraceScope;
  truncated: boolean;
  nodes: TraceNode[];
  edges: TraceEdge[];
  totals: { nodes: number; edges: number; shownNodes: number; shownEdges: number };
  facets: { nodeTypes: string[]; phases: string[]; versions: number[]; statuses: string[]; artifactTypes: string[] };
}
export interface TraceNodeDetail {
  node: TraceNode;
  outgoing: (TraceEdge & { sourceTitle: string; targetTitle: string })[];
  incoming: (TraceEdge & { sourceTitle: string; targetTitle: string })[];
  versions: { nodeKey: string; version: number; status: TraceStatus; title: string }[];
}
export interface TraceSyncStatus {
  totals: { nodes: number; edges: number; artifactVersions: number };
  versions: { artifactType: string; version: number; status: string; nodes: number; edges: number; skipped: Record<string, number> }[];
  skippedReferences: Record<string, number>;
  lastSyncedAt: string | null;
  note: string;
}
export interface ImpactStep { from: string; to: string; edgeId: string; edgeType: string; origin: "explicit" | "inferred"; relation: string }
export interface ImpactItem {
  node: TraceNode;
  depth: number;
  impactType: "direct" | "indirect";
  severity: Exclude<Severity, "none">;
  rules: string[];
  shortestPathCount: number;
  path: ImpactStep[];
  versionMismatch: boolean;
}
export interface ImpactResult {
  scope: TraceScope;
  start: TraceNode;
  affected: ImpactItem[];
  truncated: boolean;
  maxDepth: number;
  summary: { direct: number; indirect: number; total: number; severity: Severity; bySeverity: Record<"high" | "medium" | "low", number> };
  affectedPhases: { phase: string; count: number }[];
  circularDependencies: string[][];
  recommendations: { action: "review" | "regenerate" | "retest"; artifactType: string; count: number; highSeverity: number; text: string; nodeIds: string[] }[];
  method: { type: string; algorithm: string; llmUsed: boolean; mlModelUsed: boolean; severityRules: { id: string; severity: string; text: string }[]; disclosure: string };
}
export interface TraceCoverage {
  scope: TraceScope;
  totals: { nodes: number; edges: number };
  requirements: {
    total: number; withImplementation: number; withTest: number; withDesignOrPlan: number;
    missingImplementation: number; missingTest: number; missingBoth: number;
    implementationPercent: number | null; testPercent: number | null; designOrPlanPercent: number | null;
    items: { nodeId: string; itemId: string; title: string; hasImplementation: boolean; hasDesignOrPlan: boolean; hasTest: boolean }[];
  };
  nodesByType: Record<string, number>;
  nodesByArtifact: Record<string, number>;
  nodesByStatus: Record<string, number>;
  edgesByType: Record<string, number>;
  edgesByOrigin: Record<string, number>;
  orphans: { count: number; percent: number | null; byType: Record<string, number>; items: TraceNode[] };
  droppedEdgesMissingTarget: number;
  definitions: Record<string, string>;
}
export interface SyncReport { mode: string; versionsSynced: number; statusesRefreshed: number; nodes: number; edges: number; skipped: Record<string, number> }

export const NODE_TYPE_LABELS: Record<string, string> = {
  requirement: "Requirement", user_story: "User story", acceptance_criterion: "Acceptance criterion", task: "Task", component: "Component",
  data_entity: "Data entity", api_endpoint: "API endpoint", source_file: "Source file", test_case: "Test case", test_file: "Test file",
  security_finding: "Security finding", documentation: "Documentation", deployment_artifact: "Deployment artifact",
};
export const PHASE_LABELS: Record<string, string> = { requirements: "Requirements", planning: "Planning", design: "Design", implementation: "Implementation", testing: "Testing", security: "Security", documentation: "Documentation", deployment: "Deployment" };
export const PHASE_ORDER = ["requirements", "planning", "design", "implementation", "testing", "security", "documentation", "deployment"];
export const NODE_TYPE_COLORS: Record<string, string> = {
  requirement: "#2563eb", user_story: "#0ea5e9", acceptance_criterion: "#14b8a6", task: "#8b5cf6", component: "#f59e0b", data_entity: "#d97706",
  api_endpoint: "#ea580c", source_file: "#16a34a", test_case: "#db2777", test_file: "#be185d", security_finding: "#dc2626", documentation: "#64748b", deployment_artifact: "#0f766e",
};
