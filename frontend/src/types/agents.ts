/** Mirrors backend/src/services/agents (see API_CONTRACT.md, "Phase 3A"). */

export type ExecutionStatus = "running" | "completed" | "failed";
export type RequirementSetStatus = "draft" | "approved" | "superseded";
export type Priority = "must" | "should" | "could" | "wont";
export type Level = "low" | "medium" | "high";

export interface AgentInfo {
  type: string;
  label: string;
  description: string;
  promptVersion: string;
}

export interface LlmStatus {
  provider: string;
  model: string | null;
  configured: boolean;
}

export interface AgentsResponse {
  agents: AgentInfo[];
  llm: LlmStatus;
}

export interface AgentExecution {
  id: string;
  projectId: string;
  agentType: string;
  phaseId: string;
  phaseName: string;
  cycle: number;
  methodology: string;
  status: ExecutionStatus;
  input: { description: string; additionalInput: string };
  output: {
    // requirements_analysis
    requirementSetVersion?: number;
    requirementSetId?: string;
    // Phase 3B agents
    artifactType?: string;
    artifactId?: string;
    version?: number;
    status: RequirementSetStatus;
    counts: Record<string, number>;
  } | null;
  orchestrationId?: string | null;
  retryOfExecutionId?: string | null;
  inputArtifacts?: { type: string; id: string; version: number; status: string }[];
  error: { code: string; message: string } | null;
  startedBy: string;
  provider?: string;
  model?: string;
  startedAt: string;
  completedAt?: string;
  durationMs: number | null;
}

export interface StartExecutionInput {
  agentType: string;
  phaseId: string;
  input: { description?: string; additionalInput?: string };
  /** Regenerate even when the inputs are unchanged (otherwise the server refuses with UP_TO_DATE and makes no AI call). */
  force?: boolean;
}

/** Every item has a stable server-assigned `id` (FR-001, NFR-002, ...). Unknown extra keys are preserved by the editor. */
export interface RequirementItem {
  id?: string;
  [field: string]: unknown;
}

export interface RequirementsContent {
  summary: string;
  objectives: RequirementItem[];
  functionalRequirements: RequirementItem[];
  nonFunctionalRequirements: RequirementItem[];
  userStories: RequirementItem[];
  acceptanceCriteria: RequirementItem[];
  assumptions: RequirementItem[];
  constraints: RequirementItem[];
  risks: RequirementItem[];
  ambiguities: RequirementItem[];
  clarificationQuestions: RequirementItem[];
}

export interface RequirementSetSummary {
  id: string;
  projectId: string;
  version: number;
  parentVersion: number | null;
  status: RequirementSetStatus;
  source: "ai" | "user_edit";
  executionId: string | null;
  phaseId?: string;
  cycle?: number;
  methodology?: string;
  note: string;
  createdByName: string;
  createdAt: string;
  approvedByName?: string;
  approvedAt?: string;
  contentHash: string;
  model?: string;
  counts?: Record<string, number>;
}

export interface RequirementSet extends RequirementSetSummary {
  content: RequirementsContent;
}

export interface RequirementsOverview {
  latest: RequirementSet | null;
  approved: RequirementSetSummary | null;
  versions: RequirementSetSummary[];
}

// ---------------------------------------------------------------- Phase 3B: artifacts and orchestration

export type ArtifactType = "planning" | "architecture" | "source_code" | "test_suite" | "security_report" | "documentation" | "devops_config";

export interface ArtifactReference {
  kind: "requirements" | "artifact";
  artifactType: string;
  artifactId: string;
  version: number;
  contentHash?: string;
  itemIds: string[];
}

export interface ArtifactSummary {
  id: string;
  projectId: string;
  type: ArtifactType;
  label: string;
  version: number;
  parentVersion: number | null;
  status: RequirementSetStatus;
  source: "ai" | "user_edit";
  sourceAgent: string;
  executionId: string | null;
  orchestrationId: string | null;
  phaseId?: string;
  phaseName?: string;
  cycle?: number;
  methodology?: string;
  title: string;
  note: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
  approvedByName?: string;
  approvedAt?: string;
  contentHash: string;
  model?: string;
  references: ArtifactReference[];
}

export interface ArtifactFile {
  path: string;
  language: string;
  purpose?: string;
  kind?: string;
  content: string;
}

export type ArtifactContent = Record<string, any>;

export interface Artifact extends ArtifactSummary {
  linkCount: number;
  counts?: Record<string, number>;
  content: ArtifactContent;
}

export interface ArtifactDetail {
  type: ArtifactType;
  label: string;
  latest: Artifact | null;
  approved: ArtifactSummary | null;
  versions: ArtifactSummary[];
}

export interface ArtifactOverviewItem {
  type: string;
  label: string;
  agentType: string;
  latest: { version: number; status: RequirementSetStatus; createdAt?: string; id?: string } | null;
  approvedVersion: number | null;
  versionCount: number;
  stale: { artifactType: string; usedVersion: number; currentApprovedVersion: number }[];
}

export interface OrchestratorAgent {
  agentType: string;
  label: string;
  artifactType: string;
  ready: boolean;
  missing: string[];
  inputs: { type: string; label: string; required: boolean; approvedVersion: number | null }[];
  latestVersion: number | null;
  latestStatus: RequirementSetStatus | null;
  upToDate: boolean;
}

export interface OrchestratorPhase {
  phaseId: string;
  name: string;
  status: string;
  gate: boolean;
  requirementsPhase: boolean;
  agents: OrchestratorAgent[];
}

export interface OrchestrationStep {
  agentType: string;
  label: string;
  status: "pending" | "running" | "completed" | "failed" | "blocked" | "skipped";
  executionId: string | null;
  artifactId: string | null;
  artifactType?: string;
  artifactVersion?: number;
  blockedBy: string[];
  error: { code: string; message: string } | null;
  attempts: number;
  startedAt?: string;
  completedAt?: string;
}

export interface Orchestration {
  id: string;
  projectId: string;
  phaseId: string;
  phaseName: string;
  cycle: number;
  methodology: string;
  status: "running" | "waiting" | "failed" | "completed";
  startedBy: string;
  startedAt: string;
  updatedAt?: string;
  completedAt?: string;
  steps: OrchestrationStep[];
}

export interface OrchestratorPlan {
  initialized: boolean;
  cycle: number | null;
  phases: OrchestratorPhase[];
  lastOrchestration: Orchestration | null;
}
