"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { api } from "@/lib/api-client";
import { testingApi, type TestCasesResponse, type TestTraceability, type TestingOverview } from "@/lib/testing-api";
import { useAuth } from "@/context/auth-context";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import type { Project } from "@/types";
import { SecuritySection } from "@/components/testing/security-section";
import { errMessage, selectClass } from "@/components/ml/ml-ui";

const label = (s: string) => s.replaceAll("_", " ");

export function TestingView() {
  const { user } = useAuth();
  const params = useSearchParams();
  const wantedProject = params.get("project");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [overview, setOverview] = useState<TestingOverview | null>(null);
  const [cases, setCases] = useState<TestCasesResponse | null>(null);
  const [trace, setTrace] = useState<TestTraceability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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

  const load = useCallback(async (id: string) => {
    setLoading(true); setError(""); setOverview(null); setCases(null); setTrace(null);
    try {
      const [o, c, t] = await Promise.all([testingApi.overview(id), testingApi.cases(id), testingApi.traceability(id)]);
      setOverview(o); setCases(c); setTrace(t);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (projectId) void load(projectId); }, [projectId, load]);

  const agentHref = `/agent-studio?project=${encodeURIComponent(projectId)}&agent=testing`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Testing and Security</h1>
        <p className="text-sm text-muted-foreground">Testing results tied to requirements. Security findings are shown below the Testing section.</p>
      </div>

      {booting ? <Skeleton className="h-24 w-full" /> : bootError ? (
        <ErrorState message={bootError} onRetry={() => window.location.reload()} />
      ) : projects.length === 0 ? (
        <Card><EmptyState icon={FlaskConical} title="No projects yet" description="Create a project before viewing testing data." action={<Button asChild size="sm"><Link href="/projects">Go to Projects</Link></Button>} /></Card>
      ) : (
        <>
          <div className="max-w-sm">
            <label htmlFor="testing-project" className="mb-1 block text-sm font-medium">Project</label>
            <select id="testing-project" className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          <h2 className="text-lg font-semibold">Testing</h2>

          {loading ? <Skeleton className="h-48 w-full" /> : error ? (
            <ErrorState message={error} onRetry={() => void load(projectId)} />
          ) : overview && cases && trace ? (
            !overview.latest ? (
              <Card><EmptyState icon={FlaskConical} title="No testing artifact yet" description="No test suite has been generated for this project. Run the Testing Agent to generate test cases." action={<Button asChild size="sm"><Link href={agentHref}>Open Testing Agent</Link></Button>} /></Card>
            ) : (
              <div className="space-y-4">
                {overview.stale.isStale && (
                  <Alert>
                    Stale test suite: it was generated from older upstream artifacts.{" "}
                    {overview.stale.reasons.map((r) => `${label(r.artifactType)} v${r.usedVersion} → v${r.currentApprovedVersion}`).join("; ")}.{" "}
                    <Link className="underline" href={agentHref}>Re-run the Testing Agent</Link>.
                  </Alert>
                )}
                {overview.missingArtifacts.map((m) => <Alert key={m.type + m.reason}>{label(m.type)}: {m.reason}</Alert>)}

                <Card><CardContent className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Latest test suite v{overview.latest.version}</span>
                    <Badge>{overview.latest.status}</Badge>
                    {overview.approvedVersion !== null && <span className="text-muted-foreground">approved baseline v{overview.approvedVersion}</span>}
                  </div>
                  <p className="text-muted-foreground">{overview.latest.counts.cases} generated test cases · {overview.latest.counts.testFiles} test files · {overview.versions.length} version(s)</p>
                </CardContent></Card>

                <div className="grid gap-4 md:grid-cols-3">
                  <Card><CardContent className="space-y-1 p-4 text-sm">
                    <p className="font-medium">Generated tests (not executed)</p>
                    <p className="text-2xl font-semibold">{overview.summary.totalTestCases}</p>
                    <p className="text-muted-foreground">Generated test cases are designs, not test runs.</p>
                  </CardContent></Card>
                  <Card><CardContent className="space-y-1 p-4 text-sm">
                    <p className="font-medium">Requirement traceability coverage</p>
                    <p className="text-2xl font-semibold">{overview.requirementCoverage.percentage === null ? "N/A" : `${overview.requirementCoverage.percentage}%`}</p>
                    <p className="text-muted-foreground">{overview.requirementCoverage.requirementsCovered} of {overview.requirementCoverage.requirementsInScope} requirements linked to a test. This is not measured code coverage.</p>
                  </CardContent></Card>
                  <Card><CardContent className="space-y-1 p-4 text-sm">
                    <p className="font-medium">Measured code coverage</p>
                    <p className="text-2xl font-semibold">{overview.measuredCodeCoverage === null ? "Not measured" : `${overview.measuredCodeCoverage}%`}</p>
                    <p className="text-muted-foreground">No code coverage is measured by AI-Forge.</p>
                  </CardContent></Card>
                </div>

                <Card><CardContent className="space-y-2 p-4 text-sm">
                  <p className="font-medium">Execution: {label(overview.execution.status)} · {overview.execution.executedTests} executed</p>
                  <p className="text-muted-foreground">{overview.execution.note}</p>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(overview.summary.byExecutionStatus).map(([k, v]) => <Badge key={k}>{label(k)}: {v}</Badge>)}
                  </div>
                  <p className="text-muted-foreground">By category: {Object.entries(overview.summary.byCategory).filter(([, v]) => v > 0).map(([k, v]) => `${label(k)} ${v}`).join(", ") || "none"}</p>
                  <p className="text-muted-foreground">By priority: {Object.entries(overview.summary.byPriority).map(([k, v]) => `${k} ${v}`).join(", ")}</p>
                </CardContent></Card>

                <Card><CardContent className="space-y-2 p-4 text-sm">
                  <p className="font-medium">Requirements without linked tests ({trace.requirementsWithoutTests.length})</p>
                  {trace.requirementsWithoutTests.length === 0 ? <p className="text-muted-foreground">Every requirement in scope has at least one linked test.</p> : (
                    <ul className="list-disc pl-5">{trace.requirementsWithoutTests.map((r) => <li key={r.requirementId}>{r.requirementId}{r.title ? ` — ${r.title}` : ""}</li>)}</ul>
                  )}
                  {trace.testCasesWithoutRequirement.length > 0 && <p className="text-muted-foreground">Tests without a requirement: {trace.testCasesWithoutRequirement.join(", ")}</p>}
                  {trace.unknownRequirementIds.length > 0 && <p className="text-muted-foreground">Unknown requirement IDs referenced: {trace.unknownRequirementIds.join(", ")}</p>}
                </CardContent></Card>

                <Card><CardContent className="space-y-3 p-4 text-sm">
                  <p className="font-medium">Generated test cases ({cases.total})</p>
                  {cases.cases.length === 0 ? <p className="text-muted-foreground">The test suite contains no test cases.</p> : cases.cases.map((c) => (
                    <div key={c.id} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{c.id} · {c.title}</span>
                        <Badge>{label(c.type)}</Badge>
                        <Badge>{c.priority}</Badge>
                        <Badge>{label(c.executionStatus)}</Badge>
                      </div>
                      <p className="mt-1"><span className="font-medium">Expected:</span> {c.expected}</p>
                      <p className="text-muted-foreground">Requirements: {c.requirementIds.join(", ") || "none"}</p>
                    </div>
                  ))}
                </CardContent></Card>
              </div>
            )
          ) : null}

          <SecuritySection projectId={projectId} />
        </>
      )}
    </div>
  );
}
