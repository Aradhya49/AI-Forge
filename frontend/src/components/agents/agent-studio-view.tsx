"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Bot, CheckCircle2, FileText, Loader2, Pencil, Play, ShieldCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { useAuth } from "@/context/auth-context";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { RequirementsViewer } from "./requirements-viewer";
import { KnowledgeSourcesPanel } from "./knowledge-sources-panel";
import { RequirementsEditor } from "./requirements-editor";
import { ArtifactAgentPanel } from "./artifact-agent-panel";
import { OrchestratorPanel } from "./orchestrator-panel";
import { PHASE_STATUS_LABELS, isRequirementsPhase } from "@/lib/requirements-schema";
import { METHODOLOGY_LABELS, type AgentExecution, type AgentsResponse, type Project, type RequirementSet, type RequirementsContent, type RequirementsOverview } from "@/types";
import type { Workflow } from "@/types/workflow";

const AGENT_TYPE = "requirements_analysis";
const ORCHESTRATOR = "orchestrator";
const POLL_MS = 2000;
const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
const areaClass = "min-h-24 w-full rounded-md border border-input bg-card p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const errMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "");

const statusBadge = {
  draft: { variant: "warning", label: "Draft, not approved" },
  approved: { variant: "success", label: "Approved" },
  superseded: { variant: "outline", label: "Superseded" },
} as const;
const execBadge = { running: "default", completed: "success", failed: "destructive" } as const;

export function AgentStudioView() {
  const { user } = useAuth();
  const params = useSearchParams();
  const wantedProject = params.get("project");
  const wantedPhase = params.get("phase");
  const wantedAgent = params.get("agent");
  const [agentKey, setAgentKey] = useState(wantedAgent || AGENT_TYPE);
  useEffect(() => { if (wantedAgent) setAgentKey(wantedAgent); }, [wantedAgent]);

  const [meta, setMeta] = useState<AgentsResponse | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");

  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [phaseId, setPhaseId] = useState("");
  const [description, setDescription] = useState("");
  const [additional, setAdditional] = useState("");
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectError, setProjectError] = useState("");

  const [overview, setOverview] = useState<RequirementsOverview | null>(null);
  const [shown, setShown] = useState<RequirementSet | null>(null);
  const [history, setHistory] = useState<AgentExecution[]>([]);
  const [activeExec, setActiveExec] = useState<AgentExecution | null>(null);
  const [starting, setStarting] = useState(false);
  const [runError, setRunError] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  const project = projects.find((p) => p.id === projectId);
  const manage = !!project && (project.ownerId === user?.id || user?.role === "admin") && project.status !== "archived";
  const phases = useMemo(() => (workflow?.phases ?? []).filter((p) => isRequirementsPhase(p.name)), [workflow]);
  const phase = phases.find((p) => p.id === phaseId);
  const running = starting || activeExec?.status === "running";
  const llmReady = meta?.llm.configured ?? false;
  const canRun = manage && !!phase && phase.status === "active" && llmReady && !running;

  // ---- initial load: agent metadata (provider status) and the user's projects
  useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      try {
        const [agents, first] = await Promise.all([api.agents.list(), api.projects.list({ pageSize: 100 })]);
        const all = [...first.items];
        for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) all.push(...(await api.projects.list({ page, pageSize: 100 })).items);
        if (!live) return;
        setMeta(agents);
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

  const refreshArtifacts = useCallback(async (id: string, preferVersion?: number) => {
    const [ov, ex] = await Promise.all([api.requirements.get(id), api.agents.executions(id, AGENT_TYPE)]);
    setOverview(ov);
    setHistory(ex.items);
    // Show the newest version, unless the person is looking at an older one (and nothing new was just produced).
    setShown((current) => (preferVersion || !current || current.projectId !== id || current.version === ov.latest?.version ? ov.latest : current));
    return ex.items;
  }, []);

  // ---- per-project load
  useEffect(() => {
    setWorkflow(null); setOverview(null); setShown(null); setHistory([]); setActiveExec(null);
    setRunError(""); setProjectError(""); setEditing(false); setNotice(""); setPhaseId("");
    if (!projectId) return;
    const p = projects.find((x) => x.id === projectId);
    setDescription(p?.description ?? "");
    setAdditional("");
    let live = true;
    setProjectLoading(true);
    (async () => {
      try {
        const [wf, ex] = await Promise.all([api.workflow.get(projectId), refreshArtifacts(projectId)]);
        if (!live) return;
        setWorkflow(wf);
        const candidates = (wf?.phases ?? []).filter((ph) => isRequirementsPhase(ph.name));
        setPhaseId((candidates.find((c) => c.id === wantedPhase) ?? candidates.find((c) => c.status === "active") ?? candidates[0])?.id ?? "");
        const live_run = ex.find((e) => e.status === "running");
        if (live_run) setActiveExec(live_run); // resume progress after a page reload
      } catch (e) {
        if (live) setProjectError(errMessage(e));
      } finally {
        if (live) setProjectLoading(false);
      }
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, projects]);

  // ---- poll a running execution until it finishes
  const pollRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!activeExec || activeExec.status !== "running") return;
    let live = true;
    const tick = async () => {
      try {
        const next = await api.agents.execution(activeExec.projectId, activeExec.id);
        if (!live) return;
        if (next.status === "running") { pollRef.current = setTimeout(tick, POLL_MS); return; }
        setActiveExec(next);
        await refreshArtifacts(activeExec.projectId, next.output?.requirementSetVersion);
        if (next.status === "completed") setNotice(`Requirements v${next.output?.requirementSetVersion} generated as a draft. Review it below, then approve it.`);
      } catch (e) {
        if (live) { setRunError(`Lost contact while checking progress: ${errMessage(e)} Reload the page to check the result.`); }
      }
    };
    pollRef.current = setTimeout(tick, POLL_MS);
    return () => { live = false; if (pollRef.current) clearTimeout(pollRef.current); };
  }, [activeExec, refreshArtifacts]);

  async function run() {
    if (!project || !phase) return;
    setStarting(true); setRunError(""); setNotice("");
    try {
      const exec = await api.agents.start(project.id, { agentType: AGENT_TYPE, phaseId: phase.id, input: { description: description.trim(), additionalInput: additional.trim() } });
      setActiveExec(exec);
    } catch (e) {
      setRunError(e instanceof ApiError && e.details ? Object.values(e.details).flat().join(" ") || e.message : errMessage(e));
    } finally {
      setStarting(false);
    }
  }

  async function selectVersion(version: number) {
    if (!project) return;
    try { setShown(await api.requirements.version(project.id, version)); setEditing(false); } catch (e) { setRunError(errMessage(e)); }
  }

  async function save(content: RequirementsContent, note: string) {
    if (!project || !shown) return;
    setSaving(true); setSaveErrors([]);
    try {
      const saved = await api.requirements.save(project.id, { baseVersion: shown.version, content, note });
      await refreshArtifacts(project.id, saved.version);
      setShown(saved); setEditing(false); setNotice(`Saved as draft v${saved.version}. It needs approval.`);
    } catch (e) {
      setSaveErrors(e instanceof ApiError && e.details?.content ? e.details.content : [errMessage(e)]);
    } finally {
      setSaving(false);
    }
  }

  async function approve() {
    if (!project || !shown) return;
    if (!window.confirm(`Approve requirements v${shown.version}? This records you as the approver.`)) return;
    try {
      const approved = await api.requirements.approve(project.id, shown.version);
      await refreshArtifacts(project.id);
      setShown(approved); setNotice(`Requirements v${approved.version} approved.`);
    } catch (e) { setRunError(errMessage(e)); }
  }

  // ---------------- render ----------------
  if (booting) return <div className="space-y-4" role="status" aria-label="Loading Agent Studio"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-48 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (bootError) return <ErrorState message={bootError} onRetry={() => window.location.reload()} />;

  const isLatest = !!shown && shown.version === overview?.latest?.version;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">AI Agent Studio</h1>
        <p className="mt-1 text-sm text-muted-foreground">Run specialised agents on a project and review what they produce. Generated output is a draft until a person approves it.</p>
      </div>

      {meta && !meta.llm.configured && (
        <Alert title="AI provider not configured">
          The server has no API key for <strong>{meta.llm.provider}</strong>. Set <code>GROQ_API_KEY</code> in <code>backend/.env</code> and restart the backend. Running agents is disabled until then.
        </Alert>
      )}

      {projects.length === 0 ? (
        <Card><EmptyState icon={Bot} title="No projects yet" description="Create a project and initialize its SDLC workflow before running an agent." action={<Button asChild size="sm"><Link href="/projects">Go to Projects</Link></Button>} /></Card>
      ) : (
        <>
        <Card>
          <CardContent className="grid gap-3 pt-5 sm:grid-cols-2">
            <label className="block space-y-1 text-sm"><span>Project</span>
              <select aria-label="Project" className={selectClass} value={projectId} disabled={running} onChange={(e) => setProjectId(e.target.value)}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name} — {METHODOLOGY_LABELS[p.methodology]}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm"><span>Agent</span>
              <select aria-label="Agent" className={selectClass} value={agentKey} disabled={running} onChange={(e) => setAgentKey(e.target.value)}>
                {(meta?.agents ?? []).map((a) => <option key={a.type} value={a.type}>{a.label}</option>)}
                <option value={ORCHESTRATOR}>Multi-agent orchestrator</option>
              </select>
            </label>
            {meta?.llm.configured && <p className="text-xs text-muted-foreground sm:col-span-2">Model: {meta.llm.provider} · {meta.llm.model}. All agent output is AI-generated and stays a draft until a person approves it.</p>}
          </CardContent>
        </Card>
        {project && agentKey === ORCHESTRATOR ? (
          <OrchestratorPanel key={`${project.id}-orch`} project={project} manage={manage} llmReady={llmReady} wantedPhase={wantedPhase} />
        ) : project && agentKey !== AGENT_TYPE && meta?.agents.some((a) => a.type === agentKey) ? (
          <ArtifactAgentPanel key={`${project.id}-${agentKey}`} project={project} agent={meta.agents.find((a) => a.type === agentKey)!} manage={manage} llmReady={llmReady} wantedPhase={wantedPhase} />
        ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Requirements Analysis Agent</CardTitle>
              {meta?.llm.configured && <Badge variant="outline">{meta.llm.provider} · {meta.llm.model}</Badge>}
            </div>
            <CardDescription>{meta?.agents.find((a) => a.type === AGENT_TYPE)?.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3">
              <label className="block space-y-1 text-sm"><span>Workflow phase</span>
                <select aria-label="Workflow phase" className={selectClass} value={phaseId} disabled={running || phases.length === 0} onChange={(e) => setPhaseId(e.target.value)}>
                  {phases.length === 0 && <option value="">No requirements phase</option>}
                  {phases.map((p) => <option key={p.id} value={p.id}>{p.name} (cycle {workflow?.cycle}) — {PHASE_STATUS_LABELS[p.status]}</option>)}
                </select>
              </label>
            </div>

            {projectLoading && <Skeleton className="h-24 w-full" />}
            {projectError && <ErrorState message={projectError} />}

            {!projectLoading && !projectError && project && !workflow && (
              <Alert title="Workflow not initialized">Generate this project&apos;s SDLC workflow first. <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link></Alert>
            )}
            {!projectLoading && workflow && phases.length === 0 && (
              <Alert title="No requirements-related phase">This workflow has no phase such as Requirements, Product backlog, Objectives or Scope. <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link></Alert>
            )}
            {!projectLoading && phase && phase.status !== "active" && (
              <Alert title={`Phase is ${PHASE_STATUS_LABELS[phase.status].toLowerCase()}`}>
                {phase.status === "pending" ? "Start this phase in the SDLC Workspace to run the agent." : "The agent can only run while its phase is active. You can still review the requirements below."}{" "}
                <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link>
              </Alert>
            )}
            {project && !manage && !projectLoading && <p className="text-sm text-muted-foreground">You have read-only access to this project; only the owner or an admin can run the agent, edit or approve.</p>}

            {workflow && phases.length > 0 && (
              <>
                <label className="block space-y-1 text-sm"><span>Project description</span>
                  <textarea className={areaClass} maxLength={5000} value={description} disabled={running || !manage} onChange={(e) => setDescription(e.target.value)} placeholder="What should this software do, and for whom?" />
                  <span className="text-xs text-muted-foreground">Prefilled from the project; edit it to refine this run.</span>
                </label>
                <label className="block space-y-1 text-sm"><span>Additional requirements or notes (optional)</span>
                  <textarea className={areaClass} maxLength={5000} value={additional} disabled={running || !manage} onChange={(e) => setAdditional(e.target.value)} placeholder="Constraints, known stakeholders, compliance needs, integrations…" />
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={() => void run()} disabled={!canRun}>{running ? <Loader2 className="animate-spin" /> : <Play />} {running ? "Analyzing…" : "Generate requirements"}</Button>
                  {running && <span role="status" className="text-sm text-muted-foreground">The agent is working. This usually takes under a minute; you can stay on this page.</span>}
                </div>
              </>
            )}

            {runError && <Alert title="Could not complete the action">{runError}</Alert>}
            {activeExec?.status === "failed" && activeExec.error && (
              <Alert title={`Agent run failed (${activeExec.error.code})`}>
                {activeExec.error.message} No requirements were saved. {canRun ? "You can run the agent again." : ""}
              </Alert>
            )}
            {notice && <Alert variant="success">{notice}</Alert>}
          </CardContent>
        </Card>
        )}
        </>
      )}

      {agentKey === AGENT_TYPE && project && workflow && (
        <section aria-labelledby="req-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="req-heading" className="text-lg font-semibold">Requirements</h2>
            {overview && overview.versions.length > 0 && shown && (
              <label className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">Version</span>
                <select aria-label="Requirements version" className="h-9 rounded-md border border-input bg-card px-2 text-sm" value={shown.version} onChange={(e) => void selectVersion(Number(e.target.value))}>
                  {overview.versions.map((v) => <option key={v.version} value={v.version}>v{v.version} · {statusBadge[v.status].label}</option>)}
                </select>
              </label>
            )}
          </div>

          {projectLoading ? <Skeleton className="h-64 w-full" /> : !shown ? (
            <Card><EmptyState icon={FileText} title="No requirements generated yet" description="Run the Requirements Analysis Agent above. Its output will appear here as a draft for you to review, edit and approve." /></Card>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={statusBadge[shown.status].variant}>{statusBadge[shown.status].label}</Badge>
                <Badge variant="outline">{shown.source === "ai" ? "AI-generated" : "Edited by a person"}</Badge>
                <span className="text-xs text-muted-foreground">v{shown.version} · {shown.createdByName} · {fmt(shown.createdAt)}{shown.model ? ` · ${shown.model}` : ""}</span>
                {overview?.approved && shown.status !== "approved" && <span className="text-xs text-muted-foreground">Approved baseline: v{overview.approved.version}</span>}
              </div>
              {shown.note && <p className="text-sm text-muted-foreground">Note: {shown.note}</p>}
              <KnowledgeSourcesPanel execution={history.find((e) => e.output?.requirementSetVersion === shown.version)} />
              {shown.status === "draft" && (
                <div className="flex gap-3 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  <p>This version has <strong>not been approved</strong>. Review it, edit anything that is wrong or missing, then approve. Open questions below should be answered before relying on it.</p>
                </div>
              )}
              {shown.status === "approved" && <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden /> Approved by {shown.approvedByName} on {fmt(shown.approvedAt)}. Phase approval gates are still handled in the <Link className="underline" href="/sdlc-workspace">SDLC Workspace</Link>.</p>}

              {manage && isLatest && !editing && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => { setEditing(true); setSaveErrors([]); }}><Pencil /> Edit</Button>
                  {shown.status === "draft" && <Button onClick={() => void approve()}><ShieldCheck /> Approve v{shown.version}</Button>}
                </div>
              )}
              {!isLatest && <p className="text-sm text-muted-foreground">You are viewing an older version (read-only). Select the latest version to edit or approve.</p>}

              {editing ? (
                <RequirementsEditor key={shown.id} initial={shown.content} busy={saving} errors={saveErrors} onSave={(c, n) => void save(c, n)} onCancel={() => setEditing(false)} />
              ) : (
                <RequirementsViewer content={shown.content} />
              )}
            </>
          )}
        </section>
      )}

      {agentKey === AGENT_TYPE && project && history.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Recent runs</CardTitle><CardDescription>Real execution history for this project.</CardDescription></CardHeader>
          <CardContent className="px-0 pb-0">
            <ul className="divide-y border-t">
              {history.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <Badge variant={execBadge[e.status]}>{e.status}</Badge>
                  <span className="font-medium">{e.phaseName} · cycle {e.cycle}</span>
                  <span className="text-muted-foreground">{fmt(e.startedAt)} · {e.startedBy}{e.durationMs != null ? ` · ${(e.durationMs / 1000).toFixed(1)}s` : ""}</span>
                  {e.output && <span className="text-muted-foreground">→ requirements v{e.output.requirementSetVersion}</span>}
                  {e.error && <span className="basis-full text-destructive">{e.error.message}</span>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
