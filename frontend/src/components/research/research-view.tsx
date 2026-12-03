"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, FlaskConical, Loader2, Play, Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { researchApi } from "@/lib/research-api";
import type {
  Experiment, ImpactAvg, ImpactExperiment, MlReport, MlResults, RagExperiment, ResearchSummary,
} from "@/lib/research-api";
import { traceabilityApi } from "@/lib/traceability-api";
import { useAuth } from "@/context/auth-context";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import type { Project } from "@/types";

const selectClass = "h-9 rounded-md border border-input bg-card px-2 text-sm";
const inputClass = "w-full rounded-md border border-input bg-card px-2 py-1.5 text-sm";
const errMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
const pct = (v: number | null | undefined) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "—");
const fmt = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "number" ? String(Math.round(v * 10000) / 10000) : typeof v === "object" ? JSON.stringify(v) : String(v));
const date = (v: string | null | undefined) => (v ? new Date(v).toLocaleString() : "—");
const statusVariant = { completed: "success", pending: "warning", failed: "destructive", missing: "outline" } as const;

type Tab = "ml" | "rag" | "impact" | "history";
type Kind = "rag" | "impact";
type Guard = <T>(fn: () => Promise<T>) => Promise<T | undefined>;

function StatusBadge({ status }: { status: keyof typeof statusVariant }) {
  return <Badge variant={statusVariant[status]}>{status}</Badge>;
}

/* ───────────────────────── 1. ML experiment results ───────────────────────── */

function MlCard({ r }: { r: MlReport }) {
  const d = r.dataset;
  const delta = r.comparison?.testDelta;
  const metricKeys = Array.from(new Set((r.comparison?.rows ?? []).flatMap((x) => Object.keys(x.metrics).filter((k) => typeof x.metrics[k] === "number"))));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {r.id} <Badge>{r.task.replace("_", " ")}</Badge> <StatusBadge status={r.status} />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {r.status === "missing" ? (
          <Alert>Report file <span className="font-mono">{r.reportFile}</span> was not found. {r.note}</Alert>
        ) : (
          <>
            <div>
              <h4 className="mb-1 font-medium">Dataset</h4>
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {([
                  ["Name", d?.name], ["Original records", d?.originalRecords], ["Clean records", d?.cleanRecords],
                  ["Duplicates removed", d?.duplicatesRemoved], ["Conflicting rows removed", d?.conflictingRowsRemoved],
                  ["Train / validation / test", [d?.trainingRecords, d?.validationRecords, d?.testRecords].every((x) => x == null) ? null : `${fmt(d?.trainingRecords)} / ${fmt(d?.validationRecords)} / ${fmt(d?.testRecords)}`],
                  ["Split method", d?.splitMethod], ["Random state", d?.randomState],
                ] as Array<[string, unknown]>).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 border-b py-0.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-mono">{fmt(v)}</dd></div>
                ))}
              </dl>
            </div>
            <div>
              <h4 className="mb-1 font-medium">Preprocessing</h4>
              <ul className="list-disc space-y-0.5 pl-5">{r.preprocessing?.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
            <div>
              <h4 className="mb-1 font-medium">Baseline vs trained models</h4>
              <p className="text-xs text-muted-foreground">
                Baseline: {r.baselineModel} · Trained candidates: {r.trainedModels?.join(", ")} · Selected: <b>{r.selectedModel ?? "—"}</b> ({r.selectionMetric})
              </p>
              {r.comparison?.rows.length ? (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead><tr className="border-b text-muted-foreground"><th className="py-1 pr-3">Split</th><th className="pr-3">Model</th><th className="pr-3">Role</th>{metricKeys.map((k) => <th key={k} className="pr-3">{k}</th>)}</tr></thead>
                    <tbody>
                      {r.comparison.rows.map((row, i) => (
                        <tr key={i} className="border-b">
                          <td className="py-1 pr-3">{row.split}</td><td className="pr-3">{row.model}</td><td className="pr-3">{row.role}</td>
                          {metricKeys.map((k) => <td key={k} className="pr-3 font-mono">{fmt(row.metrics[k])}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="mt-1 text-xs text-muted-foreground">No comparison rows in the report.</p>}
              {delta ? (
                <p className="mt-2 text-xs">
                  Test {delta.metric}: baseline {fmt(delta.baseline)} → selected {fmt(delta.selected)} (difference {fmt(delta.difference)}).{" "}
                  {delta.selectedBeatsBaseline === null ? delta.note : delta.selectedBeatsBaseline ? "Selected model beats the baseline on this metric." : "Selected model does not beat the baseline on this metric."}
                </p>
              ) : <p className="mt-2 text-xs text-muted-foreground">Baseline/test difference is not available in the report.</p>}
            </div>
            <div>
              <h4 className="mb-1 font-medium">Limitations</h4>
              <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">{r.limitations?.map((l) => <li key={l}>{l}</li>)}</ul>
            </div>
            <p className="text-xs text-muted-foreground">Source: {r.source} · {r.reportFile}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MlSection({ projectId, summary }: { projectId: string; summary: ResearchSummary | null }) {
  const [data, setData] = useState<MlResults | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setData(null); setError("");
    researchApi.ml(projectId).then(setData).catch((e) => setError(errMessage(e)));
  }, [projectId]);
  useEffect(load, [load]);
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Skeleton className="h-40 w-full" />;
  if (!data.items.length) return <EmptyState icon={FlaskConical} title="No ML reports" description="The backend returned no ML experiment reports." />;
  const effort = data.items.filter((i) => i.task === "effort_estimation");
  const defect = data.items.filter((i) => i.task === "defect_prediction");
  return (
    <div className="space-y-4">
      <Alert variant="success" title="Read-only">
        These are reports written by offline training scripts and read from <span className="font-mono">{data.reportsDirectory}</span>. Nothing is retrained or recomputed here.
      </Alert>
      <h3 className="font-medium">Effort estimation</h3>
      {effort.map((r) => <MlCard key={r.id} r={r} />)}
      <h3 className="font-medium">Defect prediction</h3>
      {defect.map((r) => <MlCard key={r.id} r={r} />)}
      {summary ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Evaluation methodology and limitations</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p><b>ML:</b> {summary.methodology.mlExperiments}</p>
            <p><b>RAG:</b> {summary.methodology.ragEffectiveness}</p>
            <p><b>Change impact:</b> {summary.methodology.changeImpact}</p>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">{summary.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

/* ───────────────────────── experiment result renderers ───────────────────────── */

function RagResult({ exp }: { exp: RagExperiment }) {
  const a = exp.aggregate;
  return (
    <div className="space-y-3 text-sm">
      {a ? (
        <div className="rounded-md border p-3">
          <p className="font-medium">Aggregate over {a.cases} case(s)</p>
          <p>Mean factual coverage: without RAG <b>{pct(a.meanCoverageWithoutRag)}</b> · with RAG <b>{pct(a.meanCoverageWithRag)}</b> · difference {fmt(a.meanCoverageDifference)}</p>
          <p>Mean latency: without RAG {a.meanLatencyMsWithoutRag} ms · with RAG {a.meanLatencyMsWithRag} ms</p>
          <p>RAG covered more in {a.casesWhereRagCoveredMore} case(s), less in {a.casesWhereRagCoveredLess}.</p>
          {a.note ? <p className="text-xs text-muted-foreground">{a.note}</p> : null}
        </div>
      ) : null}
      {(exp.results ?? []).map((r, i) => (
        <div key={i} className="space-y-2 rounded-md border p-3">
          <p className="font-medium">Q{i + 1}: {r.question}</p>
          <p className="text-xs text-muted-foreground">Expected facts: {r.expectedFacts.join(" · ")}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {([["Without RAG", r.withoutRag], ["With RAG", r.withRag]] as const).map(([label, s]) => (
              <div key={label} className="rounded border p-2">
                <p className="flex flex-wrap items-center gap-2 font-medium">{label}
                  <Badge variant="outline">coverage {pct(s.factualCoverage.coverage)} ({s.factualCoverage.found}/{s.factualCoverage.total})</Badge>
                  <Badge variant="outline">{s.latencyMs} ms</Badge>
                </p>
                <p className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap text-xs">{s.answer}</p>
                <ul className="mt-1 text-xs">{s.factualCoverage.perFact.map((f) => <li key={f.fact}>{f.found ? "✓" : "✗"} {f.fact}</li>)}</ul>
              </div>
            ))}
          </div>
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">Retrieved evidence ({r.retrieval.evidence.length}) · retrieval status: {r.retrieval.status}</summary>
            {r.retrieval.evidence.length ? r.retrieval.evidence.map((e, j) => (
              <div key={j} className="mt-1 rounded border p-2 text-xs"><b>{e.documentTitle}</b> chunk {e.chunkIndex} · score {fmt(e.score)}<p className="mt-1 text-muted-foreground">{e.excerpt}</p></div>
            )) : <p className="mt-1 text-xs">No evidence retrieved; the with-RAG answer had no project context.</p>}
          </details>
        </div>
      ))}
    </div>
  );
}

function AvgRow({ label, a }: { label: string; a: ImpactAvg }) {
  return (
    <tr className="border-b">
      <td className="py-1 pr-3 font-medium">{label}</td>
      <td className="pr-3 font-mono">{pct(a.micro.precision)}</td><td className="pr-3 font-mono">{pct(a.micro.recall)}</td><td className="pr-3 font-mono">{pct(a.micro.f1)}</td>
      <td className="pr-3 font-mono">{pct(a.macro.precision)}</td><td className="pr-3 font-mono">{pct(a.macro.recall)}</td><td className="font-mono">{pct(a.macro.f1)}</td>
    </tr>
  );
}

function ImpactResult({ exp }: { exp: ImpactExperiment }) {
  const a = exp.aggregate;
  return (
    <div className="space-y-3 text-sm">
      {a ? (
        <div className="rounded-md border p-3">
          <p className="font-medium">Aggregate: {a.casesScored} scored, {a.casesSkipped} skipped</p>
          <div className="overflow-x-auto">
            <table className="mt-1 w-full text-left text-xs">
              <thead><tr className="border-b text-muted-foreground"><th className="py-1 pr-3">Method</th><th className="pr-3">Micro P</th><th className="pr-3">Micro R</th><th className="pr-3">Micro F1</th><th className="pr-3">Macro P</th><th className="pr-3">Macro R</th><th>Macro F1</th></tr></thead>
              <tbody><AvgRow label="LLM only" a={a.llmOnly} /><AvgRow label="Graph-based" a={a.graphAssisted} /></tbody>
            </table>
          </div>
          {a.note ? <p className="mt-1 text-xs text-muted-foreground">{a.note}</p> : null}
        </div>
      ) : null}
      {(exp.results ?? []).map((r, i) => (
        <div key={i} className="space-y-2 rounded-md border p-3">
          <p className="font-medium">{r.requirementId} ({r.changeType}) · ground truth: {r.groundTruth.length} artifact(s)</p>
          {r.skipped ? <Alert>{r.reason}</Alert> : (
            <div className="grid gap-3 md:grid-cols-2">
              {([["LLM only", r.llmOnly], ["Graph-based", r.graphAssisted]] as const).map(([label, s]) => s ? (
                <div key={label} className="rounded border p-2 text-xs">
                  <p className="text-sm font-medium">{label} <span className="text-xs font-normal text-muted-foreground">{s.latencyMs} ms</span></p>
                  <p>P {pct(s.metrics.precision)} · R {pct(s.metrics.recall)} · F1 {pct(s.metrics.f1)}</p>
                  <p>TP {s.metrics.truePositives} · FP {s.metrics.falsePositives} · FN {s.metrics.falseNegatives} (predicted {s.metrics.predictedCount})</p>
                  {s.metrics.missed.length ? <p className="break-all">Missed: {s.metrics.missed.join(", ")}</p> : null}
                  {s.metrics.spurious.length ? <p className="break-all">Spurious: {s.metrics.spurious.join(", ")}</p> : null}
                  {"unknownKeysReturned" in s && (s as { unknownKeysReturned: string[] }).unknownKeysReturned.length ? <p className="break-all">Unknown keys returned by LLM: {(s as { unknownKeysReturned: string[] }).unknownKeysReturned.join(", ")}</p> : null}
                </div>
              ) : null)}
            </div>
          )}
          {r.groundTruthNotInGraph?.length ? <p className="text-xs text-muted-foreground">Ground truth not present in graph: {r.groundTruthNotInGraph.join(", ")}</p> : null}
          {r.candidateTruncated ? <p className="text-xs text-muted-foreground">LLM candidate list was truncated.</p> : null}
        </div>
      ))}
    </div>
  );
}

/** Loads one experiment with full results and renders it. Pending/failed experiments are labelled, never shown with metrics. */
function ExperimentDetail({ projectId, kind, id, version, onRun, busy }: { projectId: string; kind: Kind; id: string; version: number; onRun: (kind: Kind, id: string) => void; busy: boolean }) {
  const [exp, setExp] = useState<Experiment | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setExp(null); setError("");
    researchApi.get(projectId, kind, id).then((e) => { if (live) setExp(e); }).catch((e) => { if (live) setError(errMessage(e)); });
    return () => { live = false; };
  }, [projectId, kind, id, version]);
  if (error) return <ErrorState message={error} />;
  if (!exp) return <Skeleton className="h-24 w-full" />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b>{exp.title || `${kind === "rag" ? "RAG" : "Change impact"} experiment`}</b> <StatusBadge status={exp.status} />
        <span className="text-xs text-muted-foreground">created {date(exp.createdAt)} by {exp.createdByName || "—"} · run {date(exp.runAt)}</span>
      </div>
      {exp.status === "completed" ? (kind === "rag" ? <RagResult exp={exp as RagExperiment} /> : <ImpactResult exp={exp as ImpactExperiment} />) : (
        <>
          <Alert variant="error">
            {exp.status === "pending" ? "Pending: this experiment has been defined but not run, so no results exist." : `Failed: ${exp.error ?? "no error recorded"}. No results were recorded.`}
          </Alert>
          <Button size="sm" disabled={busy} onClick={() => onRun(kind, exp.id)}>{busy ? <Loader2 className="animate-spin" /> : <Play />} {exp.status === "failed" ? "Re-run" : "Run"}</Button>
        </>
      )}
    </div>
  );
}

/* ───────────────────────── 2 & 3. define + run sections ───────────────────────── */

interface RagCaseForm { question: string; facts: string }
interface ImpactCaseForm { requirementId: string; changeType: "modified" | "removed"; description: string; truth: string }

function ExperimentList({ projectId, kind, version, selected, onSelect }: { projectId: string; kind: Kind; version: number; selected: string; onSelect: (id: string) => void }) {
  const [items, setItems] = useState<Experiment[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setItems(null); setError("");
    researchApi.list(projectId, kind).then((r) => { if (live) setItems(r.items); }).catch((e) => { if (live) setError(errMessage(e)); });
    return () => { live = false; };
  }, [projectId, kind, version]);
  if (error) return <Alert>{error}</Alert>;
  if (!items) return <Skeleton className="h-10 w-full" />;
  if (!items.length) return <p className="text-sm text-muted-foreground">No experiments yet. Define one above; nothing is measured until it is run.</p>;
  return (
    <ul className="space-y-1">
      {items.map((e) => (
        <li key={e.id}>
          <button type="button" onClick={() => onSelect(e.id)} className={`flex w-full flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent ${selected === e.id ? "border-primary" : ""}`}>
            <StatusBadge status={e.status} /> <span>{e.title || date(e.createdAt)}</span>
            <span className="text-xs text-muted-foreground">{date(e.createdAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function RagSection({ projectId, version, guard, busy, onChanged, runExperiment }: SectionProps) {
  const [title, setTitle] = useState("");
  const [topK, setTopK] = useState("");
  const [cases, setCases] = useState<RagCaseForm[]>([{ question: "", facts: "" }]);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");

  const upd = (i: number, patch: Partial<RagCaseForm>) => setCases((c) => c.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function submit() {
    setError("");
    const body = {
      title: title.trim(),
      ...(topK ? { topK: Number(topK) } : {}),
      cases: cases.map((c) => ({ question: c.question.trim(), expectedFacts: c.facts.split("\n").map((f) => f.trim()).filter(Boolean) })),
    };
    if (body.cases.some((c) => c.question.length < 5 || !c.expectedFacts.length)) { setError("Every case needs a question (5+ characters) and at least one expected fact."); return; }
    const created = await guard(async () => {
      try { return await researchApi.define(projectId, "rag", body); } catch (e) { setError(errMessage(e)); return undefined; }
    });
    if (!created) return;
    setSelected(created.id); onChanged();
    await runExperiment("rag", created.id, setError);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Define a RAG experiment</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">Each case makes 2 LLM calls (without and with project RAG context). Up to 5 cases. Put several acceptable wordings of one fact on a line separated by “|”. Requires project owner/admin.</p>
          <div className="flex flex-wrap gap-3">
            <label className="min-w-[14rem] flex-1">Title (optional)<input className={inputClass} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="w-28">Top-K (1-10)<input className={inputClass} type="number" min={1} max={10} value={topK} onChange={(e) => setTopK(e.target.value)} /></label>
          </div>
          {cases.map((c, i) => (
            <div key={i} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center justify-between"><span className="font-medium">Case {i + 1}</span>
                {cases.length > 1 ? <Button variant="ghost" size="icon" aria-label="Remove case" onClick={() => setCases((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button> : null}</div>
              <label className="block">Question<input className={inputClass} value={c.question} maxLength={500} onChange={(e) => upd(i, { question: e.target.value })} /></label>
              <label className="block">Expected facts (one per line)<textarea className={inputClass} rows={3} value={c.facts} onChange={(e) => upd(i, { facts: e.target.value })} /></label>
            </div>
          ))}
          {error ? <Alert>{error}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={cases.length >= 5 || busy} onClick={() => setCases((c) => [...c, { question: "", facts: "" }])}><Plus /> Add case</Button>
            <Button size="sm" disabled={busy} onClick={submit}>{busy ? <Loader2 className="animate-spin" /> : <Play />} {busy ? "Running…" : "Define and run"}</Button>
          </div>
          {busy ? <p className="text-xs text-muted-foreground">An experiment is running. This can take a while; do not resubmit.</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">RAG experiments</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <ExperimentList projectId={projectId} kind="rag" version={version} selected={selected} onSelect={setSelected} />
          {selected ? <ExperimentDetail projectId={projectId} kind="rag" id={selected} version={version} busy={busy} onRun={(k, id) => void runExperiment(k, id, setError)} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

function ImpactSection({ projectId, version, guard, busy, onChanged, runExperiment }: SectionProps) {
  const [title, setTitle] = useState("");
  const [cases, setCases] = useState<ImpactCaseForm[]>([{ requirementId: "", changeType: "modified", description: "", truth: "" }]);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [reqIds, setReqIds] = useState<string[]>([]);
  const [keys, setKeys] = useState<string[]>([]);
  const [graphNote, setGraphNote] = useState("");

  useEffect(() => {
    let live = true;
    setReqIds([]); setKeys([]); setGraphNote("");
    traceabilityApi.graph(projectId, "current").then((g) => {
      if (!live) return;
      setKeys(Array.from(new Set(g.nodes.map((n) => n.entityKey))));
      setReqIds(Array.from(new Set(g.nodes.filter((n) => n.nodeType === "requirements").map((n) => n.itemId))));
      if (!g.nodes.length) setGraphNote("The traceability graph is empty; change-impact experiments need a synced graph.");
    }).catch((e) => { if (live) setGraphNote(`Could not load the traceability graph for suggestions (${errMessage(e)}). You can still type ids manually.`); });
    return () => { live = false; };
  }, [projectId]);

  const upd = (i: number, patch: Partial<ImpactCaseForm>) => setCases((c) => c.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function submit() {
    setError("");
    const body = {
      title: title.trim(),
      cases: cases.map((c) => ({ requirementId: c.requirementId.trim(), changeType: c.changeType, changeDescription: c.description.trim(), groundTruth: c.truth.split(/[\s,]+/).filter(Boolean) })),
    };
    if (body.cases.some((c) => !c.requirementId || !c.groundTruth.length)) { setError("Every case needs a changed requirement id (e.g. FR-001) and at least one ground-truth artifact key."); return; }
    const created = await guard(async () => {
      try { return await researchApi.define(projectId, "impact", body); } catch (e) { setError(errMessage(e)); return undefined; }
    });
    if (!created) return;
    setSelected(created.id); onChanged();
    await runExperiment("impact", created.id, setError);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Define a change-impact experiment</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">Compares an LLM-only predictor with the graph-based traceability traversal against ground truth you define. Ground truth is a list of artifact keys such as <span className="font-mono">planning:T-1</span> or <span className="font-mono">source_code:src/a.js</span> (separated by spaces, commas or new lines). Up to 5 cases, 1 LLM call per case. Requires project owner/admin.</p>
          {graphNote ? <Alert>{graphNote}</Alert> : null}
          <datalist id="req-ids">{reqIds.map((r) => <option key={r} value={r} />)}</datalist>
          <datalist id="artifact-keys">{keys.map((k) => <option key={k} value={k} />)}</datalist>
          <label className="block">Title (optional)<input className={inputClass} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} /></label>
          {cases.map((c, i) => (
            <div key={i} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center justify-between"><span className="font-medium">Case {i + 1}</span>
                {cases.length > 1 ? <Button variant="ghost" size="icon" aria-label="Remove case" onClick={() => setCases((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button> : null}</div>
              <div className="flex flex-wrap gap-3">
                <label>Changed requirement ID<br /><input className={inputClass} list="req-ids" placeholder="FR-001" value={c.requirementId} onChange={(e) => upd(i, { requirementId: e.target.value })} /></label>
                <label>Change type<br /><select className={selectClass} value={c.changeType} onChange={(e) => upd(i, { changeType: e.target.value as "modified" | "removed" })}><option value="modified">modified</option><option value="removed">removed</option></select></label>
              </div>
              <label className="block">Change description (optional)<input className={inputClass} value={c.description} maxLength={500} onChange={(e) => upd(i, { description: e.target.value })} /></label>
              <label className="block">Ground-truth affected artifacts<textarea className={`${inputClass} font-mono`} rows={3} value={c.truth} onChange={(e) => upd(i, { truth: e.target.value })} /></label>
              {keys.length ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select className={selectClass} value="" onChange={(e) => { if (e.target.value) upd(i, { truth: `${c.truth.trim()}${c.truth.trim() ? "\n" : ""}${e.target.value}` }); }}>
                    <option value="">Add artifact from graph…</option>
                    {keys.slice(0, 300).map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                  <span className="text-xs text-muted-foreground">{keys.length} artifacts in the current graph</span>
                </div>
              ) : null}
            </div>
          ))}
          {error ? <Alert>{error}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={cases.length >= 5 || busy} onClick={() => setCases((c) => [...c, { requirementId: "", changeType: "modified", description: "", truth: "" }])}><Plus /> Add case</Button>
            <Button size="sm" disabled={busy} onClick={submit}>{busy ? <Loader2 className="animate-spin" /> : <Play />} {busy ? "Running…" : "Define and run"}</Button>
          </div>
          {busy ? <p className="text-xs text-muted-foreground">An experiment is running. Do not resubmit.</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Change-impact experiments</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <ExperimentList projectId={projectId} kind="impact" version={version} selected={selected} onSelect={setSelected} />
          {selected ? <ExperimentDetail projectId={projectId} kind="impact" id={selected} version={version} busy={busy} onRun={(k, id) => void runExperiment(k, id, setError)} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

/* ───────────────────────── 4. history & export ───────────────────────── */

function HistorySection({ projectId, version, busy, runExperiment }: SectionProps) {
  const [summary, setSummary] = useState<ResearchSummary | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<{ kind: Kind; id: string } | null>(null);
  const [exporting, setExporting] = useState<"" | "json" | "csv">("");
  const [exportError, setExportError] = useState("");

  const load = useCallback(() => {
    setSummary(null); setError("");
    researchApi.summary(projectId).then(setSummary).catch((e) => setError(errMessage(e)));
  }, [projectId]);
  useEffect(() => { load(); }, [load, version]);

  async function doExport(format: "json" | "csv") {
    if (exporting) return;
    setExporting(format); setExportError("");
    try {
      const { blob, filename } = await researchApi.export(projectId, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { setExportError(errMessage(e)); } finally { setExporting(""); }
  }

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!summary) return <Skeleton className="h-40 w-full" />;
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 pt-6">
          <Button variant="outline" size="sm" disabled={!!exporting} onClick={() => void doExport("json")}>{exporting === "json" ? <Loader2 className="animate-spin" /> : <Download />} Export JSON</Button>
          <Button variant="outline" size="sm" disabled={!!exporting} onClick={() => void doExport("csv")}>{exporting === "csv" ? <Loader2 className="animate-spin" /> : <Download />} Export CSV</Button>
          <span className="text-xs text-muted-foreground">Exports ML reports and all RAG / change-impact experiments for this project, including pending and failed ones.</span>
          {exportError ? <div className="w-full"><Alert>{exportError}</Alert></div> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Experiment history</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {!summary.history.length ? (
            <EmptyState icon={FlaskConical} title="No experiments yet" description="Define a RAG or change-impact experiment to start recording results." />
          ) : (
            <ul className="space-y-1">
              {summary.history.map((h) => {
                const kind: Kind = h.type === "rag_effectiveness" ? "rag" : "impact";
                const active = selected?.id === h.id;
                return (
                  <li key={h.id}>
                    <button type="button" onClick={() => setSelected({ kind, id: h.id })} className={`flex w-full flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent ${active ? "border-primary" : ""}`}>
                      <StatusBadge status={h.status} /> <Badge variant="outline">{kind === "rag" ? "RAG" : "Change impact"}</Badge>
                      <span>{h.title || "Untitled"}</span>
                      <span className="text-xs text-muted-foreground">created {date(h.createdAt)} · run {date(h.runAt)}</span>
                      {h.error ? <span className="text-xs text-destructive">{h.error}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {selected ? <ExperimentDetail projectId={projectId} kind={selected.kind} id={selected.id} version={version} busy={busy} onRun={(k, id) => void runExperiment(k, id)} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

/* ───────────────────────── page shell ───────────────────────── */

interface SectionProps {
  projectId: string;
  version: number;
  busy: boolean;
  guard: Guard;
  onChanged: () => void;
  runExperiment: (kind: Kind, id: string, onError?: (m: string) => void) => Promise<void>;
}

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "ml", label: "ML Experiment Results" }, { key: "rag", label: "RAG Evaluation" },
  { key: "impact", label: "Change Impact" }, { key: "history", label: "Experiment History" },
];

export function ResearchView() {
  const { user } = useAuth();
  const wantedProject = useSearchParams().get("project");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [tab, setTab] = useState<Tab>("ml");
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [summary, setSummary] = useState<ResearchSummary | null>(null);
  const lock = useRef(false);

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

  useEffect(() => {
    setNotice(""); setSummary(null);
    if (!projectId) return;
    let live = true;
    researchApi.summary(projectId).then((s) => { if (live) setSummary(s); }).catch(() => { /* methodology is optional here; History tab surfaces errors */ });
    return () => { live = false; };
  }, [projectId]);

  /** Single-flight guard: a second submission while one is running is ignored (synchronous ref + disabled buttons). */
  const guard: Guard = useCallback(async (fn) => {
    if (lock.current) return undefined;
    lock.current = true; setBusy(true);
    try { return await fn(); } finally { lock.current = false; setBusy(false); }
  }, []);

  const onChanged = useCallback(() => setVersion((v) => v + 1), []);

  const runExperiment = useCallback(async (kind: Kind, id: string, onError?: (m: string) => void) => {
    setNotice("");
    await guard(async () => {
      try {
        await researchApi.run(projectId, kind, id);
        setNotice("Experiment completed. Results below are the actual recorded measurements.");
      } catch (e) {
        const m = errMessage(e);
        if (onError) onError(m); else setNotice(`Run failed: ${m}`);
      }
    });
    setVersion((v) => v + 1);
  }, [guard, projectId]);

  if (booting) return <Skeleton className="h-40 w-full" />;
  if (bootError) return <ErrorState message={bootError} />;
  if (!projects.length) return <EmptyState icon={FlaskConical} title="No projects" description="Create a project first; research experiments are project-scoped." />;

  const common: SectionProps = { projectId, version, busy, guard, onChanged, runExperiment };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Research Evaluation</h1>
        <p className="text-sm text-muted-foreground">Recorded experiments only. Metrics appear after an experiment has actually been run.</p>
      </div>
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <label className="text-sm">Project<br />
            <select className={selectClass} value={projectId} disabled={busy} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div role="tablist" className="flex flex-wrap gap-1">
            {TABS.map((t) => (
              <Button key={t.key} role="tab" aria-selected={tab === t.key} variant={tab === t.key ? "default" : "outline"} size="sm" onClick={() => setTab(t.key)}>{t.label}</Button>
            ))}
          </div>
        </CardContent>
      </Card>
      {notice ? <Alert variant={notice.startsWith("Run failed") ? "error" : "success"}>{notice}</Alert> : null}
      {tab === "ml" ? <MlSection projectId={projectId} summary={summary} /> : null}
      {tab === "rag" ? <RagSection {...common} /> : null}
      {tab === "impact" ? <ImpactSection {...common} /> : null}
      {tab === "history" ? <HistorySection {...common} /> : null}
    </div>
  );
}
