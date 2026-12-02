"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, GitBranch, Loader2, Network, RotateCw, Zap } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { traceabilityApi } from "@/lib/traceability-api";
import { useAuth } from "@/context/auth-context";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { GraphCanvas } from "./graph-canvas";
import type { Project } from "@/types";
import { NODE_TYPE_LABELS, PHASE_LABELS, type ImpactItem, type ImpactResult, type TraceCoverage, type TraceGraph, type TraceNodeDetail, type TraceScope, type TraceSyncStatus } from "@/types/traceability";

const selectClass = "h-9 rounded-md border border-input bg-card px-2 text-sm";
const errMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
const SCOPE_HELP: Record<TraceScope, string> = {
  current: "Newest version of every artifact type (draft or approved).",
  approved: "Newest approved version of every artifact type. Drafts are excluded.",
  all: "Every stored version, including superseded history.",
};
const sevVariant = { high: "destructive", medium: "warning", low: "success", none: "secondary" } as const;
const pctText = (n: number | null) => (n === null ? "n/a" : `${n}%`);
const label = (t: string) => NODE_TYPE_LABELS[t] ?? t;

export function TraceabilityView() {
  const { user } = useAuth();
  const wantedProject = useSearchParams().get("project");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [scope, setScope] = useState<TraceScope>("current");

  const [graph, setGraph] = useState<TraceGraph | null>(null);
  const [coverage, setCoverage] = useState<TraceCoverage | null>(null);
  const [status, setStatus] = useState<TraceSyncStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [fType, setFType] = useState("");
  const [fPhase, setFPhase] = useState("");
  const [fVersion, setFVersion] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TraceNodeDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [impact, setImpact] = useState<ImpactResult | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState("");

  const project = projects.find((p) => p.id === projectId);
  const manage = !!project && (project.ownerId === user?.id || user?.role === "admin");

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

  const load = useCallback(async (id: string, sc: TraceScope) => {
    setLoading(true); setError("");
    try {
      // sequential first call: the server backfills a project's graph from stored artifacts on first read
      const g = await traceabilityApi.graph(id, sc);
      const [c, s] = await Promise.all([traceabilityApi.coverage(id, sc), traceabilityApi.status(id)]);
      setGraph(g); setCoverage(c); setStatus(s);
    } catch (e) {
      setError(errMessage(e)); setGraph(null); setCoverage(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setGraph(null); setCoverage(null); setStatus(null); setSelectedId(null); setDetail(null); setImpact(null); setImpactError(""); setNotice("");
    setFType(""); setFPhase(""); setFVersion("");
    if (projectId) void load(projectId, scope);
  }, [projectId, scope, load]);

  useEffect(() => {
    setDetail(null); setDetailError("");
    if (!projectId || !selectedId) return;
    let live = true;
    traceabilityApi.node(projectId, selectedId).then((d) => live && setDetail(d)).catch((e) => live && setDetailError(errMessage(e)));
    return () => { live = false; };
  }, [projectId, selectedId]);

  const visible = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] };
    const nodes = graph.nodes.filter((n) => (!fType || n.nodeType === fType) && (!fPhase || n.phase === fPhase) && (!fVersion || n.version === Number(fVersion)));
    const ids = new Set(nodes.map((n) => n.id));
    return { nodes, edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
  }, [graph, fType, fPhase, fVersion]);

  async function runImpact() {
    if (!projectId || !selectedId) return;
    setImpactLoading(true); setImpactError("");
    try {
      setImpact(await traceabilityApi.impact(projectId, selectedId, scope));
    } catch (e) {
      setImpact(null); setImpactError(errMessage(e));
    } finally {
      setImpactLoading(false);
    }
  }

  async function runSync(mode: "backfill" | "rebuild") {
    if (!projectId) return;
    setSyncing(true); setNotice(""); setError("");
    try {
      const r = await traceabilityApi.sync(projectId, mode);
      setNotice(`${mode === "rebuild" ? "Rebuilt" : "Synchronised"}: ${r.versionsSynced} artifact version(s) processed, ${r.edges} relationship(s) written.`);
      setImpact(null);
      await load(projectId, scope);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setSyncing(false);
    }
  }

  const impactForCanvas = impact ? { startId: impact.start.id, items: impact.affected } : null;
  const nodeTitle = (id: string) => graph?.nodes.find((n) => n.id === id)?.itemId ?? id.split("@")[0].split(":").slice(1).join(":");

  if (booting) return <Skeleton className="h-64 w-full" />;
  if (bootError) return <ErrorState message={bootError} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold"><Network className="size-6" aria-hidden /> Artifact Traceability</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">A version-aware graph of the artifacts AI-Forge generated and the relationships stored between them. Change impact is computed by graph traversal with transparent rules, not by an AI model.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Project" className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label="Graph scope" className={selectClass} value={scope} onChange={(e) => setScope(e.target.value as TraceScope)}>
            <option value="current">Current versions</option>
            <option value="approved">Approved only</option>
            <option value="all">All versions</option>
          </select>
          {manage ? (
            <>
              <Button variant="outline" size="sm" disabled={syncing || !projectId} onClick={() => runSync("backfill")}>{syncing ? <Loader2 className="animate-spin" /> : <RotateCw />} Sync</Button>
              <Button variant="ghost" size="sm" disabled={syncing || !projectId} onClick={() => runSync("rebuild")} title="Deletes and recomputes only the derived graph. Artifacts are never changed.">Rebuild</Button>
            </>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{SCOPE_HELP[scope]}</p>
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {projects.length === 0 ? <EmptyState icon={GitBranch} title="No projects yet" description="Create a project and generate artifacts to build its traceability graph." /> : null}
      {error ? <ErrorState message={error} onRetry={() => projectId && void load(projectId, scope)} /> : null}
      {loading && !graph ? <Skeleton className="h-96 w-full" /> : null}

      {graph && coverage ? (
        <>
          <CoverageSummary coverage={coverage} status={status} onSelect={setSelectedId} />

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Relationship graph</CardTitle>
              <CardDescription>
                {visible.nodes.length} of {graph.totals.nodes} artifact nodes, {visible.edges.length} of {graph.totals.edges} relationships shown. Columns follow SDLC phases; an arrow reads &ldquo;source relies on target&rdquo;. Dashed arrows are inferred.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <select aria-label="Filter by artifact type" className={selectClass} value={fType} onChange={(e) => setFType(e.target.value)}>
                  <option value="">All artifact types</option>
                  {graph.facets.nodeTypes.map((t) => <option key={t} value={t}>{label(t)}</option>)}
                </select>
                <select aria-label="Filter by SDLC phase" className={selectClass} value={fPhase} onChange={(e) => setFPhase(e.target.value)}>
                  <option value="">All SDLC phases</option>
                  {graph.facets.phases.map((p) => <option key={p} value={p}>{PHASE_LABELS[p] ?? p}</option>)}
                </select>
                <select aria-label="Filter by version" className={selectClass} value={fVersion} onChange={(e) => setFVersion(e.target.value)}>
                  <option value="">All versions</option>
                  {graph.facets.versions.map((v) => <option key={v} value={v}>Version {v}</option>)}
                </select>
                {(fType || fPhase || fVersion) ? <Button variant="ghost" size="sm" onClick={() => { setFType(""); setFPhase(""); setFVersion(""); }}>Clear filters</Button> : null}
              </div>
              {graph.nodes.length === 0 ? (
                <EmptyState icon={Network} title="No artifacts in this graph yet" description={scope === "approved" ? "No approved artifacts exist yet. Approve artifacts or switch the scope to Current versions." : "Generate and approve requirements and other artifacts in the Agent Studio, then return here."} />
              ) : visible.nodes.length === 0 ? (
                <EmptyState icon={Network} title="No nodes match these filters" description="Clear a filter to see more of the graph." />
              ) : (
                <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
                  <GraphCanvas nodes={visible.nodes} edges={visible.edges} selectedId={selectedId} impact={impactForCanvas} onSelect={setSelectedId} />
                  <aside className="space-y-3 text-sm" aria-label="Node details">
                    {!selectedId ? <p className="text-muted-foreground">Select a node to see its details, relationship evidence and to run an impact analysis.</p> : null}
                    {detailError ? <Alert variant="error">{detailError}</Alert> : null}
                    {selectedId && !detail && !detailError ? <Skeleton className="h-40 w-full" /> : null}
                    {detail ? <NodeDetails detail={detail} name={nodeTitle} onSelect={setSelectedId} onImpact={runImpact} impactLoading={impactLoading} /> : null}
                  </aside>
                </div>
              )}
              {graph.truncated ? <Note tone="warning">The graph is very large and was truncated. Use the filters to narrow it.</Note> : null}
            </CardContent>
          </Card>

          {impactError ? <Alert variant="error">{impactError}</Alert> : null}
          {impact ? <ImpactPanel impact={impact} onSelect={setSelectedId} nameOf={nodeTitle} /> : null}
        </>
      ) : null}
    </div>
  );
}

function Note({ tone, children }: { tone?: "warning"; children: React.ReactNode }) {
  return <div role="note" className={`rounded-md border px-3 py-2 text-sm ${tone === "warning" ? "border-warning/30 bg-warning/10" : "bg-muted/40 text-muted-foreground"}`}>{children}</div>;
}

function Stat({ title, value, sub, tone }: { title: string; value: React.ReactNode; sub?: string; tone?: "bad" }) {
  return (
    <div className="rounded-md border bg-card p-3">
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className={`text-xl font-semibold ${tone === "bad" ? "text-destructive" : ""}`}>{value}</p>
      {sub ? <p className="text-[11px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

function CoverageSummary({ coverage: c, status, onSelect }: { coverage: TraceCoverage; status: TraceSyncStatus | null; onSelect: (id: string) => void }) {
  const r = c.requirements;
  const skipped = status ? Object.values(status.skippedReferences).reduce((a, b) => a + b, 0) : 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Traceability coverage</CardTitle>
        <CardDescription>Calculated from stored artifacts and relationships. Denominator for requirement metrics: {r.total} requirement node(s) in this scope.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Stat title="Artifact nodes" value={c.totals.nodes} />
          <Stat title="Relationships" value={c.totals.edges} sub={`${c.edgesByOrigin.explicit ?? 0} explicit · ${c.edgesByOrigin.inferred ?? 0} inferred`} />
          <Stat title="With implementation" value={`${r.withImplementation}/${r.total}`} sub={`${pctText(r.implementationPercent)} (source file links)`} />
          <Stat title="With test reference" value={`${r.withTest}/${r.total}`} sub={`${pctText(r.testPercent)} (test case links)`} />
          <Stat title="Missing both" value={r.missingBoth} tone={r.missingBoth ? "bad" : undefined} sub={`${r.missingImplementation} no code · ${r.missingTest} no test`} />
          <Stat title="Unlinked nodes" value={c.orphans.count} sub={`${pctText(c.orphans.percent)} of nodes`} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(c.nodesByType).map(([t, n]) => <Badge key={t} variant="outline">{label(t)}: {n}</Badge>)}
        </div>
        {skipped > 0 ? <p className="text-xs text-muted-foreground">{skipped} reference(s) in stored artifacts could not be verified and were not turned into relationships.</p> : null}
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Per-requirement coverage and definitions</summary>
          <div className="mt-2 max-h-64 overflow-auto rounded border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted"><tr><th className="p-2">Requirement</th><th className="p-2">Code</th><th className="p-2">Design/plan</th><th className="p-2">Test</th></tr></thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.nodeId} className="cursor-pointer border-t hover:bg-accent" onClick={() => onSelect(i.nodeId)}>
                    <td className="p-2">{i.title}</td>
                    <td className="p-2">{i.hasImplementation ? "Yes" : "Missing"}</td><td className="p-2">{i.hasDesignOrPlan ? "Yes" : "None"}</td><td className="p-2">{i.hasTest ? "Yes" : "Missing"}</td>
                  </tr>
                ))}
                {r.items.length === 0 ? <tr><td className="p-2 text-muted-foreground" colSpan={4}>No requirements in this scope.</td></tr> : null}
              </tbody>
            </table>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{Object.values(c.definitions).map((d) => <li key={d}>{d}</li>)}</ul>
        </details>
      </CardContent>
    </Card>
  );
}

function NodeDetails({ detail, name, onSelect, onImpact, impactLoading }: { detail: TraceNodeDetail; name: (id: string) => string; onSelect: (id: string) => void; onImpact: () => void; impactLoading: boolean }) {
  const n = detail.node;
  const EdgeRow = ({ e, other, dir }: { e: TraceNodeDetail["incoming"][number]; other: string; dir: string }) => (
    <li className="rounded border p-2">
      <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => onSelect(other)}>{dir} {e.type} · {name(other)}</button>
      <p className="text-[11px] text-muted-foreground">
        <Badge variant={e.origin === "explicit" ? "success" : "warning"}>{e.origin}</Badge> asserted by {String(e.provenance?.artifactType ?? "?")} v{String(e.provenance?.version ?? "?")}
        {e.evidence?.field ? ` via field "${String(e.evidence.field)}"` : ""}{e.targetVersion !== e.sourceVersion || e.sourceVersion ? ` (source v${e.sourceVersion} → target v${e.targetVersion})` : ""}
      </p>
      {e.evidence?.excerpt ? <p className="mt-1 break-words rounded bg-muted px-1.5 py-1 font-mono text-[10px]">…{String(e.evidence.excerpt)}…</p> : null}
      {e.evidence?.note ? <p className="mt-1 text-[11px] italic text-muted-foreground">{String(e.evidence.note)}</p> : null}
    </li>
  );
  return (
    <div className="space-y-3">
      <div className="rounded-md border bg-card p-3">
        <p className="break-words font-semibold">{n.title}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          <Badge variant="outline">{label(n.nodeType)}</Badge>
          <Badge variant={n.status === "approved" ? "success" : n.status === "draft" ? "warning" : "secondary"}>{n.status}</Badge>
          <Badge variant="outline">v{n.version}</Badge>
          <Badge variant="outline">{PHASE_LABELS[n.phase] ?? n.phase}</Badge>
        </div>
        {detail.versions.length > 1 ? <p className="mt-2 text-[11px] text-muted-foreground">Also exists in: {detail.versions.filter((v) => v.nodeKey !== n.id).map((v) => `v${v.version} (${v.status})`).join(", ")}</p> : null}
        <Button size="sm" className="mt-3 w-full" onClick={onImpact} disabled={impactLoading}>{impactLoading ? <Loader2 className="animate-spin" /> : <Zap />} Analyze change impact</Button>
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">Relied on by ({detail.incoming.length})</p>
        <ul className="max-h-56 space-y-1.5 overflow-auto">{detail.incoming.map((e) => <EdgeRow key={e.id} e={e} other={e.source} dir="←" />)}{detail.incoming.length === 0 ? <li className="text-xs text-muted-foreground">Nothing links to this item.</li> : null}</ul>
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">Relies on ({detail.outgoing.length})</p>
        <ul className="max-h-56 space-y-1.5 overflow-auto">{detail.outgoing.map((e) => <EdgeRow key={e.id} e={e} other={e.target} dir="→" />)}{detail.outgoing.length === 0 ? <li className="text-xs text-muted-foreground">This item has no stored outgoing relationships.</li> : null}</ul>
      </div>
    </div>
  );
}

function ImpactPanel({ impact, onSelect, nameOf }: { impact: ImpactResult; onSelect: (id: string) => void; nameOf: (id: string) => string }) {
  const s = impact.summary;
  const group = (items: ImpactItem[]) => (
    <ul className="space-y-2">
      {items.map((i) => (
        <li key={i.node.id} className="rounded border p-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => onSelect(i.node.id)}>{i.node.itemId}</button>
            <Badge variant="outline">{label(i.node.nodeType)}</Badge>
            <Badge variant={sevVariant[i.severity]}>{i.severity}</Badge>
            <span className="text-[11px] text-muted-foreground">rule {i.rules.join(" + ")} · v{i.node.version} {i.node.status}{i.shortestPathCount > 1 ? ` · ${i.shortestPathCount} shortest paths` : ""}</span>
          </div>
          <p className="mt-1 break-words text-[11px] text-muted-foreground">
            Path: {nameOf(impact.start.id)}{i.path.map((st) => ` → [${st.edgeType}${st.origin === "inferred" ? ", inferred" : ""}] ${nameOf(st.to)}`).join("")}
          </p>
          {i.versionMismatch ? <p className="text-[11px] text-warning">The stored link references an older version of a linked item than the one now in scope.</p> : null}
        </li>
      ))}
    </ul>
  );
  const direct = impact.affected.filter((i) => i.impactType === "direct");
  const indirect = impact.affected.filter((i) => i.impactType === "indirect");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">Change impact: {impact.start.itemId} <Badge variant={sevVariant[s.severity]}>overall {s.severity}</Badge></CardTitle>
        <CardDescription>{s.direct} directly and {s.indirect} indirectly affected artifact(s). Severity: {s.bySeverity.high} high, {s.bySeverity.medium} medium, {s.bySeverity.low} low.{impact.truncated ? ` Traversal stopped at depth ${impact.maxDepth}.` : ""}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Note>{impact.method.disclosure}</Note>
        {s.total === 0 ? <EmptyState icon={GitBranch} title="No downstream artifacts found" description="No stored relationship shows anything depending on this item. This does not prove nothing is affected; it only means no link has been recorded." /> : null}
        {impact.circularDependencies.length ? <Note tone="warning"><AlertTriangle className="mr-1 inline size-4" aria-hidden />Circular dependency among: {impact.circularDependencies.map((c) => c.join(" ↔ ")).join("; ")}. Each item was counted once.</Note> : null}
        {impact.affectedPhases.length ? <div className="flex flex-wrap gap-1.5">{impact.affectedPhases.map((p) => <Badge key={p.phase} variant="outline">{PHASE_LABELS[p.phase] ?? p.phase}: {p.count}</Badge>)}</div> : null}
        {impact.recommendations.length ? (
          <div>
            <h3 className="mb-1 text-sm font-medium">Recommended actions (rule-based)</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm">{impact.recommendations.map((r) => <li key={r.artifactType}><strong className="capitalize">{r.action}</strong> {r.artifactType.replace("_", " ")}: {r.text}</li>)}</ul>
          </div>
        ) : null}
        {direct.length ? <div><h3 className="mb-1 text-sm font-medium">Directly affected ({direct.length})</h3>{group(direct)}</div> : null}
        {indirect.length ? <div><h3 className="mb-1 text-sm font-medium">Indirectly affected ({indirect.length})</h3>{group(indirect)}</div> : null}
        <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">How severity is decided</summary><ul className="mt-1 list-disc pl-5">{impact.method.severityRules.map((r) => <li key={r.id}><strong>{r.id}</strong> ({r.severity}): {r.text}</li>)}</ul></details>
      </CardContent>
    </Card>
  );
}
