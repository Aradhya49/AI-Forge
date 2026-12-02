"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { GitCompare, Loader2 } from "lucide-react";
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
import type { Project, RequirementSetSummary } from "@/types";
import type { AffectedArtifact, ChangeImpactResult, PathStep, RequirementsComparison } from "@/types/change-impact";

const selectClass = "h-9 rounded-md border border-input bg-card px-2 text-sm";
const errMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
const sevVariant = { high: "destructive", medium: "warning", low: "success", none: "secondary" } as const;
const show = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v));

function PathView({ path }: { path: PathStep[] }) {
  if (!path.length) return <p className="text-xs text-muted-foreground">No path.</p>;
  return (
    <ol className="space-y-1 text-xs">
      {path.map((s, i) => {
        const ev = s.evidence;
        return (
          <li key={i} className="rounded border px-2 py-1">
            <span className="font-mono">{String(s.from ?? s.source ?? "")}</span> → <span className="font-mono">{String(s.to ?? s.target ?? "")}</span>
            {s.type ? <Badge className="ml-2">{s.type}</Badge> : null}
            {ev ? (
              <div className="mt-1 text-muted-foreground">
                origin: {ev.origin || "—"}{ev.inferenceRule ? ` · rule: ${ev.inferenceRule}` : ""}{ev.versionMismatch ? " · version mismatch" : ""}
                {ev.evidence && Object.keys(ev.evidence).length ? <div className="break-all">evidence: {JSON.stringify(ev.evidence)}</div> : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function ArtifactList({ items }: { items: AffectedArtifact[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">No affected artifacts found in the traceability graph.</p>;
  return (
    <ul className="space-y-2">
      {items.map((a) => (
        <li key={a.entityKey} className="rounded-md border p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{a.node.title || a.entityKey}</span>
            <Badge>{a.node.nodeType}</Badge>
            <Badge variant={a.impactType === "direct" ? "default" : "secondary"}>{a.impactType} (depth {a.depth})</Badge>
            <Badge variant={sevVariant[a.severity]}>{a.severity}</Badge>
          </div>
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-muted-foreground">Dependency paths and evidence ({a.causedBy.length} cause{a.causedBy.length === 1 ? "" : "s"})</summary>
            {a.causedBy.map((c, i) => (
              <div key={i} className="mt-2">
                <p className="text-xs">
                  Caused by <b>{c.requirementId}</b> ({c.changeType}) · {c.severity} · rules: {c.rules.join(", ") || "—"} · basis: {c.requirementVersionBasis.join(", ") || "—"}
                </p>
                <PathView path={c.path} />
              </div>
            ))}
          </details>
        </li>
      ))}
    </ul>
  );
}

function ImpactResultView({ result }: { result: ChangeImpactResult }) {
  const s = result.summary;
  return (
    <div className="space-y-3">
      {result.hypothetical ? <Alert>Hypothetical what-if ({result.changeType}); nothing was saved.</Alert> : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={sevVariant[s.severity]}>overall: {s.severity}</Badge>
        <span>{s.totalAffectedArtifacts} affected · {s.direct} direct · {s.indirect} indirect</span>
        <span className="text-muted-foreground">high {s.bySeverity.high} / medium {s.bySeverity.medium} / low {s.bySeverity.low}</span>
      </div>
      {result.notFound?.length ? <Alert>Not found in graph: {result.notFound.join(", ")}</Alert> : null}
      {result.requestedButNotChanged?.length ? <Alert>Not changed between versions: {result.requestedButNotChanged.join(", ")}</Alert> : null}
      {result.requirements.map((r) => r.notes?.length ? <p key={r.requirementId} className="text-xs text-muted-foreground">{r.requirementId}: {r.notes.join(" ")}</p> : null)}
      <ArtifactList items={result.affectedArtifacts} />
      {result.method?.disclosure ? <p className="text-xs text-muted-foreground">{result.method.disclosure}</p> : null}
    </div>
  );
}

export function ChangeImpactView() {
  const { user } = useAuth();
  const wantedProject = useSearchParams().get("project");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [versions, setVersions] = useState<RequirementSetSummary[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cmp, setCmp] = useState<RequirementsComparison | null>(null);
  const [cmpLoading, setCmpLoading] = useState(false);
  const [error, setError] = useState("");
  const [impact, setImpact] = useState<ChangeImpactResult | null>(null);
  const [impactLabel, setImpactLabel] = useState("");
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState("");
  const [wiIds, setWiIds] = useState("");
  const [wiType, setWiType] = useState<"modified" | "removed">("modified");
  const [wi, setWi] = useState<ChangeImpactResult | null>(null);
  const [wiLoading, setWiLoading] = useState(false);
  const [wiError, setWiError] = useState("");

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
    setCmp(null); setImpact(null); setWi(null); setError(""); setImpactError(""); setWiError(""); setVersions([]); setFrom(""); setTo("");
    if (!projectId) return;
    let live = true;
    api.requirements.get(projectId).then((o) => {
      if (!live) return;
      const v = [...o.versions].sort((a, b) => a.version - b.version);
      setVersions(v);
      if (v.length >= 2) { setFrom(String(v[v.length - 2].version)); setTo(String(v[v.length - 1].version)); }
    }).catch((e) => { if (live) setError(errMessage(e)); });
    return () => { live = false; };
  }, [projectId]);

  async function compare() {
    setCmpLoading(true); setError(""); setCmp(null); setImpact(null); setImpactError("");
    try { setCmp(await traceabilityApi.compareRequirements(projectId, Number(from), Number(to))); } catch (e) { setError(errMessage(e)); } finally { setCmpLoading(false); }
  }
  async function analyze(reqId?: string) {
    setImpactLoading(true); setImpactError(""); setImpact(null); setImpactLabel(reqId ?? "all changed requirements");
    try { setImpact(await traceabilityApi.changeImpact(projectId, Number(from), Number(to), reqId)); } catch (e) { setImpactError(errMessage(e)); } finally { setImpactLoading(false); }
  }
  async function runWhatIf() {
    const ids = wiIds.split(/[\s,]+/).filter(Boolean);
    if (!ids.length) { setWiError("Enter at least one requirement id, e.g. FR-001."); return; }
    setWiLoading(true); setWiError(""); setWi(null);
    try { setWi(await traceabilityApi.whatIf(projectId, ids, wiType)); } catch (e) { setWiError(errMessage(e)); } finally { setWiLoading(false); }
  }

  if (booting) return <Skeleton className="h-40 w-full" />;
  if (bootError) return <ErrorState message={bootError} />;
  if (!projects.length) return <EmptyState icon={GitCompare} title="No projects" description="Create a project and generate requirements first." />;

  const sameVersion = from !== "" && from === to;
  const sections: Array<{ key: "added" | "removed" | "modified" | "unchanged"; label: string }> = [
    { key: "added", label: "Added" }, { key: "removed", label: "Removed" }, { key: "modified", label: "Modified" }, { key: "unchanged", label: "Unchanged" },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Change Impact Analysis</h1>
        <p className="text-sm text-muted-foreground">Compare two requirement versions and see which artifacts are affected.</p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <label className="text-sm">Project<br />
            <select className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="text-sm">Previous version<br />
            <select className={selectClass} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Select…</option>
              {versions.map((v) => <option key={v.version} value={v.version}>v{v.version} ({v.status})</option>)}
            </select>
          </label>
          <label className="text-sm">Updated version<br />
            <select className={selectClass} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Select…</option>
              {versions.map((v) => <option key={v.version} value={v.version}>v{v.version} ({v.status})</option>)}
            </select>
          </label>
          <Button onClick={compare} disabled={!from || !to || sameVersion || cmpLoading}>
            {cmpLoading ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}Compare
          </Button>
        </CardContent>
        {versions.length < 2 && !error ? <CardContent><p className="text-sm text-muted-foreground">This project has fewer than two requirement versions, so there is nothing to compare. You can still run what-if analysis below.</p></CardContent> : null}
        {sameVersion ? <CardContent><p className="text-sm text-muted-foreground">Choose two different versions.</p></CardContent> : null}
      </Card>

      {error ? <ErrorState message={error} onRetry={from && to ? compare : undefined} /> : null}
      {cmpLoading ? <Skeleton className="h-32 w-full" /> : null}

      {cmp ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">v{cmp.from.version} → v{cmp.to.version}: {cmp.summary.added} added, {cmp.summary.removed} removed, {cmp.summary.modified} modified, {cmp.summary.unchanged} unchanged</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {cmp.summary.added + cmp.summary.removed + cmp.summary.modified === 0 ? <p className="text-sm text-muted-foreground">No differences between these versions.</p> : (
              <Button onClick={() => analyze()} disabled={impactLoading}>Analyze impact of all changed requirements</Button>
            )}
            {sections.map(({ key, label }) => cmp[key].length === 0 ? null : (
              <div key={key}>
                <h3 className="mb-1 text-sm font-medium">{label} ({cmp[key].length})</h3>
                <ul className="space-y-2">
                  {cmp[key].map((c) => (
                    <li key={`${key}-${c.id}`} className="rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono">{c.id}</span><Badge>{c.section}</Badge><Badge variant={key === "added" ? "success" : key === "removed" ? "destructive" : key === "modified" ? "warning" : "secondary"}>{key}</Badge>
                        {key !== "unchanged" ? <Button size="sm" variant="outline" className="ml-auto" disabled={impactLoading} onClick={() => analyze(c.id)}>Analyze impact</Button> : null}
                      </div>
                      {key === "modified" && c.changes ? (
                        <table className="mt-2 w-full text-xs">
                          <thead><tr className="text-left text-muted-foreground"><th className="pr-2">Field</th><th className="pr-2">Previous</th><th>Updated</th></tr></thead>
                          <tbody>{c.changes.map((f) => <tr key={f.field} className="align-top"><td className="pr-2 font-medium">{f.field}</td><td className="break-words pr-2">{show(f.previous)}</td><td className="break-words">{show(f.updated)}</td></tr>)}</tbody>
                        </table>
                      ) : null}
                      {(key === "added" || key === "removed") && c.item ? (
                        <table className="mt-2 w-full text-xs"><tbody>
                          {Object.entries(c.item).filter(([k]) => k !== "id").map(([k, v]) => <tr key={k} className="align-top"><td className="pr-2 font-medium">{k}</td><td className="break-words">{show(v)}</td></tr>)}
                        </tbody></table>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {impactLoading ? <Skeleton className="h-32 w-full" /> : null}
      {impactError ? <ErrorState message={impactError} /> : null}
      {impact ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Impact: {impactLabel}</CardTitle></CardHeader>
          <CardContent>
            {impact.requirements.length === 0 ? <p className="text-sm text-muted-foreground">No changed functional/non-functional requirements to analyze.</p> : <ImpactResultView result={impact} />}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base">What-if analysis</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">Requirement ids (comma separated)<br />
              <input className={`${selectClass} w-64`} value={wiIds} placeholder="FR-001, NFR-002" onChange={(e) => setWiIds(e.target.value)} />
            </label>
            <label className="text-sm">Hypothetical change<br />
              <select className={selectClass} value={wiType} onChange={(e) => setWiType(e.target.value as "modified" | "removed")}>
                <option value="modified">Modified</option><option value="removed">Removed</option>
              </select>
            </label>
            <Button onClick={runWhatIf} disabled={wiLoading || !projectId}>{wiLoading ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}Run what-if</Button>
          </div>
          {wiError ? <ErrorState message={wiError} /> : null}
          {wiLoading ? <Skeleton className="h-24 w-full" /> : null}
          {wi ? (wi.requirements.length === 0 && !wi.notFound?.length ? <p className="text-sm text-muted-foreground">No results.</p> : <ImpactResultView result={wi} />) : null}
        </CardContent>
      </Card>
    </div>
  );
}
