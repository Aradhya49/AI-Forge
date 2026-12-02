"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Loader2, Network, Play, RotateCcw } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import type { ArtifactOverviewItem, Orchestration, OrchestratorPlan, Project } from "@/types";

const POLL_MS = 2500;
const selectClass = "h-10 w-full rounded-md border border-input bg-card px-3 text-sm";
const stepBadge = { pending: "outline", running: "default", completed: "success", failed: "destructive", blocked: "warning", skipped: "secondary" } as const;
const orchBadge = { running: "default", waiting: "warning", failed: "destructive", completed: "success" } as const;
const statusBadge = { draft: "warning", approved: "success", superseded: "outline" } as const;
const errMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "");

export function OrchestratorPanel({ project, manage, llmReady, wantedPhase }: { project: Project; manage: boolean; llmReady: boolean; wantedPhase?: string | null }) {
  const [plan, setPlan] = useState<OrchestratorPlan | null>(null);
  const [overview, setOverview] = useState<ArtifactOverviewItem[]>([]);
  const [orch, setOrch] = useState<Orchestration | null>(null);
  const [phaseId, setPhaseId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout>>();

  const load = useCallback(async () => {
    const [p, o] = await Promise.all([api.orchestrator.plan(project.id), api.artifacts.overview(project.id)]);
    setPlan(p); setOverview(o.items);
    return p;
  }, [project.id]);

  useEffect(() => {
    setPlan(null); setOrch(null); setError(""); setLoading(true);
    let live = true;
    (async () => {
      try {
        const p = await load();
        if (!live) return;
        setOrch(p.lastOrchestration);
        const usable = p.phases.filter((x) => x.agents.length);
        setPhaseId((usable.find((x) => x.phaseId === wantedPhase) ?? usable.find((x) => x.status === "active") ?? usable[0])?.phaseId ?? "");
      } catch (e) { if (live) setError(errMessage(e)); } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [load, wantedPhase]);

  // poll while the orchestration is running
  useEffect(() => {
    if (!orch || orch.status !== "running") return;
    let live = true;
    const tick = async () => {
      try {
        const next = await api.orchestrator.get(project.id, orch.id);
        if (!live) return;
        setOrch(next);
        if (next.status === "running") pollRef.current = setTimeout(tick, POLL_MS);
        else await load();
      } catch (e) { if (live) setError(`Lost contact while checking progress: ${errMessage(e)}`); }
    };
    pollRef.current = setTimeout(tick, POLL_MS);
    return () => { live = false; if (pollRef.current) clearTimeout(pollRef.current); };
  }, [orch, project.id, load]);

  async function start() {
    if (!phaseId) return;
    setBusy(true); setError("");
    try { setOrch(await api.orchestrator.start(project.id, { phaseId })); } catch (e) { setError(e instanceof ApiError && e.details ? Object.values(e.details).flat().join(" ") || e.message : errMessage(e)); } finally { setBusy(false); }
  }
  async function resume() {
    if (!orch) return;
    setBusy(true); setError("");
    try { setOrch(await api.orchestrator.resume(project.id, orch.id)); } catch (e) { setError(errMessage(e)); } finally { setBusy(false); }
  }

  if (loading) return <Skeleton className="h-64 w-full" />;
  const phases = (plan?.phases ?? []).filter((p) => p.agents.length);
  const phase = phases.find((p) => p.phaseId === phaseId);
  const running = busy || orch?.status === "running";
  const canStart = manage && !!phase && phase.status === "active" && llmReady && !running && phase.agents.length > 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Multi-agent orchestrator</CardTitle>
          <CardDescription>Selects the agents that fit a phase of this project&apos;s methodology and runs them in dependency order. It stops at approvals: it never approves anything, and only approved outputs are passed on.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!plan?.initialized ? (
            <Alert title="Workflow not initialized">Generate this project&apos;s SDLC workflow first. <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link></Alert>
          ) : phases.length === 0 ? (
            <Alert title="No specialised agent fits this workflow">Requirements phases use the Requirements Analysis Agent.</Alert>
          ) : (
            <>
              <label className="block space-y-1 text-sm"><span>Workflow phase</span>
                <select aria-label="Workflow phase" className={selectClass} value={phaseId} disabled={running} onChange={(e) => setPhaseId(e.target.value)}>
                  {phases.map((p) => <option key={p.phaseId} value={p.phaseId}>{p.name} (cycle {plan.cycle}) — {p.status.replaceAll("_", " ")}</option>)}
                </select>
              </label>
              {phase && (
                <ul className="divide-y rounded-md border text-sm" aria-label="Agents selected for this phase">
                  {phase.agents.map((a, i) => (
                    <li key={a.agentType} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                      <span className="w-5 text-muted-foreground">{i + 1}.</span>
                      <span className="font-medium">{a.label}</span>
                      {a.ready ? <Badge variant="success">Inputs approved</Badge> : <Badge variant="warning">Needs approved: {a.missing.join(", ")}</Badge>}
                      {a.latestVersion && <Badge variant={a.latestStatus ? statusBadge[a.latestStatus] : "outline"}>v{a.latestVersion} {a.latestStatus}</Badge>}
                      {a.upToDate && <Badge variant="outline">Up to date: will be skipped</Badge>}
                      <Link className="ml-auto text-xs underline" href={`/agent-studio?project=${encodeURIComponent(project.id)}&agent=${a.agentType}&phase=${encodeURIComponent(phase.phaseId)}`}>Open</Link>
                    </li>
                  ))}
                </ul>
              )}
              {phase && phase.status !== "active" && <Alert title={`Phase is ${phase.status.replaceAll("_", " ")}`}>Agents run only while their phase is active. <Link className="underline" href="/sdlc-workspace">Open SDLC Workspace</Link></Alert>}
              {!manage && <p className="text-sm text-muted-foreground">Read-only access: only the owner or an admin can run the orchestrator.</p>}
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => void start()} disabled={!canStart}>{running ? <Loader2 className="animate-spin" /> : <Play />} {running ? "Orchestrating…" : "Run agents for this phase"}</Button>
                {orch && (orch.status === "waiting" || orch.status === "failed") && manage && (
                  <Button variant="outline" onClick={() => void resume()} disabled={running || !llmReady}><RotateCcw /> {orch.status === "failed" ? "Retry failed steps" : "Continue after approvals"}</Button>
                )}
              </div>
            </>
          )}
          {error && <Alert title="Could not complete the action">{error}</Alert>}
        </CardContent>
      </Card>

      {orch && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2"><CardTitle>Latest orchestration</CardTitle><Badge variant={orchBadge[orch.status]}>{orch.status}</Badge></div>
            <CardDescription>{orch.phaseName} · cycle {orch.cycle} · started by {orch.startedBy} · {fmt(orch.startedAt)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y rounded-md border text-sm">
              {orch.steps.map((s) => (
                <li key={s.agentType} className="space-y-1 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{s.label}</span>
                    <Badge variant={stepBadge[s.status]}>{s.status}</Badge>
                    {s.artifactVersion && <span className="text-xs text-muted-foreground">artifact v{s.artifactVersion}</span>}
                    {s.attempts > 1 && <span className="text-xs text-muted-foreground">{s.attempts} attempts</span>}
                    {s.status === "skipped" && <span className="text-xs text-muted-foreground">inputs unchanged: no AI call made</span>}
                  </div>
                  {s.status === "blocked" && <p className="flex items-center gap-2 text-xs text-warning"><AlertTriangle className="size-3.5" aria-hidden /> Waiting for you to approve: {s.blockedBy.join(", ")}</p>}
                  {s.error && <p className="text-xs text-destructive">{s.error.message}</p>}
                </li>
              ))}
            </ul>
            {orch.status === "waiting" && <p className="text-sm text-muted-foreground">Review and approve the required artifacts in the Agent Studio, then choose &ldquo;Continue after approvals&rdquo;. Finished steps are kept.</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Project artifacts</CardTitle><CardDescription>What exists and what is approved. &ldquo;Built on outdated input&rdquo; means a newer approved version of something it used now exists.</CardDescription></CardHeader>
        <CardContent className="px-0 pb-0">
          {overview.every((o) => !o.latest) ? (
            <EmptyState icon={Network} title="No artifacts yet" description="Run the Requirements Analysis Agent and approve its output to start the chain." />
          ) : (
            <ul className="divide-y border-t">
              {overview.map((o) => (
                <li key={o.type} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <span className="w-44 font-medium">{o.label}</span>
                  {o.latest ? <Badge variant={statusBadge[o.latest.status]}>latest v{o.latest.version} {o.latest.status}</Badge> : <Badge variant="outline">none</Badge>}
                  {o.approvedVersion && <Badge variant="success">approved v{o.approvedVersion}</Badge>}
                  {o.stale.length > 0 && <Badge variant="warning">Built on outdated input: {o.stale.map((s) => `${s.artifactType.replaceAll("_", " ")} v${s.usedVersion} → v${s.currentApprovedVersion}`).join(", ")}</Badge>}
                  <Link className="ml-auto text-xs underline" href={`/agent-studio?project=${encodeURIComponent(project.id)}&agent=${o.agentType}`}>Open</Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
