"use client";

import { useState } from "react";
import { Gauge, Loader2 } from "lucide-react";
import { mlApi } from "@/lib/ml-api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { RiskAssessment, RiskInput } from "@/types/ml";
import { Stat, errMessage, fmt, isUnavailable, parseNumber } from "./ml-ui";

type Key = keyof RiskInput;

const FIELDS: { key: Key; label: string; hint: string; integer: boolean }[] = [
  { key: "total_tasks", label: "Total tasks", hint: "Must be at least 1", integer: true },
  { key: "overdue_tasks", label: "Overdue tasks", hint: "Cannot exceed total tasks", integer: true },
  { key: "blocked_tasks", label: "Blocked tasks", hint: "Cannot exceed total tasks", integer: true },
  { key: "critical_security_findings", label: "Critical security findings", hint: "Whole number ≥ 0", integer: true },
  { key: "requirement_changes", label: "Requirement changes", hint: "Whole number ≥ 0", integer: true },
  { key: "test_coverage", label: "Test coverage (%)", hint: "0–100", integer: false },
];

const FACTOR_LABELS: Record<string, string> = {
  overdue_tasks: "Overdue tasks",
  blocked_tasks: "Blocked tasks",
  security_findings: "Critical security findings",
  requirement_changes: "Requirement changes",
  missing_test_coverage: "Missing test coverage",
};

const levelVariant = (l: string) => (l === "high" ? "destructive" : l === "medium" ? "warning" : "success");

export function RiskPanel({ projectId }: { projectId: string }) {
  const [values, setValues] = useState<Record<Key, string>>({
    total_tasks: "", overdue_tasks: "", blocked_tasks: "", critical_security_findings: "", requirement_changes: "", test_coverage: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const [result, setResult] = useState<RiskAssessment | null>(null);

  async function assess() {
    setApiError("");
    const next: Partial<Record<Key, string>> = {};
    const parsed: Partial<Record<Key, number>> = {};
    for (const f of FIELDS) {
      const raw = values[f.key];
      const n = parseNumber(raw);
      if (raw.trim() === "") next[f.key] = "Required — enter 0 only if the value is truly zero";
      else if (n === null) next[f.key] = "Enter a valid number";
      else if (f.integer && !Number.isInteger(n)) next[f.key] = "Must be a whole number";
      else if (n < 0) next[f.key] = "Must be ≥ 0";
      else parsed[f.key] = n;
    }
    if (!next.total_tasks && (parsed.total_tasks ?? 0) < 1) next.total_tasks = "Must be at least 1";
    if (parsed.total_tasks !== undefined && parsed.total_tasks >= 1) {
      if (!next.overdue_tasks && (parsed.overdue_tasks ?? 0) > parsed.total_tasks) next.overdue_tasks = "Cannot exceed total tasks";
      if (!next.blocked_tasks && (parsed.blocked_tasks ?? 0) > parsed.total_tasks) next.blocked_tasks = "Cannot exceed total tasks";
    }
    if (!next.test_coverage && (parsed.test_coverage ?? 0) > 100) next.test_coverage = "Must be between 0 and 100";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setLoading(true);
    try {
      setResult(await mlApi.risk(projectId, parsed as RiskInput));
    } catch (e) {
      setResult(null);
      setApiError(isUnavailable(e) ? `The ML service is unavailable right now. ${errMessage(e)}` : errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  const factors = result ? Object.entries(result.factors ?? {}).sort((a, b) => b[1] - a[1]) : [];
  const maxFactor = Math.max(1, ...factors.map(([, v]) => v));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Project risk inputs</CardTitle>
          <CardDescription>Enter current project figures. AI-Forge does not yet collect these automatically, and no field is defaulted to zero.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <label key={f.key} className="block space-y-1 text-sm">
                <span>{f.label}</span>
                <Input
                  inputMode={f.integer ? "numeric" : "decimal"}
                  autoComplete="off"
                  value={values[f.key]}
                  aria-invalid={!!errors[f.key]}
                  onChange={(e) => {
                    setValues((v) => ({ ...v, [f.key]: e.target.value }));
                    if (errors[f.key]) setErrors((er) => ({ ...er, [f.key]: undefined }));
                  }}
                />
                {errors[f.key] ? <span className="text-xs text-destructive">{errors[f.key]}</span> : <span className="text-xs text-muted-foreground">{f.hint}</span>}
              </label>
            ))}
          </div>
          {apiError && <Alert title="Assessment failed">{apiError}</Alert>}
          <Button onClick={() => void assess()} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <Gauge />} {loading ? "Assessing…" : "Assess project risk"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Risk assessment</CardTitle>
          <CardDescription>Computed from fixed scoring rules over the figures you entered. It is a rule-based assessment, not a trained ML model.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!result ? (
            <p className="text-sm text-muted-foreground">Submit the inputs to see the result here.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Rule-based (not ML)</Badge>
                {result.advisory_only && <Badge variant="warning">Advisory only</Badge>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Stat label="Risk score" value={`${fmt(result.risk_score, 2)} / 100`} />
                <Stat label="Risk level" value={<Badge variant={levelVariant(result.risk_level)} className="text-sm capitalize">{result.risk_level}</Badge>} />
              </div>
              <div>
                <h3 className="mb-2 text-sm font-medium">Contributing factors (points)</h3>
                {factors.length === 0 ? <p className="text-sm text-muted-foreground">No factors returned.</p> : (
                  <ul className="space-y-2">
                    {factors.map(([k, v]) => (
                      <li key={k} className="text-sm">
                        <div className="flex justify-between"><span>{FACTOR_LABELS[k] ?? k.replace(/_/g, " ")}</span><span className="tabular-nums">{fmt(v, 2)}</span></div>
                        <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${(v / maxFactor) * 100}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-medium">Recommendations</h3>
                {(result.recommendations ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No specific recommendations were triggered for these inputs.</p> : (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{result.recommendations.map((r) => <li key={r}>{r}</li>)}</ul>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
