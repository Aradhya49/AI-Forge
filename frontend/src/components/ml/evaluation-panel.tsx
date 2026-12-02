"use client";

import { useCallback, useEffect, useState } from "react";
import { FlaskConical, RotateCw } from "lucide-react";
import { mlApi } from "@/lib/ml-api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import type { ClassificationMetrics, DefectReport, EffortReport, MlMetricsResponse, RegressionMetrics } from "@/types/ml";
import { Stat, errMessage, fmt } from "./ml-ui";

const num = (v: number | undefined) => (typeof v === "number" ? v.toLocaleString() : "—");

function MetricTable<K extends string>({ columns, rows, highlight }: { columns: { key: K; label: string }[]; rows: { name: string; metrics?: { [P in K]?: number | number[][] }; tag?: string }[]; highlight?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th className="py-2 pr-4 font-medium">Model</th>
            {columns.map((c) => <th key={c.key} className="px-2 py-2 text-right font-medium">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className={`border-b last:border-0 ${r.name === highlight ? "bg-primary/5" : ""}`}>
              <td className="py-2 pr-4">{r.name}{r.tag ? <Badge variant="outline" className="ml-2">{r.tag}</Badge> : null}</td>
              {columns.map((c) => <td key={c.key} className="px-2 py-2 text-right tabular-nums">{fmt(typeof r.metrics?.[c.key] === "number" ? (r.metrics?.[c.key] as number) : undefined)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const REG_COLS: { key: keyof RegressionMetrics; label: string }[] = [
  { key: "MAE", label: "MAE" }, { key: "RMSE", label: "RMSE" }, { key: "R2", label: "R²" },
];
const CLS_COLS: { key: keyof ClassificationMetrics; label: string }[] = [
  { key: "accuracy", label: "Accuracy" }, { key: "precision", label: "Precision" }, { key: "recall", label: "Recall" },
  { key: "f1", label: "F1" }, { key: "roc_auc", label: "ROC-AUC" },
];

function Limitations({ report, fallback }: { report: { limitations?: string[] | string }; fallback: string[] }) {
  const fromReport = Array.isArray(report.limitations) ? report.limitations : report.limitations ? [report.limitations] : [];
  const items = [...fromReport, ...fallback];
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">Limitations</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{items.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}

function EffortSection({ r }: { r: EffortReport }) {
  const baseline = r.test_baseline ?? r.test_median_baseline;
  const test = r.test_results;
  const beats = typeof r.beats_test_baseline === "boolean" ? r.beats_test_baseline : test?.MAE !== undefined && baseline?.MAE !== undefined ? test.MAE < baseline.MAE : undefined;
  const validation = Object.entries(r.validation_results ?? {});
  const projectLists: [string, string[] | undefined][] = [["Training projects", r.training_projects], ["Validation projects", r.validation_projects], ["Test projects", r.test_projects]];
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">Effort estimation — {r.dataset ?? "dataset unknown"}{r.experiment ? ` (${r.experiment})` : ""}</CardTitle>
          <Badge variant="default">Trained ML model</Badge>
        </div>
        <CardDescription>Story-point regression from task title and description text.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Selected model" value={<span className="text-base">{r.selected_model ?? "—"}</span>} />
          <Stat label="Records" value={num(r.records)} hint={r.split_method} />
          {r.training_records !== undefined && <Stat label="Train / val / test" value={<span className="text-base">{num(r.training_records)} / {num(r.validation_records)} / {num(r.test_records)}</span>} />}
          <Stat label="Beats test baseline" value={beats === undefined ? "—" : beats ? "Yes" : "No"} hint="Median-prediction baseline, by MAE" />
        </div>

        <div>
          <h3 className="mb-1 text-sm font-medium">Held-out test set: trained model vs baseline</h3>
          <MetricTable columns={REG_COLS} rows={[{ name: r.selected_model ?? "Selected model", metrics: test, tag: "selected" }, { name: "Baseline (median)", metrics: baseline }]} />
          {test?.R2 !== undefined && test.R2 < 0 && (
            <p className="mt-2 text-xs text-muted-foreground">A negative R² means the model explains less variance than always predicting the mean of the test targets. Compare MAE and RMSE with the baseline rather than reading the estimate as accurate.</p>
          )}
        </div>

        {validation.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-medium">Validation comparison (model selection)</h3>
            <MetricTable
              columns={REG_COLS}
              highlight={r.selected_model}
              rows={[
                ...(r.validation_baseline ? [{ name: "Baseline (median)", metrics: r.validation_baseline }] : []),
                ...validation.map(([name, metrics]) => ({ name, metrics })),
              ]}
            />
            {typeof r.beats_validation_baseline === "boolean" && !r.beats_validation_baseline && (
              <p className="mt-2 text-xs text-muted-foreground">The report states the selected model did not beat the validation baseline on MAE.</p>
            )}
          </div>
        )}

        {projectLists.some(([, p]) => p?.length) && (
          <div className="space-y-1 text-xs text-muted-foreground">
            {projectLists.map(([label, p]) => p?.length ? <p key={label}><span className="font-medium text-foreground">{label}:</span> {p.join(", ")}</p> : null)}
          </div>
        )}

        <Limitations report={r} fallback={[
          "Story points are subjective and differ between teams and projects; the split is project-disjoint, so test scores reflect unseen projects.",
          "The model sees only task text, with no team, velocity or codebase context.",
        ]} />
      </CardContent>
    </Card>
  );
}

function ConfusionMatrix({ m }: { m: number[][] }) {
  if (!Array.isArray(m) || m.length !== 2 || m.some((row) => !Array.isArray(row) || row.length !== 2)) return null;
  const cells = [["True negative", m[0][0]], ["False positive", m[0][1]], ["False negative", m[1][0]], ["True positive", m[1][1]]] as const;
  return (
    <div>
      <h3 className="mb-1 text-sm font-medium">Confusion matrix (test set)</h3>
      <div className="grid max-w-md grid-cols-[auto_1fr_1fr] gap-1 text-center text-sm">
        <div />
        <div className="text-xs text-muted-foreground">Predicted: not defective</div>
        <div className="text-xs text-muted-foreground">Predicted: defective</div>
        <div className="self-center pr-2 text-right text-xs text-muted-foreground">Actual: not defective</div>
        <Cell label={cells[0][0]} v={cells[0][1]} /><Cell label={cells[1][0]} v={cells[1][1]} />
        <div className="self-center pr-2 text-right text-xs text-muted-foreground">Actual: defective</div>
        <Cell label={cells[2][0]} v={cells[2][1]} /><Cell label={cells[3][0]} v={cells[3][1]} />
      </div>
    </div>
  );
}
const Cell = ({ label, v }: { label: string; v: number }) => (
  <div className="rounded-md border p-2"><p className="text-lg font-semibold tabular-nums">{v.toLocaleString()}</p><p className="text-xs text-muted-foreground">{label}</p></div>
);

function DefectSection({ r }: { r: DefectReport }) {
  const test = r.test_results;
  const baseline = r.test_baseline;
  const validation = Object.entries(r.validation_results ?? {});
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">Defect prediction — {r.dataset ?? "dataset unknown"}</CardTitle>
          <Badge variant="default">Trained ML model</Badge>
        </div>
        <CardDescription>Binary module-level defect classifier on {r.features?.length ?? "the required"} static code metrics.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Selected model" value={<span className="text-base">{r.selected_model ?? "—"}</span>} hint={r.selection_metric ? `Selected by ${r.selection_metric}` : undefined} />
          <Stat label="Original → clean records" value={<span className="text-base">{num(r.original_records)} → {num(r.clean_records)}</span>} hint={`${num(r.duplicates_removed)} duplicates, ${num(r.conflicting_rows_removed)} conflicting rows removed`} />
          <Stat label="Train / val / test" value={<span className="text-base">{num(r.training_records)} / {num(r.validation_records)} / {num(r.test_records)}</span>} />
          <Stat label="Test ROC-AUC" value={fmt(test?.roc_auc)} />
        </div>

        <div>
          <h3 className="mb-1 text-sm font-medium">Held-out test set: trained model vs baseline</h3>
          <MetricTable columns={CLS_COLS} rows={[{ name: r.selected_model ?? "Selected model", metrics: test, tag: "selected" }, { name: "Baseline (majority class)", metrics: baseline }]} />
          {baseline?.accuracy !== undefined && test?.accuracy !== undefined && baseline.accuracy > test.accuracy && (
            <p className="mt-2 text-xs text-muted-foreground">The baseline has higher accuracy only because it always predicts the majority (non-defective) class; its precision, recall and F1 are zero. Judge the model by F1 and ROC-AUC.</p>
          )}
        </div>

        {validation.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-medium">Validation comparison (model selection)</h3>
            <MetricTable columns={CLS_COLS} highlight={r.selected_model} rows={validation.map(([name, metrics]) => ({ name, metrics }))} />
          </div>
        )}

        {test?.confusion_matrix ? <ConfusionMatrix m={test.confusion_matrix} /> : <p className="text-sm text-muted-foreground">No confusion matrix in the returned report.</p>}

        <Limitations report={r} fallback={[
          "Trained only on NASA JM1 module metrics; inputs from other measurement tools or languages are not comparable.",
          "The score is not a calibrated probability and a prediction is not a verified defect.",
        ]} />
      </CardContent>
    </Card>
  );
}

export function EvaluationPanel({ projectId, active }: { projectId: string; active: boolean }) {
  const [data, setData] = useState<MlMetricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [requested, setRequested] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await mlApi.metrics(projectId));
    } catch (e) {
      setData(null);
      setError(errMessage(e));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (active && !requested) {
      setRequested(true);
      void load();
    }
  }, [active, requested, load]);

  if (loading || (!requested && active)) return <div className="space-y-4"><Skeleton className="h-64 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (error) return <ErrorState title="Could not load evaluation results" message={error} onRetry={() => void load()} />;
  if (!data || (!data.effort && !data.defect)) {
    return <Card><EmptyState icon={FlaskConical} title="No evaluation data" description="The backend returned no evaluation report." action={<Button size="sm" variant="outline" onClick={() => void load()}><RotateCw /> Reload</Button>} /></Card>;
  }
  return (
    <div className="space-y-6">
      <Alert variant="success" title="Retrieved from the ML service">
        Every figure below is read from the evaluation reports served by the backend; nothing is hard-coded in the UI. Project risk assessment is rule-based and has no trained-model evaluation.
      </Alert>
      {data.effort ? <EffortSection r={data.effort} /> : null}
      {data.defect ? <DefectSection r={data.defect} /> : null}
    </div>
  );
}
