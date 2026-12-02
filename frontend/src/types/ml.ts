/**
 * Types for the ML Intelligence module. They mirror the FastAPI schemas in ml-service/main.py
 * (snake_case is preserved because the Express backend passes the service payloads through) and the
 * JSON reports in ml-service/reports/. Fields that differ between report versions are optional.
 */

export interface MlHealth {
  status?: string;
  effort_model?: string;
  defect_model?: string;
  risk_engine?: string;
  [key: string]: unknown;
}

export interface MlTask {
  id: string;
  title: string;
  description: string;
}

export interface MlTasksResponse {
  tasks: MlTask[];
  planningVersion: number | null;
}

export interface DefectFeaturesResponse {
  required_features: string[];
  count?: number;
}

export interface EffortPrediction {
  estimated_story_points: number;
  model: string;
  method: string;
  test_mae: number;
  advisory_only: boolean;
  limitation: string;
}

export interface DefectPrediction {
  defect_risk_score: number;
  predicted_defective: boolean;
  model: string;
  method: string;
  test_f1: number;
  advisory_only: boolean;
  limitation: string;
}

export interface RiskInput {
  total_tasks: number;
  overdue_tasks: number;
  blocked_tasks: number;
  critical_security_findings: number;
  requirement_changes: number;
  test_coverage: number;
}

export interface RiskAssessment {
  risk_score: number;
  risk_level: "low" | "medium" | "high" | string;
  factors: Record<string, number>;
  recommendations: string[];
  method: string;
  advisory_only: boolean;
}

export type RegressionMetrics = { MAE?: number; RMSE?: number; R2?: number };
export type ClassificationMetrics = {
  accuracy?: number;
  precision?: number;
  recall?: number;
  f1?: number;
  roc_auc?: number;
  average_precision?: number;
  /** sklearn layout: [[TN, FP], [FN, TP]] */
  confusion_matrix?: number[][];
};

export interface EffortReport {
  dataset?: string;
  experiment?: string;
  records?: number;
  split_method?: string;
  training_records?: number;
  validation_records?: number;
  test_records?: number;
  training_projects?: string[];
  validation_projects?: string[];
  test_projects?: string[];
  selected_model?: string;
  validation_baseline?: RegressionMetrics;
  validation_results?: Record<string, RegressionMetrics>;
  test_results?: RegressionMetrics;
  test_baseline?: RegressionMetrics;
  test_median_baseline?: RegressionMetrics;
  beats_validation_baseline?: boolean;
  beats_test_baseline?: boolean;
  limitations?: string[] | string;
}

export interface DefectReport {
  dataset?: string;
  original_records?: number;
  duplicates_removed?: number;
  conflicting_rows_removed?: number;
  clean_records?: number;
  training_records?: number;
  validation_records?: number;
  test_records?: number;
  features?: string[];
  selection_metric?: string;
  selected_model?: string;
  validation_results?: Record<string, ClassificationMetrics>;
  test_results?: ClassificationMetrics;
  test_baseline?: ClassificationMetrics;
  limitations?: string[] | string;
}

export interface MlMetricsResponse {
  effort?: EffortReport;
  defect?: DefectReport;
}
