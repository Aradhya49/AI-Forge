/** Mirrors backend/src/services/rag (see API_CONTRACT_PHASE4.md). Kept in its own file so Phase 3B type changes never conflict. */

export type KnowledgeSourceType = "pdf" | "docx" | "txt" | "md" | "manual";
export type KnowledgeCategory = "requirements" | "client" | "research" | "technical" | "architecture" | "guidelines" | "constraints" | "other";
export type KnowledgeDocStatus = "processing" | "ready" | "failed";

export const KNOWLEDGE_CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  requirements: "Requirements / SRS",
  client: "Client requirements",
  research: "Research paper",
  technical: "Technical documentation",
  architecture: "Architecture document",
  guidelines: "Coding guidelines",
  constraints: "Constraints / business rules",
  other: "Other",
};

export interface KnowledgeDocument {
  id: string;
  projectId: string;
  title: string;
  originalFilename: string;
  sourceType: KnowledgeSourceType;
  category: KnowledgeCategory;
  sizeBytes: number;
  charCount: number;
  pageCount: number | null;
  status: KnowledgeDocStatus;
  error: { code: string; message: string } | null;
  chunkCount: number;
  embeddingModel: string | null;
  uploadedByName: string;
  createdAt?: string;
  processedAt?: string;
}

export interface KnowledgeDocumentDetail extends KnowledgeDocument {
  preview: string;
}

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  index: number;
  text: string;
  charStart: number;
  charEnd: number;
  pageStart: number | null;
  flagged: boolean;
}

export interface KnowledgeStatus {
  embedding: { model: string; dtype: string; dimension: number; loaded: boolean; lastError: string | null };
  retrieval: { mode: string; topK: number; maxTopK: number; minScore: number; maxContextChars: number };
  limits: { maxFileMb: number; maxManualChars: number; maxDocuments: number; allowedTypes: string[] };
  counts: { documents: number; ready: number; processing: number; failed: number; chunks: number };
  agentsUseKnowledge: boolean;
}

export interface SearchResult {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  pageStart: number | null;
  score: number;
  text: string;
  flagged: boolean;
  aboveThreshold: boolean;
}

export interface SearchResponse {
  status: "ok" | "empty_knowledge_base" | "low_relevance";
  message: string | null;
  query: string;
  topK: number;
  minScore: number;
  mode: string | null;
  embeddingModel: string;
  timings: { embedMs: number; searchMs: number };
  contextChars: number;
  results: SearchResult[];
}

/** Stored by the Requirements agent in execution.output.knowledge. */
export interface KnowledgeTraceSource {
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  pageStart: number | null;
  score: number;
  used: boolean;
  flagged: boolean;
  excerpt: string;
}

export interface KnowledgeTrace {
  status: "used" | "empty_knowledge_base" | "low_relevance" | "error" | "disabled";
  message: string | null;
  query: string | null;
  mode: string | null;
  embeddingModel: string | null;
  topK: number | null;
  minScore: number | null;
  maxContextChars: number;
  usedChunks: number;
  usedChars: number;
  contextTruncated: boolean;
  retrievalMs: number | null;
  sources: KnowledgeTraceSource[];
}
