"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ListChecks, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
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
import type { ConsistencyFinding, ConsistencyResult, FindingType } from "@/types/consistency";

const selectClass = "h-9 rounded-md border border-input bg-card px-2 text-sm";
const errMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
const sevVariant = { high: "destructive", medium: "warning", low: "success", none: "secondary" } as const;
const label = (t: string) => t.replace(/_/g, " ");

const GROUPS: Array<{ title: string; types: FindingType[] }> = [
  { title: "Stale artifacts", types: ["stale_downstream_artifact"] },
  { title: "Missing implementation and test traceability", types: ["requirement_without_implementation", "requirement_without_test"] },
  { title: "Invalid references", types: ["invalid_artifact_reference", "reference_to_removed_requirement", "reference_to_unknown_requirement"] },
  { title: "Missing upstream artifacts", types: ["missing_upstream_artifact"] },
  { title: "Other findings", types: ["unlinked_artifact", "circular_dependency"] },
];

function FindingItem({ f }: { f: ConsistencyFinding }) {
  const a = f.artifact;
  return (
    <li className="rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{a.title || a.itemId || a.entityKey || a.nodeKey || "Artifact"}</span>
        {a.artifactType ? <Badge>{a.artifactType}</Badge> : null}
        {a.version !== undefined && a.version !== null ? <Badge variant="secondary">v{a.version}</Badge> : null}
        <Badge variant={sevVariant[f.severity]}>{f.severity}</Badge>
        <Badge variant={f.classification === "confirmed_inconsistency" ? "destructive" : "secondary"}>{label(f.classification)}</Badge>
        <Badge variant="outline">{label(f.type)}</Badge>
      </div>
      <p className="mt-2"><b>Recommended action:</b> {f.recommendedAction}</p>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-muted-foreground">Supporting evidence</summary>
        <table className="mt-1 w-full text-xs"><tbody>
          {Object.entries(f.evidence || {}).map(([k, v]) => (
            <tr key={k} className="align-top"><td className="pr-2 font-medium">{k}</td><td className="break-all">{typeof v === "string" ? v : JSON.stringify(v)}</td></tr>
          ))}
          {a.entityKey ? <tr className="align-top"><td className="pr-2 font-medium">entityKey</td><td className="break-all">{a.entityKey}</td></tr> : null}
        </tbody></table>
      </details>
    </li>
  );
}

export function ConsistencyView() {
  const { user } = useAuth();
  const wantedProject = useSearchParams().get("project");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [result, setResult] = useState<ConsistencyResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sev, setSev] = useState("all");
  const [type, setType] = useState("all");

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

  useEffect(() => { setResult(null); setError(""); setSev("all"); setType("all"); }, [projectId]);

  async function run() {
    setLoading(true); setError(""); setResult(null);
    try { setResult(await traceabilityApi.consistency(projectId)); } catch (e) { setError(errMessage(e)); } finally { setLoading(false); }
  }

  const filtered = useMemo(
    () => (result?.findings ?? []).filter((f) => (sev === "all" || f.severity === sev) && (type === "all" || f.type === type)),
    [result, sev, type],
  );

  if (booting) return <Skeleton className="h-40 w-full" />;
  if (bootError) return <ErrorState message={bootError} />;
  if (!projects.length) return <EmptyState icon={ListChecks} title="No projects" description="Create a project and generate artifacts first." />;

  const s = result?.summary;
  const known = new Set(GROUPS.flatMap((g) => g.types));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Consistency Monitor</h1>
        <p className="text-sm text-muted-foreground">Read-only, rule-based checks for stale artifacts, traceability gaps and invalid references.</p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <label className="text-sm">Project<br />
            <select className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <Button onClick={run} disabled={!projectId || loading}>
            {loading ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}Run consistency analysis
          </Button>
        </CardContent>
      </Card>

      {loading ? <Skeleton className="h-40 w-full" /> : null}
      {error ? <ErrorState message={error} onRetry={run} /> : null}

      {result && s ? (
        <>
          <Card>
            <CardHeader><CardTitle className="text-base">Summary</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={sevVariant[s.overallSeverity]}>overall: {s.overallSeverity}</Badge>
                <span>{s.totalFindings} finding{s.totalFindings === 1 ? "" : "s"}</span>
                <span className="text-muted-foreground">high {s.bySeverity.high} / medium {s.bySeverity.medium} / low {s.bySeverity.low}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="destructive">{s.byClassification.confirmed_inconsistency} confirmed inconsistenc{s.byClassification.confirmed_inconsistency === 1 ? "y" : "ies"}</Badge>
                <Badge variant="secondary">{s.byClassification.missing_traceability} missing traceability (gaps)</Badge>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {Object.entries(s.byType).filter(([, n]) => n > 0).map(([t, n]) => <Badge key={t} variant="outline">{label(t)}: {n}</Badge>)}
              </div>
              {result.method?.note ? <p className="text-xs text-muted-foreground">{result.method.note}</p> : null}
            </CardContent>
          </Card>

          {s.totalFindings === 0 ? (
            <Alert>No findings. The traceability graph is consistent for this project.</Alert>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm">Severity<br />
                  <select className={selectClass} value={sev} onChange={(e) => setSev(e.target.value)}>
                    <option value="all">All</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                  </select>
                </label>
                <label className="text-sm">Finding type<br />
                  <select className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
                    <option value="all">All</option>
                    {Object.keys(s.byType).map((t) => <option key={t} value={t}>{label(t)} ({s.byType[t]})</option>)}
                  </select>
                </label>
                <span className="pb-2 text-sm text-muted-foreground">{filtered.length} shown</span>
              </div>
              {filtered.length === 0 ? <p className="text-sm text-muted-foreground">No findings match the selected filters.</p> : null}
              {[...GROUPS, { title: "Uncategorized", types: [] as FindingType[] }].map((g) => {
                const items = filtered.filter((f) => (g.types.length ? g.types.includes(f.type) : !known.has(f.type)));
                if (!items.length) return null;
                return (
                  <Card key={g.title}>
                    <CardHeader><CardTitle className="text-base">{g.title} ({items.length})</CardTitle></CardHeader>
                    <CardContent><ul className="space-y-2">{items.map((f) => <FindingItem key={f.id} f={f} />)}</ul></CardContent>
                  </Card>
                );
              })}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
