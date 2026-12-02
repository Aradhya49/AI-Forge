import type {
  AgentExecution,
  AgentsResponse,
  ApiResponse,
  Artifact,
  ArtifactContent,
  ArtifactDetail,
  ArtifactOverviewItem,
  Orchestration,
  OrchestratorPlan,
  AuthResponse,
  CreateProjectInput,
  DashboardResponse,
  LoginInput,
  Paginated,
  Project,
  RegisterInput,
  RequirementSet,
  RequirementsContent,
  RequirementsOverview,
  StartExecutionInput,
  UpdateProjectInput,
  User,
} from "@/types";

/** Base URL of the Express API, e.g. http://localhost:5000/api */
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api").replace(/\/+$/, "");

const TOKEN_KEY = "aiforge.token";
export const UNAUTHORIZED_EVENT = "aiforge:unauthorized";

/**
 * JWT storage. localStorage is used for the prototype. For production hardening,
 * prefer an httpOnly, Secure, SameSite cookie issued by the backend.
 */
export const tokenStorage = {
  get(): string | null {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string) {
    try {
      window.localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* storage unavailable */
    }
  },
  clear() {
    try {
      window.localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable */
    }
  },
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, string[]>;

  constructor(message: string, status: number, code: string, details?: Record<string, string[]>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isNetworkError() {
    return this.code === "NETWORK_ERROR";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Attach the JWT as a Bearer token. Defaults to true. */
  auth?: boolean;
  signal?: AbortSignal;
  query?: Record<string, string | number | undefined>;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, auth = true, signal, query } = options;

  const url = new URL(`${API_BASE_URL}${path}`, typeof window !== "undefined" ? window.location.origin : "http://localhost");
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = tokenStorage.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(
      "Cannot reach the AI-Forge server. Check that the backend is running and NEXT_PUBLIC_API_URL is correct.",
      0,
      "NETWORK_ERROR",
    );
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    const failure = payload && payload.success === false ? payload.error : undefined;
    if (response.status === 401 && auth && typeof window !== "undefined") {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw new ApiError(
      failure?.message ?? `Request failed with status ${response.status}.`,
      response.status,
      failure?.code ?? "UNKNOWN_ERROR",
      failure?.details,
    );
  }

  return payload.data;
}

import type { Workflow } from "@/types/workflow";

/** Downloads a generated artifact (authenticated). Returns the file as a Blob plus its suggested name. */
async function downloadFile(path: string): Promise<{ blob: Blob; filename: string }> {
  const token = tokenStorage.get();
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new ApiError("Cannot reach the AI-Forge server.", 0, "NETWORK_ERROR");
  }
  if (!response.ok) {
    let message = `Download failed with status ${response.status}.`;
    try { message = ((await response.json()) as { error?: { message?: string } }).error?.message ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, response.status, "DOWNLOAD_FAILED");
  }
  const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
  return { blob: await response.blob(), filename: match?.[1] ?? "download" };
}

/** Centralised, typed API surface. Contracts are documented in API_CONTRACT.md. */
export const api = {
  workflow: {
    get: (id:string) => request<Workflow|null>(`/projects/${encodeURIComponent(id)}/workflow`),
    mutate: (id:string, body:{action:string;phaseId?:string;revision?:number;custom?:string[]}) => request<Workflow>(`/projects/${encodeURIComponent(id)}/workflow`, {method:'POST',body}),
  },
    dashboard: {
    get: () => request<DashboardResponse>("/dashboard"),
  },
  agents: {
    list: () => request<AgentsResponse>("/agents"),
    start: (projectId: string, input: StartExecutionInput) =>
      request<AgentExecution>(`/projects/${encodeURIComponent(projectId)}/agent-executions`, { method: "POST", body: input }),
    executions: (projectId: string, agentType?: string) =>
      request<{ items: AgentExecution[] }>(`/projects/${encodeURIComponent(projectId)}/agent-executions`, { query: { agentType, limit: 10 } }),
    execution: (projectId: string, executionId: string) =>
      request<AgentExecution>(`/projects/${encodeURIComponent(projectId)}/agent-executions/${encodeURIComponent(executionId)}`),
    retry: (projectId: string, executionId: string) =>
      request<AgentExecution>(`/projects/${encodeURIComponent(projectId)}/agent-executions/${encodeURIComponent(executionId)}/retry`, { method: "POST" }),
  },
  artifacts: {
    overview: (projectId: string) => request<{ items: ArtifactOverviewItem[] }>(`/projects/${encodeURIComponent(projectId)}/artifacts`),
    get: (projectId: string, type: string) => request<ArtifactDetail>(`/projects/${encodeURIComponent(projectId)}/artifacts/${type}`),
    version: (projectId: string, type: string, version: number) =>
      request<Artifact>(`/projects/${encodeURIComponent(projectId)}/artifacts/${type}/versions/${version}`),
    save: (projectId: string, type: string, body: { baseVersion: number; content: ArtifactContent; note?: string }) =>
      request<Artifact>(`/projects/${encodeURIComponent(projectId)}/artifacts/${type}`, { method: "PUT", body }),
    approve: (projectId: string, type: string, version: number) =>
      request<Artifact>(`/projects/${encodeURIComponent(projectId)}/artifacts/${type}/versions/${version}/approve`, { method: "POST" }),
    download: (projectId: string, type: string, version: number, format?: "zip" | "md" | "json") =>
      downloadFile(`/projects/${encodeURIComponent(projectId)}/artifacts/${type}/versions/${version}/download${format ? `?format=${format}` : ""}`),
  },
  orchestrator: {
    plan: (projectId: string) => request<OrchestratorPlan>(`/projects/${encodeURIComponent(projectId)}/orchestrator`),
    start: (projectId: string, body: { phaseId: string; agentTypes?: string[] }) =>
      request<Orchestration>(`/projects/${encodeURIComponent(projectId)}/orchestrations`, { method: "POST", body }),
    get: (projectId: string, id: string) => request<Orchestration>(`/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(id)}`),
    list: (projectId: string) => request<{ items: Orchestration[] }>(`/projects/${encodeURIComponent(projectId)}/orchestrations`),
    resume: (projectId: string, id: string) =>
      request<Orchestration>(`/projects/${encodeURIComponent(projectId)}/orchestrations/${encodeURIComponent(id)}/continue`, { method: "POST" }),
  },
  requirements: {
    get: (projectId: string) => request<RequirementsOverview>(`/projects/${encodeURIComponent(projectId)}/requirements`),
    version: (projectId: string, version: number) =>
      request<RequirementSet>(`/projects/${encodeURIComponent(projectId)}/requirements/versions/${version}`),
    save: (projectId: string, body: { baseVersion: number; content: RequirementsContent; note?: string }) =>
      request<RequirementSet>(`/projects/${encodeURIComponent(projectId)}/requirements`, { method: "PUT", body }),
    approve: (projectId: string, version: number) =>
      request<RequirementSet>(`/projects/${encodeURIComponent(projectId)}/requirements/versions/${version}/approve`, { method: "POST" }),
  },
  auth: {
    login: (input: LoginInput) => request<AuthResponse>("/auth/login", { method: "POST", body: input, auth: false }),
    register: (input: RegisterInput) =>
      request<AuthResponse>("/auth/register", { method: "POST", body: input, auth: false }),
    forgotPassword: (email: string) =>
      request<{ message: string }>("/auth/forgot-password", { method: "POST", body: { email }, auth: false }),
    me: () => request<User>("/auth/me"),
  },
  projects: {
    list: (query?: { page?: number; pageSize?: number; status?: string }) =>
      request<Paginated<Project>>("/projects", { query }),
    get: (id: string) => request<Project>(`/projects/${encodeURIComponent(id)}`),
    create: (input: CreateProjectInput) => request<Project>("/projects", { method: "POST", body: input }),
    update: (id: string, input: UpdateProjectInput) =>
      request<Project>(`/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) => request<{ id: string }>(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
};
