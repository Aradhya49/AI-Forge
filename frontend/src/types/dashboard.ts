import type { Project } from "./project";

/**
 * Frontend-only view models for the Phase 1A dashboard.
 * The backend contract for approvals and agent activity is NOT defined yet.
 */
export type ApprovalKind = "Requirements" | "Architecture" | "Test plan" | "Release";

export interface PendingApproval {
  id: string;
  title: string;
  kind: ApprovalKind;
  projectName: string;
  requestedBy: string;
  requestedAtLabel: string;
}

export type AgentRunStatus = "running" | "completed" | "waiting";

export interface AgentActivityItem {
  id: string;
  agent: string;
  action: string;
  projectName: string;
  status: AgentRunStatus;
  timeLabel: string;
}

export interface DashboardData {
  projects: Project[];
  approvals: PendingApproval[];
  activity: AgentActivityItem[];
}
