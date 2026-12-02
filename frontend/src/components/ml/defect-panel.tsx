"use client";

import { useCallback, useEffect, useState } from "react";
import { Bug, Loader2 } from "lucide-react";
import { mlApi } from "@/lib/ml-api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import type { DefectPrediction } from "@/types/ml";
import { Stat, errMessage, fmt, isUnavailable, parseNumber } from "./ml-ui";

export function DefectPanel({ projectId }: { projectId: string }) {
  const [features, setFeatures] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [predicting, setPredicting] = useState(false);
  const [apiError, setApiError] = useState("");
  const [result, setResult] = useState<DefectPrediction | null>(null);

  const loadFeatures = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await mlApi.defectFeatures(projectId);
      const names = data.required_features ?? [];
      if (names.length === 0) throw new Error("The backend returned no required defect-model features.");
      setFeatures(names);
    } catch (e) {
      setFeatures([]);
      setLoadError(errMessage(e));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadFeatures();
  }, [loadFeatures]);

  async function predict() {
    setApiError("");
    const next: Record<string, string> = {};
    const metrics: Record<string, number> = {};
    for (const name of features) {
      const raw = values[name] ?? "";
      const n = parseNumber(raw);
      if (raw.trim() === "") next[name] = "Required";
      else if (n === null) next[name] = "Enter a valid number";
      else if (n < 0) next[name] = "Must be ≥ 0";
      else metrics[name] = n;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setPredicting(true);
    try {
      setResult(await mlApi.defect(projectId, metrics));
    } catch (e) {
      setResult(null);
      setApiError(isUnavailable(e) ? `The ML service is unavailable right now. ${errMessage(e)}` : errMessage(e));
    } finally {
      setPredicting(false);
    }
  }

  function clearAll() {
    setValues({});
    setErrors({});
    setResult(null);
    setApiError("");
  }

  const filled = features.filter((f) => (values[f] ?? "").trim() !== "").length;

  return (
    <div className="space-y-6">
      <Alert variant="error" title="Manual metric entry">
        AI-Forge does not extract metrics from source code. Enter the {features.length || "required"} McCabe/Halstead-style module metrics yourself (the model was trained on the NASA JM1 dataset, so values must be measured the same way). Nothing is pre-filled or estimated.
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Software metrics</CardTitle>
          <CardDescription>Field names are loaded from the model&apos;s required feature list. All fields are required and must be non-negative numbers.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : loadError ? (
            <ErrorState title="Could not load the required metrics" message={loadError} onRetry={() => void loadFeatures()} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {features.map((name) => (
                  <label key={name} className="block space-y-1 text-sm">
                    <span className="font-mono text-xs">{name}</span>
                    <Input
                      inputMode="decimal"
                      autoComplete="off"
                      value={values[name] ?? ""}
                      aria-invalid={!!errors[name]}
                      onChange={(e) => {
                        setValues((v) => ({ ...v, [name]: e.target.value }));
                        if (errors[name]) setErrors((er) => { const { [name]: _drop, ...rest } = er; return rest; });
                      }}
                    />
                    {errors[name] && <span className="text-xs text-destructive">{errors[name]}</span>}
                  </label>
                ))}
              </div>
              {Object.keys(errors).length > 0 && <Alert title="Fix the highlighted fields">{Object.keys(errors).length} field(s) are missing or invalid.</Alert>}
              {apiError && <Alert title="Prediction failed">{apiError}</Alert>}
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => void predict()} disabled={predicting}>
                  {predicting ? <Loader2 className="animate-spin" /> : <Bug />} {predicting ? "Predicting…" : "Predict defect risk"}
                </Button>
                <Button variant="outline" onClick={clearAll} disabled={predicting}>Clear</Button>
                <span className="text-xs text-muted-foreground">{filled} / {features.length} fields filled</span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {result && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Defect prediction</CardTitle>
            <CardDescription>Trained classifier output for the metrics you entered.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Trained ML model</Badge>
              {result.advisory_only && <Badge variant="warning">Advisory only</Badge>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Defect risk score" value={`${fmt(result.defect_risk_score, 2)} / 100`} hint="Not a calibrated probability" />
              <Stat label="Predicted class" value={<Badge variant={result.predicted_defective ? "destructive" : "success"} className="text-sm">{result.predicted_defective ? "Defect-prone" : "Not defect-prone"}</Badge>} />
              <Stat label="Model" value={<span className="text-base">{result.model}</span>} />
              <Stat label="Test F1" value={fmt(result.test_f1, 4)} hint="Held-out JM1 test split" />
            </div>
            <Alert variant="error" title="How to read this">
              The score is a model output, not a calibrated probability, and the classification is not a verified software defect. {result.limitation}
            </Alert>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
