"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Calculator, Loader2 } from "lucide-react";
import { mlApi } from "@/lib/ml-api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import type { EffortPrediction, MlTask, MlTasksResponse } from "@/types/ml";
import { Stat, areaClass, errMessage, fmt, isUnavailable, selectClass } from "./ml-ui";

const TITLE_MAX = 500;
const DESC_MAX = 20000;

export function EffortPanel({ projectId }: { projectId: string }) {
  const [tasksData, setTasksData] = useState<MlTasksResponse | null>(null);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState("");

  const [mode, setMode] = useState<"plan" | "manual">("plan");
  const [taskId, setTaskId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const [predicting, setPredicting] = useState(false);
  const [formError, setFormError] = useState("");
  const [apiError, setApiError] = useState("");
  const [result, setResult] = useState<{ prediction: EffortPrediction; label: string } | null>(null);

  const loadTasks = useCallback(async () => {
    setTasksLoading(true);
    setTasksError("");
    try {
      const data = await mlApi.tasks(projectId);
      setTasksData({ tasks: data.tasks ?? [], planningVersion: data.planningVersion ?? null });
    } catch (e) {
      setTasksData(null);
      setTasksError(errMessage(e));
    } finally {
      setTasksLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const tasks: MlTask[] = tasksData?.tasks ?? [];
  const selectedTask = tasks.find((t) => t.id === taskId);

  async function predict() {
    setFormError("");
    setApiError("");
    const t = mode === "plan" ? selectedTask?.title ?? "" : title;
    const d = mode === "plan" ? selectedTask?.description ?? "" : description;
    if (mode === "plan" && !selectedTask) return setFormError("Select a task from the approved plan first.");
    if (!t.trim()) return setFormError("A task title is required.");
    if (t.length > TITLE_MAX) return setFormError(`The title must be at most ${TITLE_MAX} characters.`);
    if (d.length > DESC_MAX) return setFormError(`The description must be at most ${DESC_MAX.toLocaleString()} characters.`);
    setPredicting(true);
    try {
      const prediction = await mlApi.effort(projectId, { title: t.trim(), description: d });
      setResult({ prediction, label: mode === "plan" && selectedTask ? `${selectedTask.id} — ${selectedTask.title}` : t.trim() });
    } catch (e) {
      setResult(null);
      setApiError(isUnavailable(e) ? `The ML service is unavailable right now. ${errMessage(e)}` : errMessage(e));
    } finally {
      setPredicting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Task input</CardTitle>
          <CardDescription>Pick a task from the approved project plan, or type a title and description yourself. Nothing is saved or written back to the plan.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="Task source">
            {(["plan", "manual"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} type="button" onClick={() => { setMode(m); setFormError(""); }}
                className={`rounded px-3 py-1.5 text-sm ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}>
                {m === "plan" ? "From approved plan" : "Manual input"}
              </button>
            ))}
          </div>

          {mode === "plan" ? (
            tasksLoading ? (
              <Skeleton className="h-10 w-full" />
            ) : tasksError ? (
              <ErrorState title="Could not load plan tasks" message={tasksError} onRetry={() => void loadTasks()} />
            ) : tasks.length === 0 ? (
              <Alert variant="error" title="No approved planning artifact">
                This project has no approved plan with tasks yet. Approve a planning artifact in{" "}
                <Link href={`/agent-studio?project=${encodeURIComponent(projectId)}`} className="text-primary underline-offset-4 hover:underline">AI Agent Studio</Link>, or switch to manual input.
              </Alert>
            ) : (
              <div className="space-y-3">
                <label className="block space-y-1 text-sm"><span>Task <span className="text-muted-foreground">(planning v{tasksData?.planningVersion ?? "?"}, {tasks.length} tasks)</span></span>
                  <select aria-label="Task" className={selectClass} value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                    <option value="">Select a task…</option>
                    {tasks.map((t) => <option key={t.id} value={t.id}>{t.id} — {t.title}</option>)}
                  </select>
                </label>
                {selectedTask && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm">
                    <p className="font-medium">{selectedTask.title}</p>
                    <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{selectedTask.description || "No description in the plan."}</p>
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1 text-sm"><span>Task title</span>
                <Input value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Implement user authentication" />
              </label>
              <label className="block space-y-1 text-sm"><span>Description (optional)</span>
                <textarea className={areaClass} value={description} maxLength={DESC_MAX} onChange={(e) => setDescription(e.target.value)} placeholder="What needs to be built or changed…" />
                <span className="text-xs text-muted-foreground">{description.length.toLocaleString()} / {DESC_MAX.toLocaleString()} characters</span>
              </label>
            </div>
          )}

          {formError && <Alert title="Check the input">{formError}</Alert>}
          {apiError && <Alert title="Prediction failed">{apiError}</Alert>}
          <Button onClick={() => void predict()} disabled={predicting || (mode === "plan" && tasks.length === 0)}>
            {predicting ? <Loader2 className="animate-spin" /> : <Calculator />} {predicting ? "Estimating…" : "Estimate with ML model"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">ML estimate</CardTitle>
          <CardDescription>Produced by a trained text-regression model. This is separate from any LLM-generated estimate in the planning artifact and never replaces it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!result ? (
            <p className="text-sm text-muted-foreground">Run an estimate to see the result here.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">Trained ML model</Badge>
                {result.prediction.advisory_only && <Badge variant="warning">Advisory only</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">For: {result.label}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Estimated story points" value={fmt(result.prediction.estimated_story_points, 2)} />
                <Stat label="Model" value={<span className="text-base">{result.prediction.model}</span>} />
                <Stat label="Test MAE" value={fmt(result.prediction.test_mae, 2)} hint="Mean absolute error in story points on held-out projects" />
              </div>
              <Alert variant="error" title="Limitations">
                {result.prediction.limitation} Treat this as a rough reference next to your team&apos;s own and the LLM&apos;s estimates. See the Research evaluation tab for how this model compares with a naive baseline.
              </Alert>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
