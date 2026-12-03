/**
 * Phase 9A: reads the REAL experiment reports written by ml-service/training/*.py. Nothing is recomputed or invented:
 * every number comes from a JSON report on disk. A missing report is reported as "missing", never filled in.
 */
const fs = require("fs");
const path = require("path");
const ApiError = require("../../utils/ApiError");
const { loadReadable } = require("../project.service");

const reportsDir = () => process.env.ML_REPORTS_DIR || path.resolve(__dirname, "../../../../ml-service/reports");

// Facts below are taken from ml-service/training/*.py and ml-service/main.py (the code that produced the reports).
const EXPERIMENTS = [
  {
    id: "effort_v1", task: "effort_estimation", file: "effort_experiment_v1.json", alsoSeen: "effort_metrics.json",
    preprocessing: ["Dropped duplicate (project, issuekey) rows", "Dropped rows without title or story points; kept story points > 0", "Text = title + description, truncated to 3000 characters", "TF-IDF (max 8000 features, unigrams, min_df=3, sublinear tf)", "Project-disjoint split (GroupShuffleSplit, random_state=42)"],
    trainedModels: ["Ridge Regression", "Linear SVR", "SGD Regressor"], baselineModel: "Median Baseline", primaryMetric: "MAE", lowerIsBetter: true,
  },
  {
    id: "effort_v2", task: "effort_estimation", file: "effort_experiment_v2.json",
    preprocessing: ["Same cleaning, text construction and TF-IDF as v1", "Log-transformed target (log1p) for the Log Ridge / Log Linear SVR variants", "Project-disjoint split (random_state=42)"],
    trainedModels: ["Log Ridge", "Log Linear SVR", "Linear SVR C=0.1"], baselineModel: "Median baseline (validation_baseline / test_baseline)", primaryMetric: "MAE", lowerIsBetter: true,
  },
  {
    id: "defect_v1", task: "defect_prediction", file: "defect_metrics.json",
    preprocessing: ["Removed identical records and feature vectors with conflicting labels", "Removed rows with inf / NaN / negative metrics", "Stratified 60/20/20 train/validation/test split (random_state=42)", "StandardScaler in the Logistic Regression pipeline; class_weight=balanced"],
    trainedModels: ["Logistic Regression", "Random Forest", "Gradient Boosting"], baselineModel: "Majority Baseline", primaryMetric: "f1", lowerIsBetter: false,
  },
];

const LIMITATIONS = {
  effort_estimation: ["Story-point estimates vary across projects and teams (ml-service limitation text).", "Evaluated on held-out PROJECTS; small gains over the median baseline are not guaranteed on other projects.", "Predictions are advisory only."],
  defect_prediction: ["Requires JM1-compatible software metrics.", "Score is not a calibrated probability or a verified defect.", "Single dataset (NASA PROMISE JM1); results may not transfer to other codebases."],
};

function readReport(file) {
  const p = path.join(reportsDir(), file);
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

const num = (v) => (typeof v === "number" ? v : null);
const round = (v) => Math.round(v * 10000) / 10000;

/** baseline vs trained comparison computed ONLY from numbers present in the report. */
function compare(exp, r) {
  const m = exp.primaryMetric;
  const base = r.test_baseline || r.test_median_baseline || r.test_results_baseline;
  const selected = r.selected_model;
  const trainedIsBaseline = /baseline/i.test(selected || "");
  const rows = [];
  const val = r.validation_results || {};
  const valBase = r.validation_baseline || val[exp.baselineModel] || Object.entries(val).find(([k]) => /baseline/i.test(k))?.[1];
  if (valBase) rows.push({ split: "validation", model: exp.baselineModel, role: "baseline", metrics: valBase });
  for (const [name, metrics] of Object.entries(val)) if (!/baseline/i.test(name)) rows.push({ split: "validation", model: name, role: "trained", metrics });
  if (base) rows.push({ split: "test", model: exp.baselineModel, role: "baseline", metrics: base });
  if (r.test_results) rows.push({ split: "test", model: selected, role: trainedIsBaseline ? "baseline (selected)" : "trained (selected)", metrics: r.test_results });
  let testDelta = null;
  if (base && r.test_results && num(base[m]) !== null && num(r.test_results[m]) !== null) {
    const d = r.test_results[m] - base[m];
    const better = exp.lowerIsBetter ? d < 0 : d > 0;
    testDelta = { metric: m, baseline: base[m], selected: r.test_results[m], difference: round(d), selectedBeatsBaseline: trainedIsBaseline ? null : better, note: trainedIsBaseline ? "The selected model IS the baseline; no trained model won on validation." : undefined };
  }
  return { rows, testDelta };
}

function describe(exp) {
  const r = readReport(exp.file);
  if (!r) return { id: exp.id, task: exp.task, status: "missing", reportFile: exp.file, note: "Report file not found; nothing is shown instead of invented values." };
  const { rows, testDelta } = compare(exp, r);
  const out = {
    id: exp.id, task: exp.task, status: "completed", reportFile: exp.file, source: "ml-service/reports (written by the training script)",
    dataset: { name: r.dataset, originalRecords: r.original_records ?? null, cleanRecords: r.clean_records ?? r.records ?? null, duplicatesRemoved: r.duplicates_removed ?? null, conflictingRowsRemoved: r.conflicting_rows_removed ?? null, trainingRecords: r.training_records ?? null, validationRecords: r.validation_records ?? null, testRecords: r.test_records ?? null, splitMethod: r.split_method || (r.selection_metric ? "Stratified random split" : null), randomState: r.random_state ?? null, trainingProjects: r.training_projects, validationProjects: r.validation_projects, testProjects: r.test_projects, features: r.features },
    preprocessing: exp.preprocessing,
    baselineModel: exp.baselineModel, trainedModels: exp.trainedModels, selectedModel: r.selected_model ?? null, selectionMetric: r.selection_metric || "validation " + exp.primaryMetric,
    metrics: { validation: r.validation_results || null, validationBaseline: r.validation_baseline || null, test: r.test_results || null, testBaseline: r.test_baseline || r.test_median_baseline || null },
    comparison: { rows, testDelta, reportFlags: { beatsValidationBaseline: r.beats_validation_baseline ?? null, beatsTestBaseline: r.beats_test_baseline ?? null } },
    limitations: LIMITATIONS[exp.task],
  };
  return out;
}

/** Overview of the real reports. Read-only, any project member. */
async function results(user, projectId) {
  await loadReadable(projectId, user);
  const items = EXPERIMENTS.map(describe);
  return { items, effortEstimation: items.filter((i) => i.task === "effort_estimation"), defectPrediction: items.filter((i) => i.task === "defect_prediction"), reportsDirectory: "ml-service/reports", retrained: false };
}

async function resultById(user, projectId, id) {
  await loadReadable(projectId, user);
  const exp = EXPERIMENTS.find((e) => e.id === id);
  if (!exp) throw ApiError.notFound("ML experiment report not found.");
  return describe(exp);
}

module.exports = { results, resultById, describe, EXPERIMENTS };
