"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BarChart3, RotateCw } from "lucide-react";
import { api } from "@/lib/api-client";
import { mlApi } from "@/lib/ml-api";
import { useAuth } from "@/context/auth-context";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { METHODOLOGY_LABELS, type Project } from "@/types";
import type { MlHealth } from "@/types/ml";
import { DefectPanel } from "./defect-panel";
import { EffortPanel } from "./effort-panel";
import { EvaluationPanel } from "./evaluation-panel";
import { RiskPanel } from "./risk-panel";
import { errMessage, selectClass } from "./ml-ui";

const TABS = [
  { id: "effort", label: "Effort estimation" },
  { id: "defect", label: "Defect prediction" },
  { id: "risk", label: "Project risk" },
  { id: "evaluation", label: "Research evaluation" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function MlIntelligenceView() {
  const { user } = useAuth();
  const params = useSearchParams();
  const wantedProject = params.get("project");

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [tab, setTab] = useState<TabId>("effort");

  const [health, setHealth] = useState<MlHealth | null>(null);
  const [healthError, setHealthError] = useState("");
  const [healthLoading, setHealthLoading] = useState(false);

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

  const checkHealth = useCallback(async (id: string) => {
    setHealthLoading(true);
    setHealthError("");
    setHealth(null);
    try {
      setHealth(await mlApi.health(id));
    } catch (e) {
      setHealthError(errMessage(e));
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (projectId) void checkHealth(projectId);
  }, [projectId, checkHealth]);

  const healthy = !!health && (health.status ?? "").toLowerCase() === "healthy";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">ML Intelligence</h1>
        <p className="mt-1 text-sm text-muted-foreground">Advisory effort estimates, defect-risk scores and a rule-based project risk check for the selected project, plus the evaluation results behind the trained models.</p>
      </div>

      {booting ? (
        <Skeleton className="h-28 w-full" />
      ) : bootError ? (
        <ErrorState title="Could not load your projects" message={bootError} onRetry={() => window.location.reload()} />
      ) : projects.length === 0 ? (
        <Card><EmptyState icon={BarChart3} title="No projects yet" description="Create a project first; ML Intelligence runs inside a project workspace." action={<Button asChild size="sm"><Link href="/projects">Go to Projects</Link></Button>} /></Card>
      ) : (
        <>
          <Card>
            <CardContent className="space-y-3 pt-5">
              <label className="block space-y-1 text-sm"><span>Project</span>
                <select aria-label="Project" className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name} — {METHODOLOGY_LABELS[p.methodology]}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {healthLoading ? <Badge variant="outline">Checking ML service…</Badge>
                  : healthy ? <Badge variant="success">ML service healthy</Badge>
                  : <Badge variant="destructive">ML service unavailable</Badge>}
                {healthy && <span>Effort model: {health?.effort_model ?? "?"} · Defect model: {health?.defect_model ?? "?"} · Risk engine: {health?.risk_engine ?? "?"}</span>}
                <Button size="sm" variant="ghost" onClick={() => void checkHealth(projectId)} disabled={healthLoading}><RotateCw /> Recheck</Button>
              </div>
              {!healthLoading && !healthy && (
                <Alert title="ML service not reachable">
                  {healthError || "The health check did not report a healthy service."} Predictions and evaluation results need the Express ML endpoints and the FastAPI service to be running.
                </Alert>
              )}
            </CardContent>
          </Card>

          <div className="inline-flex flex-wrap rounded-md border p-0.5" role="tablist" aria-label="ML Intelligence sections">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} type="button" onClick={() => setTab(t.id)}
                className={`rounded px-3 py-1.5 text-sm ${tab === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}>
                {t.label}
              </button>
            ))}
          </div>

          {/* All panels stay mounted (keyed by project) so typed inputs survive tab switches. */}
          {projectId && (
            <>
              <div role="tabpanel" hidden={tab !== "effort"}><EffortPanel key={`e-${projectId}`} projectId={projectId} /></div>
              <div role="tabpanel" hidden={tab !== "defect"}><DefectPanel key={`d-${projectId}`} projectId={projectId} /></div>
              <div role="tabpanel" hidden={tab !== "risk"}><RiskPanel key={`r-${projectId}`} projectId={projectId} /></div>
              <div role="tabpanel" hidden={tab !== "evaluation"}><EvaluationPanel key={`v-${projectId}`} projectId={projectId} active={tab === "evaluation"} /></div>
            </>
          )}
        </>
      )}
    </div>
  );
}
