"use client";

import { KnowledgeSourcesPanel } from "./knowledge-sources-panel";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2, Pencil, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ArtifactViewer } from "./artifact-viewer";
import type { AgentExecution, AgentInfo, Artifact, ArtifactContent, ArtifactDetail, ArtifactType, OrchestratorPlan, Project } from "@/types";

const POLL_MS = 2000;
export const AGENT_ARTIFACT: Record<string, ArtifactType> = {
  planning: "planning", architecture: "architecture", code_generation: "source_code", testing: "test_suite",
  security: "security_report", documentation: "documentation", devops: "devops_config",
};
const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
const areaClass = "min-h-20 w-full rounded-md border border-input bg-card p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const statusBadge = {
  draft: { variant: "warning", label: "Draft, not approved" },
  approved: { variant: "success", label: "Approved" },
  superseded: { variant: "outline", label: "Superseded" },
} as const;
const execBadge = { running: "default", completed: "success", failed: "destructive" } as const;
const errMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "");

interface Props {
  project: Project;
  agent: AgentInfo;
  manage: boolean;
  llmReady: boolean;
  wantedPhase?: string | null;
}

export function ArtifactAgentPanel({ project, agent, manage, llmReady, wantedPhase }: Props) {
  const type = AGENT_ARTIFACT[agent.type];
  const [plan, setPlan] = useState<OrchestratorPlan | null>(null);
  const [detail, setDetail] = useState<ArtifactDetail | null>(null);
  const [shown, setShown] = useState<Artifact | null>(null);
  const [history, setHistory] = useState<AgentExecution[]>([]);
  const [active, setActive] = useState<AgentExecution | null>(null);
  const [phaseId, setPhaseId] = useState("");
  const [extra, setExtra] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [starting, setStarting] = useState(false);
  const [runError, setRunError] = useState("");
  const [upToDate, setUpToDate] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState<string[]>([]);
  const pollRef = useRef<ReturnType<typeof setTimeout>>();

  const refresh = useCallback(async (preferVersion?: number) => {
    const [p, d, ex] = await Promise.all([api.orchestrator.plan(project.id), api.artifacts.get(project.id, type), api.agents.executions(project.id, agent.type)]);
    setPlan(p); setDetail(d); setHistory(ex.items);
    setShown((cur) => (preferVersion || !cur || cur.projectId !== project.id || cur.type !== type || cur.version === d.latest?.version ? d.latest : cur));
    return ex.items;
  }, [project.id, type, agent.type]);

  useEffect(() => {
    setPlan(null); setDetail(null); setShown(null); setHistory([]); setActive(null); setRunError(""); setUpToDate(""); setNotice(""); setEditing(false); setLoadError(""); setLoading(true);
    let live = true;
    (async () => {
      try {
        const items = await refresh();
        if (!live) return;
        const running = items.find((e) => e.status === "running");
        if (running) setActive(running);
      } catch (e) { if (live) setLoadError(errMessage(e)); } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [refresh]);

  const phases = (plan?.phases ?? []).filter((p) => p.agents.some((a) => a.agentType === agent.type));
  useEffect(() => {
    if (!phases.length) { setPhaseId(""); return; }
    setPhaseId((cur) => (phases.some((p) => p.phaseId === cur) ? cur : (phases.find((p) => p.phaseId === wantedPhase) ?? phases.find((p) => p.status === "active") ?? phases[0]).phaseId));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, agent.type]);

  const phase = phases.find((p) => p.phaseId === phaseId);
  const view = phase?.agents.find((a) => a.agentType === agent.type);
  const running = starting || active?.status === "running";
  const canRun = manage && !!phase && phase.status === "active" && !!view?.ready && llmReady && !running;

  // poll a running execution
  useEffect(() => {
    if (!active || active.status !== "running") return;
    let live = true;
    const tick = async () => {
      try {
        const next = await api.agents.execution(active.projectId, active.id);
        if (!live) return;
        if (next.status === "running") { pollRef.current = setTimeout(tick, POLL_MS); return; }
        setActive(next);
        await refresh(next.output?.version);
        if (next.status === "completed") setNotice(`${agent.label} produced ${detail?.label ?? "an artifact"} v${next.output?.version} as a draft. Review it, then approve it.`);
      } catch (e) { if (live) setRunError(`Lost contact while checking progress: ${errMessage(e)} Reload the page to check the result.`); }
    };
    pollRef.current = setTimeout(tick, POLL_MS);
    return () => { live = false; if (pollRef.current) clearTimeout(pollRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  async function run(force = false) {
    if (!phase) return;
    setStarting(true); setRunError(""); setNotice(""); setUpToDate("");
    try {
      setActive(await api.agents.start(project.id, { agentType: agent.type, phaseId: phase.phaseId, input: { additionalInput: extra.trim() }, force }));
    } catch (e) {
      if (e instanceof ApiError && e.code === "UP_TO_DATE") setUpToDate(e.message);
      else setRunError(e instanceof ApiError && e.details ? Object.values(e.details).flat().join(" ") || e.message : errMessage(e));
    } finally { setStarting(false); }
  }

  async function retry(id: string) {
    setStarting(true); setRunError(""); setNotice("");
    try { setActive(await api.agents.retry(project.id, id)); } catch (e) { setRunError(errMessage(e)); } finally { setStarting(false); }
  }

  async function selectVersion(version: number) {
    try { setShown(await api.artifacts.version(project.id, type, version)); setEditing(false); } catch (e) { setRunError(errMessage(e)); }
  }

  async function save(content: ArtifactContent, note: string) {
    if (!shown) return;
    setSaving(true); setSaveErrors([]);
    try {
      const saved = await api.artifacts.save(project.id, type, { baseVersion: shown.version, content, note });
      await refresh(saved.version);
      setShown(saved); setEditing(false); setNotice(`Saved as draft v${saved.version}. It needs approval.`);
    } catch (e) { setSaveErrors(e instanceof ApiError && e.details?.content ? e.details.content : [errMessage(e)]); } finally { setSaving(false); }
  }

  function saveJson() {
    try { void save(JSON.parse(jsonText) as ArtifactContent, "Edited in Agent Studio"); } catch { setSaveErrors(["The text is not valid JSON."]); }
  }
  function saveFile(path: string, content: string) {
    if (!shown) return;
    const files = (shown.content.files as { path: string; content: string }[]).map((f) => (f.path === path ? { ...f, content } : f));
    void save({ ...shown.content, files }, `Edited ${path}`);
  }

  async function approve() {
    if (!shown || !window.confirm(`Approve ${shown.label} v${shown.version}? This records you as the approver and makes it available as input to later agents.`)) return;
    try { const a = await api.artifacts.approve(project.id, type, shown.version); await refresh(); setShown(a); setNotice(`${a.label} v${a.version} approved.`); } catch (e) { setRunError(errMessage(e)); }
  }

  async function download(format?: "zip" | "md" | "json") {
    if (!shown) return;
    try {
      const { blob, filename } = await api.artifacts.download(project.id, type, shown.version, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setRunError(errMessage(e)); }
  }

  if (loading) return <Skeleton className="h-64 w-full" />;
  if (loadError) return <Alert title="Could not load this agent">{loadError}</Alert>;

  const isLatest = !!shown && shown.version === detail?.latest?.version;
  const hasFiles = !!shown && Array.isArray(shown.content.files) && shown.content.files.length > 0;
  const failedLast = history[0]?.status === "failed" ? history[0] : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{agent.label}</CardTitle>
          <CardDescription>{agent.description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {phases.length === 0 ? (
            <Alert title="No matching phase">
              {plan?.initialized ? `No phase of this project's workflow fits the ${agent.label}.` : "Generate this project's SDLC workflow first."}{" "}
              <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link>
            </Alert>
          ) : (
            <>
              <label className="block space-y-1 text-sm"><span>Workflow phase</span>
                <select aria-label="Workflow phase" className={selectClass} value={phaseId} disabled={running} onChange={(e) => setPhaseId(e.target.value)}>
                  {phases.map((p) => <option key={p.phaseId} value={p.phaseId}>{p.name} (cycle {plan?.cycle}) — {p.status.replaceAll("_", " ")}</option>)}
                </select>
              </label>

              <div className="space-y-2">
                <p className="text-sm font-medium">Input artifacts</p>
                <ul className="divide-y rounded-md border text-sm">
                  {view?.inputs.map((i) => (
                    <li key={i.type} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span>{i.label} <span className="text-xs text-muted-foreground">{i.required ? "(required)" : "(used if approved)"}</span></span>
                      {i.approvedVersion ? <Badge variant="success">Approved v{i.approvedVersion}</Badge> : <Badge variant={i.required ? "warning" : "outline"}>Not approved</Badge>}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">Only human-approved versions are passed to an agent.</p>
              </div>

              {phase && phase.status !== "active" && (
                <Alert title={`Phase is ${phase.status.replaceAll("_", " ")}`}>Agents run only while their phase is active. <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link></Alert>
              )}
              {view && !view.ready && (
                <Alert title="Waiting for approved input">Approve the following first: <strong>{view.missing.join(", ")}</strong>. Generate it in the Agent Studio, review it and approve it.</Alert>
              )}
              {!manage && <p className="text-sm text-muted-foreground">You have read-only access to this project; only the owner or an admin can run agents, edit or approve.</p>}

              <label className="block space-y-1 text-sm"><span>Extra instructions (optional)</span>
                <textarea className={areaClass} maxLength={3000} value={extra} disabled={running || !manage} onChange={(e) => setExtra(e.target.value)} placeholder="Constraints, preferred technologies, scope limits…" />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => void run(false)} disabled={!canRun}>{running ? <Loader2 className="animate-spin" /> : <Play />} {running ? "Working…" : `Run ${agent.label}`}</Button>
                {(upToDate || view?.upToDate) && !running && <Button variant="outline" onClick={() => void run(true)} disabled={!canRun}><RotateCcw /> Regenerate anyway</Button>}
                {running && <span role="status" className="text-sm text-muted-foreground">The agent is working. This can take a minute or more; you can stay on this page.</span>}
              </div>
              {upToDate && <Alert variant="success" title="Already up to date">{upToDate}</Alert>}
            </>
          )}
          {runError && <Alert title="Could not complete the action">{runError}</Alert>}
          {active?.status === "failed" && active.error && (
            <Alert title={`Agent run failed (${active.error.code})`}>
              {active.error.message} Nothing was saved and earlier versions are untouched.{" "}
              {manage && <Button size="sm" variant="outline" className="ml-2" onClick={() => void retry(active.id)} disabled={running}><RotateCcw /> Retry</Button>}
            </Alert>
          )}
          {notice && <Alert variant="success">{notice}</Alert>}
        </CardContent>
      </Card>

      <section aria-labelledby="art-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="art-heading" className="text-lg font-semibold">{detail?.label ?? "Artifact"}</h2>
          {detail && detail.versions.length > 0 && shown && (
            <label className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">Version</span>
              <select aria-label="Artifact version" className="h-9 rounded-md border border-input bg-card px-2 text-sm" value={shown.version} onChange={(e) => void selectVersion(Number(e.target.value))}>
                {detail.versions.map((v) => <option key={v.version} value={v.version}>v{v.version} · {statusBadge[v.status].label}</option>)}
              </select>
            </label>
          )}
        </div>

        {!shown ? (
          <Card><EmptyState icon={FileText} title="Nothing generated yet" description="Run the agent above. Its output appears here as a draft for you to review, edit, approve and download." /></Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusBadge[shown.status].variant}>{statusBadge[shown.status].label}</Badge>
              <Badge variant="outline">{shown.source === "ai" ? "AI-generated" : "Edited by a person"}</Badge>
              <span className="text-xs text-muted-foreground">v{shown.version} · {shown.createdByName} · {fmt(shown.createdAt)}{shown.model ? ` · ${shown.model}` : ""}{shown.phaseName ? ` · ${shown.phaseName}, cycle ${shown.cycle}` : ""}</span>
            </div>
            {shown.note && <p className="text-sm text-muted-foreground">Note: {shown.note}</p>}
            <KnowledgeSourcesPanel execution={history.find((e) => e.output?.version === shown.version)} />
            {shown.references.length > 0 && (
              <p className="text-xs text-muted-foreground">Built from: {shown.references.map((r) => `${r.artifactType.replaceAll("_", " ")} v${r.version}${r.itemIds.length ? ` (${r.itemIds.length} items referenced)` : ""}`).join(" · ")} · {shown.linkCount} trace links stored</p>
            )}
            {shown.status === "draft" && (
              <div className="flex gap-3 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                <p>This version has <strong>not been approved</strong>. Review it, edit anything that is wrong, then approve. Later agents only use approved versions.</p>
              </div>
            )}
            {shown.status === "approved" && <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden /> Approved by {shown.approvedByName} on {fmt(shown.approvedAt)}.</p>}

            <div className="flex flex-wrap gap-2">
              {manage && isLatest && !editing && <Button variant="outline" onClick={() => { setJsonText(JSON.stringify(shown.content, null, 2)); setEditing(true); setSaveErrors([]); }}><Pencil /> Edit as JSON</Button>}
              {manage && isLatest && shown.status === "draft" && !editing && <Button onClick={() => void approve()}><ShieldCheck /> Approve v{shown.version}</Button>}
              {hasFiles && <Button variant="outline" onClick={() => void download("zip")}><Download /> Download ZIP</Button>}
              <Button variant="outline" onClick={() => void download("md")}><Download /> Markdown</Button>
              <Button variant="outline" onClick={() => void download("json")}><Download /> JSON</Button>
            </div>
            {!isLatest && <p className="text-sm text-muted-foreground">You are viewing an older version (read-only). Select the latest version to edit or approve.</p>}

            {editing ? (
              <div className="space-y-2">
                <textarea className="min-h-96 w-full rounded-md border border-input bg-card p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" spellCheck={false} aria-label="Artifact JSON" value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                {saveErrors.length > 0 && <Alert title="Could not save">{saveErrors.join(" ")}</Alert>}
                <div className="flex gap-2"><Button disabled={saving} onClick={saveJson}>{saving && <Loader2 className="animate-spin" />} Save as new draft version</Button><Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button></div>
                <p className="text-xs text-muted-foreground">The server validates the structure. Keep existing ids; server-controlled facts (execution status, disclosures, totals) are recomputed.</p>
              </div>
            ) : (
              <>
                {saveErrors.length > 0 && <Alert title="Could not save">{saveErrors.join(" ")}</Alert>}
                <ArtifactViewer type={type} content={shown.content} editable={manage && isLatest} busy={saving} onSaveFile={saveFile} />
              </>
            )}
          </>
        )}
      </section>

      {detail && detail.versions.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Version history</CardTitle><CardDescription>Every generation and edit is an immutable version.</CardDescription></CardHeader>
          <CardContent className="px-0 pb-0">
            <ul className="divide-y border-t">
              {detail.versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => void selectVersion(v.version)}>v{v.version}</button>
                  <Badge variant={statusBadge[v.status].variant}>{statusBadge[v.status].label}</Badge>
                  <span className="text-muted-foreground">{v.source === "ai" ? "AI" : "Edit"} · {v.createdByName} · {fmt(v.createdAt)}{v.parentVersion ? ` · from v${v.parentVersion}` : ""}{v.approvedByName ? ` · approved by ${v.approvedByName}` : ""}</span>
                  {v.note && <span className="basis-full text-muted-foreground">{v.note}</span>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Execution history</CardTitle><CardDescription>Real runs of this agent for this project.</CardDescription></CardHeader>
          <CardContent className="px-0 pb-0">
            <ul className="divide-y border-t">
              {history.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <Badge variant={execBadge[e.status]}>{e.status}</Badge>
                  <span className="font-medium">{e.phaseName} · cycle {e.cycle}</span>
                  <span className="text-muted-foreground">{fmt(e.startedAt)} · {e.startedBy}{e.durationMs != null ? ` · ${(e.durationMs / 1000).toFixed(1)}s` : ""}{e.orchestrationId ? " · via orchestrator" : ""}</span>
                  {e.output?.version && <span className="text-muted-foreground">→ v{e.output.version}</span>}
                  {e.inputArtifacts && e.inputArtifacts.length > 0 && <span className="basis-full text-xs text-muted-foreground">Inputs: {e.inputArtifacts.map((a) => `${a.type.replaceAll("_", " ")} v${a.version}`).join(", ")}</span>}
                  {e.error && <span className="basis-full text-destructive">{e.error.message}</span>}
                  {e.status === "failed" && manage && e.id === failedLast?.id && <Button size="sm" variant="outline" onClick={() => void retry(e.id)} disabled={running}><RotateCcw /> Retry</Button>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
