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
  output: { requirementSetVersion: number; requirementSetId: string; status: RequirementSetStatus; counts: Record<string, number> } | null;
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
