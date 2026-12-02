"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, BookOpen, FileText, Loader2, Plus, RotateCw, Search, Trash2, Upload, X } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { knowledgeApi } from "@/lib/knowledge-api";
import { useAuth } from "@/context/auth-context";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { METHODOLOGY_LABELS, type Project } from "@/types";
import {
  KNOWLEDGE_CATEGORY_LABELS,
  type KnowledgeCategory,
  type KnowledgeChunk,
  type KnowledgeDocument,
  type KnowledgeDocumentDetail,
  type KnowledgeStatus,
  type SearchResponse,
} from "@/types/knowledge";

const POLL_MS = 2000;
const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
const areaClass = "min-h-28 w-full rounded-md border border-input bg-card p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const ACCEPT = ".pdf,.docx,.txt,.md,.markdown";

const errMessage = (e: unknown) => (e instanceof ApiError && e.details ? Object.values(e.details).flat().join(" ") || e.message : e instanceof Error ? e.message : "Something went wrong.");
const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "");
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`);
const statusBadge = { ready: "success", processing: "default", failed: "destructive" } as const;

export function KnowledgeBaseView() {
  const { user } = useAuth();
  const params = useSearchParams();
  const wantedProject = params.get("project");

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");

  const [status, setStatus] = useState<KnowledgeStatus | null>(null);
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");

  const [mode, setMode] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<KnowledgeCategory>("requirements");
  const [content, setContent] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const [preview, setPreview] = useState<{ doc: KnowledgeDocumentDetail; chunks: KnowledgeChunk[] } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");

  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState(5);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);

  const project = projects.find((p) => p.id === projectId);
  const manage = !!project && (project.ownerId === user?.id || user?.role === "admin") && project.status !== "archived";
  const hasProcessing = docs.some((d) => d.status === "processing");

  // ---- projects
  useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      try {
        const first = await api.projects.list({ pageSize: 100 });
        const all = [...first.items];
        for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) all.push(...(await api.projects.list({ page, pageSize: 100 })).items);
        if (!live) return;
        setProjects(all);
        setProjectId(all.find((p) => p.id === wantedProject)?.id ?? all[0]?.id ?? "");
      } catch (e) {
        if (live) setBootError(errMessage(e));
      } finally {
        if (live) setBooting(false);
      }
    })();
    return () => { live = false; };
  }, [user, wantedProject]);

  const refresh = useCallback(async (id: string, quiet = false) => {
    if (!quiet) setListLoading(true);
    try {
      const [list, st] = await Promise.all([knowledgeApi.list(id), knowledgeApi.status(id)]);
      setDocs(list.items);
      setStatus(st);
      setListError("");
    } catch (e) {
      setListError(errMessage(e));
    } finally {
      if (!quiet) setListLoading(false);
    }
  }, []);

  // ---- per-project reset + load
  useEffect(() => {
    setDocs([]); setStatus(null); setPreview(null); setResult(null); setSearchError(""); setAddError(""); setNotice(""); setListError("");
    setFile(null); setTitle(""); setContent("");
    if (fileRef.current) fileRef.current.value = "";
    if (projectId) void refresh(projectId);
  }, [projectId, refresh]);

  // ---- poll while any document is still being processed
  useEffect(() => {
    if (!projectId || !hasProcessing) return;
    const t = setInterval(() => void refresh(projectId, true), POLL_MS);
    return () => clearInterval(t);
  }, [projectId, hasProcessing, refresh]);

  async function add() {
    if (!projectId) return;
    setAddError(""); setNotice("");
    if (mode === "file") {
      if (!file) return setAddError("Choose a PDF, DOCX, TXT or Markdown file first.");
      const maxMb = status?.limits.maxFileMb ?? 10;
      if (file.size > maxMb * 1048576) return setAddError(`This file is ${fmtSize(file.size)}; the limit is ${maxMb} MB.`);
      if (!/\.(pdf|docx|txt|md|markdown)$/i.test(file.name)) return setAddError("Unsupported file type. Allowed: PDF, DOCX, TXT, Markdown.");
    } else if (!title.trim() || content.trim().length < 20) {
      return setAddError("Enter a title and at least 20 characters of text.");
    }
    setAdding(true);
    try {
      const doc = mode === "file" ? await knowledgeApi.upload(projectId, file as File, { title, category }) : await knowledgeApi.addText(projectId, { title: title.trim(), content, category });
      setNotice(`"${doc.title}" was added. It is being split into passages and embedded; this takes a few seconds (the first ever run also downloads the embedding model).`);
      setFile(null); setTitle(""); setContent("");
      if (fileRef.current) fileRef.current.value = "";
      await refresh(projectId, true);
    } catch (e) {
      setAddError(errMessage(e));
    } finally {
      setAdding(false);
    }
  }

  async function open(doc: KnowledgeDocument) {
    setPreviewLoading(true); setPreviewError(""); setPreview(null);
    try {
      const [detail, chunks] = await Promise.all([knowledgeApi.get(projectId, doc.id), doc.status === "ready" ? knowledgeApi.chunks(projectId, doc.id) : Promise.resolve({ items: [] })]);
      setPreview({ doc: detail, chunks: chunks.items });
    } catch (e) {
      setPreviewError(errMessage(e));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function remove(doc: KnowledgeDocument) {
    if (!window.confirm(`Delete "${doc.title}"? Its ${doc.chunkCount} passage(s) will be removed from search and from agent context. This cannot be undone.`)) return;
    try {
      await knowledgeApi.remove(projectId, doc.id);
      if (preview?.doc.id === doc.id) setPreview(null);
      setNotice(`"${doc.title}" was deleted.`);
      await refresh(projectId, true);
    } catch (e) {
      setListError(errMessage(e));
    }
  }

  async function retry(doc: KnowledgeDocument) {
    try {
      await knowledgeApi.reprocess(projectId, doc.id);
      await refresh(projectId, true);
    } catch (e) {
      setListError(errMessage(e));
    }
  }

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId || query.trim().length < 2) return setSearchError("Enter at least 2 characters.");
    setSearching(true); setSearchError(""); setResult(null);
    try {
      setResult(await knowledgeApi.search(projectId, query.trim(), topK));
    } catch (err) {
      setSearchError(errMessage(err));
    } finally {
      setSearching(false);
    }
  }

  // ---------------- render ----------------
  if (booting) return <div className="space-y-4" role="status" aria-label="Loading Knowledge Base"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (bootError) return <ErrorState message={bootError} onRetry={() => window.location.reload()} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Knowledge Base</h1>
        <p className="mt-1 text-sm text-muted-foreground">Upload project documents so agents can ground their output in your real requirements, constraints and decisions. Documents are only visible inside their own project.</p>
      </div>

      {projects.length === 0 ? (
        <Card><EmptyState icon={BookOpen} title="No projects yet" description="Create a project first; each project has its own private knowledge base." action={<Button asChild size="sm"><Link href="/projects">Go to Projects</Link></Button>} /></Card>
      ) : (
        <>
          <Card>
            <CardContent className="space-y-3 pt-5">
              <label className="block space-y-1 text-sm"><span>Project</span>
                <select aria-label="Project" className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name} — {METHODOLOGY_LABELS[p.methodology]}</option>)}
                </select>
              </label>
              {status && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline">{status.counts.documents} document{status.counts.documents === 1 ? "" : "s"}</Badge>
                  <Badge variant="outline">{status.counts.chunks} passages indexed</Badge>
                  {status.counts.failed > 0 && <Badge variant="destructive">{status.counts.failed} failed</Badge>}
                  <span>Embeddings: {status.embedding.model} ({status.embedding.dimension}-d, runs locally) · retrieval: {status.retrieval.mode} cosine · relevance threshold {status.retrieval.minScore}</span>
                </div>
              )}
              {status?.embedding.lastError && <Alert title="Embedding model problem">{status.embedding.lastError}</Alert>}
              {project && !manage && <p className="text-sm text-muted-foreground">You have read-only access: you can search this project&apos;s knowledge, but only the owner or an admin can add or delete documents.</p>}
            </CardContent>
          </Card>

          {manage && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Add knowledge</CardTitle>
                <CardDescription>PDF, DOCX, TXT or Markdown up to {status?.limits.maxFileMb ?? 10} MB, or type a note. Scanned (image-only) PDFs are rejected because OCR is not supported.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="Add knowledge by">
                  {(["file", "text"] as const).map((m) => (
                    <button key={m} role="tab" aria-selected={mode === m} type="button" onClick={() => { setMode(m); setAddError(""); }}
                      className={`rounded px-3 py-1.5 text-sm ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}>
                      {m === "file" ? "Upload file" : "Write note"}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-sm"><span>Title {mode === "file" ? "(optional, defaults to the file name)" : ""}</span>
                    <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder={mode === "file" ? "e.g. Client SRS v2" : "e.g. Delivery business rules"} />
                  </label>
                  <label className="block space-y-1 text-sm"><span>Document type</span>
                    <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}>
                      {Object.entries(KNOWLEDGE_CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                </div>
                {mode === "file" ? (
                  <label className="block space-y-1 text-sm"><span>File</span>
                    <input ref={fileRef} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      className="block w-full cursor-pointer rounded-md border border-input bg-card text-sm file:mr-3 file:cursor-pointer file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm" />
                  </label>
                ) : (
                  <label className="block space-y-1 text-sm"><span>Text</span>
                    <textarea className={areaClass} value={content} maxLength={status?.limits.maxManualChars ?? 60000} onChange={(e) => setContent(e.target.value)} placeholder="Business rules, constraints, architecture decisions, meeting notes…" />
                    <span className="text-xs text-muted-foreground">{content.length.toLocaleString()} / {(status?.limits.maxManualChars ?? 60000).toLocaleString()} characters</span>
                  </label>
                )}
                {addError && <Alert title="Could not add this knowledge">{addError}</Alert>}
                {notice && <Alert variant="success">{notice}</Alert>}
                <Button onClick={() => void add()} disabled={adding}>{adding ? <Loader2 className="animate-spin" /> : mode === "file" ? <Upload /> : <Plus />} {adding ? "Adding…" : mode === "file" ? "Upload" : "Add note"}</Button>
              </CardContent>
            </Card>
          )}
          {!manage && notice && <Alert variant="success">{notice}</Alert>}

          <section aria-labelledby="docs-heading" className="space-y-3">
            <h2 id="docs-heading" className="text-lg font-semibold">Documents</h2>
            {listLoading ? <Skeleton className="h-40 w-full" /> : listError ? <ErrorState message={listError} onRetry={() => void refresh(projectId)} /> : docs.length === 0 ? (
              <Card><EmptyState icon={FileText} title="No documents yet" description="Add a requirements document, constraints or notes. Agents will use relevant passages when they run on this project." /></Card>
            ) : (
              <Card>
                <ul className="divide-y">
                  {docs.map((d) => (
                    <li key={d.id} className="space-y-1.5 px-5 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{d.title}</span>
                        <Badge variant={statusBadge[d.status]}>{d.status === "processing" ? <><Loader2 className="size-3 animate-spin" aria-hidden /> processing</> : d.status}</Badge>
                        <Badge variant="outline">{d.sourceType.toUpperCase()}</Badge>
                        <Badge variant="outline">{KNOWLEDGE_CATEGORY_LABELS[d.category]}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {d.originalFilename ? `${d.originalFilename} · ` : ""}{fmtSize(d.sizeBytes)} · {d.charCount.toLocaleString()} characters{d.pageCount ? ` · ${d.pageCount} pages` : ""} · {d.chunkCount} passages · {d.uploadedByName} · {fmtDate(d.createdAt)}
                      </p>
                      {d.error && <p className="flex items-start gap-1.5 text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {d.error.message}</p>}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => void open(d)}><FileText /> Preview</Button>
                        {manage && d.status === "failed" && <Button size="sm" variant="outline" onClick={() => void retry(d)}><RotateCw /> Retry</Button>}
                        {manage && <Button size="sm" variant="outline" onClick={() => void remove(d)} aria-label={`Delete ${d.title}`}><Trash2 /> Delete</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>

          {(previewLoading || previewError || preview) && (
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div><CardTitle className="text-base">Preview{preview ? `: ${preview.doc.title}` : ""}</CardTitle>
                    <CardDescription>Start of the extracted text and the passages the document was split into.</CardDescription></div>
                  <Button size="icon" variant="ghost" aria-label="Close preview" onClick={() => { setPreview(null); setPreviewError(""); }}><X /></Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {previewLoading && <Skeleton className="h-32 w-full" />}
                {previewError && <Alert>{previewError}</Alert>}
                {preview && (
                  <>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-xs">{preview.doc.preview || "(no preview available)"}{preview.doc.charCount > preview.doc.preview.length ? "\n…" : ""}</pre>
                    {preview.chunks.length > 0 && (
                      <details className="text-sm">
                        <summary className="cursor-pointer font-medium">{preview.chunks.length} passages</summary>
                        <ol className="mt-2 max-h-80 space-y-2 overflow-auto">
                          {preview.chunks.map((c) => (
                            <li key={c.id} className="rounded-md border p-2 text-xs">
                              <span className="font-medium">Section {c.index + 1}</span>{c.pageStart ? ` · page ${c.pageStart}` : ""}{c.flagged && <Badge variant="warning" className="ml-2">instruction-like text</Badge>}
                              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{c.text}</p>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Semantic search</CardTitle>
              <CardDescription>Finds passages by meaning (embeddings), not by matching keywords. This is the same retrieval agents use.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void runSearch(e)} className="flex flex-col gap-2 sm:flex-row">
                <Input aria-label="Search query" value={query} maxLength={2000} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. How must patient data be protected?" />
                <select aria-label="Number of results" className="h-10 rounded-md border border-input bg-card px-2 text-sm" value={topK} onChange={(e) => setTopK(Number(e.target.value))}>
                  {[3, 5, 10].map((n) => <option key={n} value={n}>Top {n}</option>)}
                </select>
                <Button type="submit" disabled={searching || !projectId}>{searching ? <Loader2 className="animate-spin" /> : <Search />} Search</Button>
              </form>
              {searchError && <Alert title="Search failed">{searchError}</Alert>}
              {searching && <p role="status" className="text-sm text-muted-foreground">Searching… the first search after a server start loads the embedding model.</p>}
              {result?.status === "empty_knowledge_base" && <Alert title="Nothing to search yet">This project has no indexed documents. Add and wait for them to become ready.</Alert>}
              {result?.status === "low_relevance" && <Alert title="No strong match">{result.message} Weak matches are shown below but are never sent to agents.</Alert>}
              {result && result.results.length > 0 && (
                <>
                  <p className="text-xs text-muted-foreground">{result.results.length} result{result.results.length === 1 ? "" : "s"} · {result.timings.embedMs + result.timings.searchMs} ms · {result.mode} cosine similarity · threshold {result.minScore}</p>
                  <ol className="space-y-3">
                    {result.results.map((r, i) => (
                      <li key={r.chunkId} className="rounded-md border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{i + 1}. {r.documentTitle}</span>
                          <span className="text-xs text-muted-foreground">section {r.chunkIndex + 1}{r.pageStart ? ` · page ${r.pageStart}` : ""}</span>
                          <Badge variant={r.aboveThreshold ? "success" : "outline"}>relevance {r.score.toFixed(3)}</Badge>
                          {!r.aboveThreshold && <Badge variant="outline">below threshold</Badge>}
                          {r.flagged && <Badge variant="warning">instruction-like text</Badge>}
                        </div>
                        <div className="mt-2 h-1.5 w-full rounded-full bg-muted" aria-hidden><div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(1, r.score)) * 100}%` }} /></div>
                        <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{r.text}</p>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
