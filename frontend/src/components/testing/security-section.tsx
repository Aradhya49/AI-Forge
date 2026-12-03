"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { fetchSecurity, type SecurityFinding, type SecurityOverview } from "@/lib/security-api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { errMessage } from "@/components/ml/ml-ui";

const SEV = ["critical", "high", "medium", "low", "info"] as const;
const label = (s: string) => s.replaceAll("_", " ");

function Counts({ title, total, by }: { title: string; total: number; by: Record<string, number> }) {
  return (
    <Card><CardContent className="space-y-2 p-4 text-sm">
      <p className="font-medium">{title}</p>
      <p className="text-2xl font-semibold">{total}</p>
      <div className="flex flex-wrap gap-2">{SEV.map((s) => <Badge key={s}>{s}: {by[s] ?? 0}</Badge>)}</div>
    </CardContent></Card>
  );
}

function Finding({ f }: { f: SecurityFinding }) {
  const ai = f.origin === "ai_analysis";
  const files = ai ? f.affectedFiles ?? [] : f.file ? [`${f.file}${f.line ? `:${f.line}` : ""}`] : [];
  return (
    <div className="rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{f.id} · {f.title}</span>
        <Badge>{f.severity}</Badge>
        <Badge>{ai ? "AI-generated · unverified" : "Static check · pattern match, unverified"}</Badge>
        {f.cwe && <Badge>{f.cwe}</Badge>}
        {f.category && <Badge>{label(f.category)}</Badge>}
      </div>
      {f.description && <p className="mt-1">{f.description}</p>}
      <p className="mt-1 text-muted-foreground">Affected files: {files.join(", ") || "none listed"}</p>
      {f.evidence && <p className="mt-1"><span className="font-medium">Evidence:</span> <code className="break-all">{f.evidence}</code></p>}
      {f.remediation && <p className="mt-1"><span className="font-medium">Recommended fix:</span> {f.remediation}</p>}
      {f.note && <p className="text-muted-foreground">{f.note}</p>}
    </div>
  );
}

export function SecuritySection({ projectId }: { projectId: string }) {
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (id: string) => {
    setLoading(true); setError(""); setData(null);
    try { setData(await fetchSecurity(id)); } catch (e) { setError(errMessage(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (projectId) void load(projectId); }, [projectId, load]);

  const agentHref = `/agent-studio?project=${encodeURIComponent(projectId)}&agent=security`;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Security</h2>
      {loading ? <Skeleton className="h-48 w-full" /> : error ? (
        <ErrorState message={error} onRetry={() => void load(projectId)} />
      ) : data ? (
        <div className="space-y-4">
          <Alert>{data.disclosure}</Alert>
          {data.stale.isStale && (
            <Alert>
              Stale security analysis: {data.stale.reasons.map((r) => `${label(r.artifactType)} ${r.usedVersion === null ? "not referenced" : `v${r.usedVersion}`} → v${r.currentVersion}`).join("; ")}.{" "}
              <Link className="underline" href={agentHref}>Re-run the Security Agent</Link>.
            </Alert>
          )}
          {data.warnings.filter((w) => w.code !== "security_analysis_stale").map((w) => <Alert key={w.code}>{w.message}</Alert>)}

          {!data.latest ? (
            <Card><EmptyState icon={ShieldCheck} title="No security artifact yet" description="No security analysis has been generated for this project. Run the Security Agent." action={<Button asChild size="sm"><Link href={agentHref}>Open Security Agent</Link></Button>} /></Card>
          ) : (
            <Card><CardContent className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Latest security analysis v{data.latest.version}</span>
                <Badge>{data.latest.status}</Badge>
                {data.approvedVersion !== null && <span className="text-muted-foreground">approved baseline v{data.approvedVersion}</span>}
              </div>
              {data.aiSummary && <p className="text-muted-foreground">{data.aiSummary}</p>}
            </CardContent></Card>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <Counts title="AI-generated findings (unverified)" total={data.summary.aiFindings.total} by={data.summary.aiFindings.bySeverity} />
            <Counts title="Deterministic static checks (unverified)" total={data.summary.staticFindings.total} by={data.summary.staticFindings.bySeverity} />
            <Card><CardContent className="space-y-1 p-4 text-sm">
              <p className="font-medium">Verified vulnerabilities</p>
              <p className="text-2xl font-semibold">{data.summary.verified.total}</p>
              <p className="text-muted-foreground">{data.verifiedVulnerabilities.note}</p>
            </CardContent></Card>
          </div>

          {data.latest && (
            <Card><CardContent className="space-y-3 p-4">
              <p className="text-sm font-medium">AI-generated security findings ({data.aiFindings.length})</p>
              {data.aiFindings.length === 0 ? <p className="text-sm text-muted-foreground">The security analysis lists no findings.</p> : data.aiFindings.map((f) => <Finding key={f.id} f={f} />)}
            </CardContent></Card>
          )}

          <Card><CardContent className="space-y-3 p-4">
            <p className="text-sm font-medium">Deterministic static code findings ({data.staticChecks.findings.length})</p>
            {data.staticChecks.ran ? (
              <p className="text-sm text-muted-foreground">Pattern checks ran over {data.staticChecks.filesScanned} files from source code v{data.staticChecks.sourceCodeVersion}. No external scanner was executed.</p>
            ) : (
              <p className="text-sm text-muted-foreground">Static checks did not run because no source code artifact exists.</p>
            )}
            {data.staticChecks.ran && data.staticChecks.findings.length === 0 && <p className="text-sm text-muted-foreground">No pattern matches found. This does not prove the code is secure.</p>}
            {data.staticChecks.findings.map((f) => <Finding key={f.id} f={f} />)}
          </CardContent></Card>
        </div>
      ) : null}
    </div>
  );
}
