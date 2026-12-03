import { API_BASE_URL, ApiError, UNAUTHORIZED_EVENT, tokenStorage } from "@/lib/api-client";
import type { ApiResponse } from "@/types";

/** Mirrors backend /projects/:id/research/* (research.service.js, ml-reports.service.js, rag-experiment.js, impact-experiment.js). */
export type ExperimentStatus = "pending" | "completed" | "failed";
export type Metrics = Record<string, number | string | null | undefined>;

export interface MlReport {
  id: string;
  task: "effort_estimation" | "defect_prediction";
  status: "completed" | "missing";
  reportFile: string;
  note?: string;
  source?: string;
  dataset?: {
    name?: string; originalRecords?: number | null; cleanRecords?: number | null; duplicatesRemoved?: number | null;
    conflictingRowsRemoved?: number | null; trainingRecords?: number | null; validationRecords?: number | null; testRecords?: number | null;
    splitMethod?: string | null; randomState?: number | null; trainingProjects?: unknown; validationProjects?: unknown; testProjects?: unknown; features?: unknown;
  };
  preprocessing?: string[];
  baselineModel?: string;
  trainedModels?: string[];
  selectedModel?: string | null;
  selectionMetric?: string;
  comparison?: {
    rows: Array<{ split: string; model: string; role: string; metrics: Metrics }>;
    testDelta: { metric: string; baseline: number; selected: number; difference: number; selectedBeatsBaseline: boolean | null; note?: string } | null;
    reportFlags: { beatsValidationBaseline: boolean | null; beatsTestBaseline: boolean | null };
  };
  limitations?: string[];
}
export interface MlResults { items: MlReport[]; reportsDirectory: string; retrained: boolean }

export interface CoverageDetail { found: number; total: number; coverage: number; perFact: Array<{ fact: string; found: boolean }> }
export interface RagSide { answer: string; latencyMs: number; model?: string; provider?: string; factualCoverage: CoverageDetail; contextProvided?: boolean }
export interface RagCaseResult {
  question: string; expectedFacts: string[];
  retrieval: { status: string; evidence: Array<{ documentId: string; documentTitle: string; chunkIndex: number; score: number; excerpt: string }> };
  withoutRag: RagSide; withRag: RagSide; coverageDifference: number;
}
export interface RagAggregate {
  cases: number; meanCoverageWithoutRag: number; meanCoverageWithRag: number; meanCoverageDifference: number;
  meanLatencyMsWithoutRag: number; meanLatencyMsWithRag: number; casesWhereRagCoveredMore: number; casesWhereRagCoveredLess: number; note?: string;
}
export interface PRF { predictedCount: number; truePositives: number; falsePositives: number; falseNegatives: number; precision: number; recall: number; f1: number; missed: string[]; spurious: string[] }
export interface ImpactCaseResult {
  requirementId: string; changeType: string; groundTruth: string[]; groundTruthNotInGraph?: string[]; candidateTruncated?: boolean;
  skipped?: boolean; reason?: string;
  llmOnly?: { latencyMs: number; unknownKeysReturned: string[]; metrics: PRF };
  graphAssisted?: { latencyMs: number; metrics: PRF };
}
export interface ImpactAvg { micro: { precision: number; recall: number; f1: number }; macro: { precision: number | null; recall: number | null; f1: number | null } }
export interface ImpactAggregate { casesScored: number; casesSkipped: number; llmOnly: ImpactAvg; graphAssisted: ImpactAvg; note?: string }

export interface Experiment<D = unknown, R = unknown, A = unknown> {
  id: string; projectId: string; type: "rag_effectiveness" | "change_impact"; status: ExperimentStatus; title: string;
  createdByName: string; createdAt: string; runAt: string | null; error: string | null; definition: D; aggregate: A | null; results?: R[] | null;
}
export type RagExperiment = Experiment<{ topK?: number; cases: Array<{ question: string; expectedFacts: string[] }> }, RagCaseResult, RagAggregate>;
export type ImpactExperiment = Experiment<{ cases: Array<{ requirementId: string; changeType: string; groundTruth: string[]; changeDescription: string }> }, ImpactCaseResult, ImpactAggregate>;

export interface ResearchSummary {
  methodology: { mlExperiments: string; ragEffectiveness: string; changeImpact: string };
  limitations: string[];
  history: Array<{ id: string; type: "rag_effectiveness" | "change_impact"; status: ExperimentStatus; title: string; createdAt: string; runAt: string | null; error: string | null }>;
}

async function request<T>(path: string, options: { method?: "GET" | "POST"; json?: unknown } = {}): Promise<T> {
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
  try { payload = (await response.json()) as ApiResponse<T>; } catch { payload = null; }
  if (!response.ok || !payload || payload.success === false) {
    const failure = payload && payload.success === false ? payload.error : undefined;
    if (response.status === 401 && typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(failure?.message ?? `Request failed with status ${response.status}.`, response.status, failure?.code ?? "UNKNOWN_ERROR", failure?.details);
  }
  return payload.data;
}

const base = (id: string) => `/projects/${encodeURIComponent(id)}/research`;
type Kind = "rag" | "impact";

export const researchApi = {
  ml: (id: string) => request<MlResults>(`${base(id)}/ml/results`),
  summary: (id: string) => request<ResearchSummary>(`${base(id)}/summary`),
  list: <T = Experiment>(id: string, kind: Kind) => request<{ items: T[] }>(`${base(id)}/${kind}/experiments`),
  get: <T = Experiment>(id: string, kind: Kind, eid: string) => request<T>(`${base(id)}/${kind}/experiments/${encodeURIComponent(eid)}`),
  define: <T = Experiment>(id: string, kind: Kind, body: unknown) => request<T>(`${base(id)}/${kind}/experiments`, { method: "POST", json: body }),
  run: <T = Experiment>(id: string, kind: Kind, eid: string) => request<T>(`${base(id)}/${kind}/experiments/${encodeURIComponent(eid)}/run`, { method: "POST" }),
  /** Authenticated download from the existing export endpoint. */
  async export(id: string, format: "json" | "csv"): Promise<{ blob: Blob; filename: string }> {
    const token = tokenStorage.get();
    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}${base(id)}/export?format=${format}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    } catch {
      throw new ApiError("Cannot reach the AI-Forge server.", 0, "NETWORK_ERROR");
    }
    if (!response.ok) {
      let message = `Export failed with status ${response.status}.`;
      try { message = ((await response.json()) as { error?: { message?: string } }).error?.message ?? message; } catch { /* not JSON */ }
      throw new ApiError(message, response.status, "EXPORT_FAILED");
    }
    const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
    return { blob: await response.blob(), filename: match?.[1] ?? `research.${format}` };
  },
};
