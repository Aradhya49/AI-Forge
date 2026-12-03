import { API_BASE_URL, ApiError, UNAUTHORIZED_EVENT, tokenStorage } from "@/lib/api-client";
import type { ApiResponse } from "@/types";

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export interface SecurityFinding {
  id: string; title: string; severity: Severity; category: string; cwe?: string;
  description?: string; evidence: string; remediation: string; confidence?: string; status?: string;
  affectedFiles?: string[]; requirementIds?: string[];
  file?: string; line?: number; ruleId?: string; note?: string;
  origin: "ai_analysis" | "static_check"; verified: boolean; verification: string;
}
interface Counts { total: number; bySeverity: Record<string, number> }
export interface SecurityOverview {
  projectId: string;
  latest: { id: string; type: string; version: number; status: string; title: string; createdAt?: string; counts: { findings: number } } | null;
  approvedVersion: number | null;
  versions: unknown[];
  aiSummary: string | null;
  aiFindings: SecurityFinding[];
  staticChecks: { ran: boolean; sourceCodeVersion: number | null; filesScanned: number; rules: string[]; findings: SecurityFinding[] };
  verifiedVulnerabilities: { count: number; findings: SecurityFinding[]; note: string };
  summary: { aiFindings: Counts; staticFindings: Counts; verified: { total: number } };
  externalScannersExecuted: boolean;
  disclosure: string;
  stale: { isStale: boolean; reasons: { artifactType: string; usedVersion: number | null; currentVersion: number }[] };
  warnings: { code: string; message: string }[];
}

export async function fetchSecurity(id: string): Promise<SecurityOverview> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = tokenStorage.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/projects/${encodeURIComponent(id)}/security`, { headers });
  } catch {
    throw new ApiError("Cannot reach the AI-Forge server. Check that the backend is running and NEXT_PUBLIC_API_URL is correct.", 0, "NETWORK_ERROR");
  }
  let payload: ApiResponse<SecurityOverview> | null = null;
  try { payload = (await response.json()) as ApiResponse<SecurityOverview>; } catch { payload = null; }
  if (!response.ok || !payload || payload.success === false) {
    const failure = payload && payload.success === false ? payload.error : undefined;
    if (response.status === 401 && typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(failure?.message ?? `Request failed with status ${response.status}.`, response.status, failure?.code ?? "UNKNOWN_ERROR", failure?.details);
  }
  return payload.data;
}
