export type SdlcMethodology =
  | "agile_scrum"
  | "waterfall"
  | "v_model"
  | "spiral"
  | "iterative"
  | "incremental"
  | "hybrid";

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "archived";

export interface Project {
  id: string;
  name: string;
  description: string;
  methodology: SdlcMethodology;
  status: ProjectStatus;
  ownerId: string;
  memberIds: string[];
  /** Name of the current methodology phase, e.g. "Requirements" or "Sprint 2". Optional until the backend provides it. */
  currentPhase?: string;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  methodology: SdlcMethodology;
}

export type UpdateProjectInput = Partial<CreateProjectInput> & { status?: ProjectStatus };

export const METHODOLOGY_LABELS: Record<SdlcMethodology, string> = {
  agile_scrum: "Agile/Scrum",
  waterfall: "Waterfall",
  v_model: "V-Model",
  spiral: "Spiral",
  iterative: "Iterative",
  incremental: "Incremental",
  hybrid: "Hybrid/Custom",
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
};
