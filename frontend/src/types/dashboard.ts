import type { Project, ProjectStatus, SdlcMethodology } from "./project";

export type ApprovalKind =
  "Requirements" | "Architecture" | "Test plan" | "Release";

export interface PendingApproval {
  id: string;
  title: string;
  kind: ApprovalKind;
  projectName: string;
  requestedBy: string;
  requestedAtLabel: string;
  /** Present for items backed by a project artifact (Phase 3A). */
  projectId?: string;
}

export type AgentRunStatus = "running" | "completed" | "waiting" | "failed";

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

export interface DashboardStats {
  totalProjects: number;
  activeProjects: number;
  byStatus: Record<ProjectStatus, number>;
  byMethodology: Record<SdlcMethodology, number>;
  methodologiesInUse: SdlcMethodology[];
}

export interface DashboardResponse extends DashboardData {
  stats: DashboardStats;
}