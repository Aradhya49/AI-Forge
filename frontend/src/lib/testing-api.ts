import { API_BASE_URL, ApiError, UNAUTHORIZED_EVENT, tokenStorage } from "@/lib/api-client";
import type { ApiResponse } from "@/types";

export interface TestingArtifactSummary {
  id: string; type: string; label: string; version: number; status: string;
  title: string; createdAt?: string; approvedAt?: string;
  counts?: { cases: number; testFiles: number };
}
export interface TestingOverview {
  projectId: string;
  latest: (TestingArtifactSummary & { counts: { cases: number; testFiles: number } }) | null;
  approvedVersion: number | null;
  versions: TestingArtifactSummary[];
  summary: {
    totalTestCases: number;
    byCategory: Record<string, number>;
    byPriority: Record<string, number>;
    byExecutionStatus: Record<string, number>;
  };
  execution: { status: string; executedTests: number; note: string };
  measuredCodeCoverage: number | null;
  requirementCoverage: { requirementsInScope: number; requirementsCovered: number; percentage: number | null; basis: string };
  missingArtifacts: { type: string; reason: string }[];
  stale: { isStale: boolean; reasons: { artifactType: string; usedVersion: number; currentApprovedVersion: number }[] };
  consistency: { available: boolean; findings: { type?: string; message?: string; severity?: string }[] };
}
export interface TestCaseItem {
  id: string; title: string; type: string; priority: string; description: string;
  preconditions: string[]; steps: string[]; expected: string; requirementIds: string[];
  executionStatus: string;
}
export interface TestCasesResponse {
  projectId: string; version: number | null; status: string | null; generatedNotExecuted: boolean;
  execution: { status: string; note: string }; total: number; cases: TestCaseItem[];
}
export interface TestTraceability {
  projectId: string; testSuiteVersion: number | null; requirementsVersion: number | null; requirementsApproved: boolean;
  requirementLinks: { requirementId: string; title: string; testCaseIds: string[] }[];
  testCasesWithoutRequirement: string[]; unknownRequirementIds: string[];
  requirementsWithoutTests: { requirementId: string; title: string }[];
  coverage: TestingOverview["requirementCoverage"];
}

async function request<T>(path: string): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = tokenStorage.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { headers });
  } catch {
    throw new ApiError("Cannot reach the AI-Forge server. Check that the backend is running and NEXT_PUBLIC_API_URL is correct.", 0, "NETWORK_ERROR");
  }
  let payload: ApiResponse<T> | null = null;
  try { payload = (await response.json()) as ApiResponse<T>; } catch { payload = null; }
  if (!response.ok || !payload || payload.success === false) {
    const failure = payload && payload.success === false ? payload.error : undefined;
    if (response.status === 401 && typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(failure?.message ?? `Request failed with status ${response.status}.`, response.status, failure?.code ?? "UNKNOWN_ERROR", failure?.details);
  }
  return payload.data;
}

const base = (id: string) => `/projects/${encodeURIComponent(id)}/testing`;
export const testingApi = {
  overview: (id: string) => request<TestingOverview>(base(id)),
  cases: (id: string) => request<TestCasesResponse>(`${base(id)}/cases`),
  traceability: (id: string) => request<TestTraceability>(`${base(id)}/traceability`),
};
