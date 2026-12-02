import { API_BASE_URL, ApiError, UNAUTHORIZED_EVENT, tokenStorage } from "@/lib/api-client";
import type { ApiResponse } from "@/types";
import type { KnowledgeCategory, KnowledgeChunk, KnowledgeDocument, KnowledgeDocumentDetail, KnowledgeStatus, SearchResponse } from "@/types/knowledge";

/** Own small request helper (multipart support) so the shared api-client.ts stays untouched. Reuses its token storage and ApiError. */
async function request<T>(path: string, options: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = tokenStorage.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.json !== undefined) headers["Content-Type"] = "application/json"; // for FormData the browser sets the multipart boundary
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.form ?? (options.json !== undefined ? JSON.stringify(options.json) : undefined),
    });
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

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/knowledge`;

export const knowledgeApi = {
  status: (projectId: string) => request<KnowledgeStatus>(`${base(projectId)}/status`),
  list: (projectId: string) => request<{ items: KnowledgeDocument[]; totalChunks: number }>(`${base(projectId)}/documents`),
  upload: (projectId: string, file: File, fields: { title?: string; category?: KnowledgeCategory }) => {
    const form = new FormData();
    form.append("file", file);
    if (fields.title?.trim()) form.append("title", fields.title.trim());
    if (fields.category) form.append("category", fields.category);
    return request<KnowledgeDocument>(`${base(projectId)}/documents`, { method: "POST", form });
  },
  addText: (projectId: string, body: { title: string; content: string; category?: KnowledgeCategory }) =>
    request<KnowledgeDocument>(`${base(projectId)}/text`, { method: "POST", json: body }),
  get: (projectId: string, docId: string) => request<KnowledgeDocumentDetail>(`${base(projectId)}/documents/${encodeURIComponent(docId)}`),
  chunks: (projectId: string, docId: string) => request<{ items: KnowledgeChunk[] }>(`${base(projectId)}/documents/${encodeURIComponent(docId)}/chunks`),
  remove: (projectId: string, docId: string) => request<{ deleted: boolean }>(`${base(projectId)}/documents/${encodeURIComponent(docId)}`, { method: "DELETE" }),
  reprocess: (projectId: string, docId: string) => request<KnowledgeDocument>(`${base(projectId)}/documents/${encodeURIComponent(docId)}/reprocess`, { method: "POST" }),
  search: (projectId: string, query: string, topK: number) => request<SearchResponse>(`${base(projectId)}/search`, { method: "POST", json: { query, topK } }),
};
