import { API_BASE_URL, ApiError, UNAUTHORIZED_EVENT, tokenStorage } from "@/lib/api-client";
import type { ApiResponse } from "@/types";
import type {
  DefectFeaturesResponse,
  DefectPrediction,
  EffortPrediction,
  MlHealth,
  MlMetricsResponse,
  MlTasksResponse,
  RiskAssessment,
  RiskInput,
} from "@/types/ml";

/** Small request helper so the shared api-client.ts stays untouched. Reuses its base URL, JWT storage and ApiError. */
async function request<T>(path: string, options: { method?: "GET" | "POST"; json?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = tokenStorage.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.json !== undefined ? JSON.stringify(options.json) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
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
    const fallback =
      response.status === 404
        ? "This ML endpoint is not available on the backend yet."
        : `Request failed with status ${response.status}.`;
    throw new ApiError(failure?.message ?? fallback, response.status, failure?.code ?? (response.status === 404 ? "ML_ENDPOINT_NOT_FOUND" : "UNKNOWN_ERROR"), failure?.details);
  }
  return payload.data;
}

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/ml`;

export const mlApi = {
  health: (projectId: string) => request<MlHealth>(`${base(projectId)}/health`),
  metrics: (projectId: string) => request<MlMetricsResponse>(`${base(projectId)}/metrics`),
  defectFeatures: (projectId: string) => request<DefectFeaturesResponse>(`${base(projectId)}/defect/features`),
  tasks: (projectId: string) => request<MlTasksResponse>(`${base(projectId)}/tasks`),
  effort: (projectId: string, body: { title: string; description: string }) =>
    request<EffortPrediction>(`${base(projectId)}/effort`, { method: "POST", json: body }),
  defect: (projectId: string, metrics: Record<string, number>) =>
    request<DefectPrediction>(`${base(projectId)}/defect`, { method: "POST", json: { metrics } }),
  risk: (projectId: string, body: RiskInput) => request<RiskAssessment>(`${base(projectId)}/risk`, { method: "POST", json: body }),
};
