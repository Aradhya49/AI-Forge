import { API_BASE_URL, ApiError, UNAUTHORIZED_EVENT, tokenStorage } from "@/lib/api-client";
import type { ApiResponse } from "@/types";
import type { ConsistencyResult } from "@/types/consistency";
import type { ChangeImpactResult, RequirementsComparison } from "@/types/change-impact";
import type { ImpactResult, SyncReport, TraceCoverage, TraceGraph, TraceNodeDetail, TraceScope, TraceSyncStatus } from "@/types/traceability";

/** Small request helper (same auth + error handling as the other feature clients); keeps api-client.ts untouched. */
async function request<T>(path: string, options: { method?: string; json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = tokenStorage.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method: options.method ?? "GET", headers, body: options.json !== undefined ? JSON.stringify(options.json) : undefined });
  } catch {
    throw new ApiError("Cannot reach the AI-Forge server. Check that the backend is running and NEXT_PUBLIC_API_URL is correct.", 0, "NETWORK_ERROR");
  }
  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    payload = null;
  }
  if (!response.ok || !payload || payload.success === false) {
    const failure = payload && payload.success === false ? payload.error : undefined;
    if (response.status === 401 && typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(failure?.message ?? `Request failed with status ${response.status}.`, response.status, failure?.code ?? "UNKNOWN_ERROR", failure?.details);
  }
  return payload.data;
}

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/traceability`;

export const traceabilityApi = {
  status: (projectId: string) => request<TraceSyncStatus>(`${base(projectId)}/status`),
  sync: (projectId: string, mode: "backfill" | "rebuild") => request<SyncReport>(`${base(projectId)}/sync`, { method: "POST", json: { mode } }),
  graph: (projectId: string, scope: TraceScope) => request<TraceGraph>(`${base(projectId)}/graph?scope=${scope}`),
  node: (projectId: string, nodeKey: string) => request<TraceNodeDetail>(`${base(projectId)}/node?nodeKey=${encodeURIComponent(nodeKey)}`),
  impact: (projectId: string, nodeKey: string, scope: TraceScope) => request<ImpactResult>(`${base(projectId)}/impact?nodeKey=${encodeURIComponent(nodeKey)}&scope=${scope}`),
  coverage: (projectId: string, scope: TraceScope) => request<TraceCoverage>(`${base(projectId)}/coverage?scope=${scope}`),
  compareRequirements: (projectId: string, from: number, to: number) =>
    request<RequirementsComparison>(`/projects/${encodeURIComponent(projectId)}/requirements/compare?from=${from}&to=${to}`),
  changeImpact: (projectId: string, from: number, to: number, requirementId?: string) =>
    request<ChangeImpactResult>(`${base(projectId)}/change-impact?from=${from}&to=${to}${requirementId ? `&requirementId=${encodeURIComponent(requirementId)}` : ""}`),
  consistency: (projectId: string) => request<ConsistencyResult>(`${base(projectId)}/consistency`),
  whatIf: (projectId: string, requirementIds: string[], changeType: "modified" | "removed") =>
    request<ChangeImpactResult>(`${base(projectId)}/what-if`, { method: "POST", json: { requirementIds, changeType } }),
};
