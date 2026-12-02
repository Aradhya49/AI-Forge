import json
import joblib
import numpy as np
import pandas as pd

from pathlib import Path
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.dummy import DummyClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
    average_precision_score,
    confusion_matrix
)

ROOT = Path(__file__).resolve().parents[1]

print("Loading NASA JM1 dataset...")
df = pd.read_csv(ROOT / "data/raw/jm1.csv")

original_count = len(df)

# Remove identical records.
df = df.drop_duplicates().copy()
duplicates_removed = original_count - len(df)

# Remove identical feature vectors with conflicting labels.
features = [c for c in df.columns if c != "defects"]

conflicts = df.groupby(features)["defects"].transform("nunique")
conflicting_rows = int((conflicts > 1).sum())
df = df[conflicts == 1].copy()

# Remove invalid numerical records.
df = df.replace([np.inf, -np.inf], np.nan)
df = df.dropna()
df = df[(df[features] >= 0).all(axis=1)]

X = df[features]
y = df["defects"].astype(int)

print("Original records:", original_count)
print("Duplicates removed:", duplicates_removed)
print("Conflicting rows removed:", conflicting_rows)
print("Clean records:", len(df))
print("Features:", features)
print("Class distribution:")
print(y.value_counts())

# 60% training, 20% validation, 20% testing.
X_dev, X_test, y_dev, y_test = train_test_split(
    X, y,
    test_size=0.2,
    random_state=42,
    stratify=y
)

X_train, X_val, y_train, y_val = train_test_split(
    X_dev, y_dev,
    test_size=0.25,
    random_state=42,
    stratify=y_dev
)

models = {
    "Majority Baseline": DummyClassifier(
        strategy="most_frequent"
    ),

    "Logistic Regression": Pipeline([
        ("scaler", StandardScaler()),
        ("classifier", LogisticRegression(
            max_iter=2000,
            class_weight="balanced",
            random_state=42
        ))
    ]),

    "Random Forest": RandomForestClassifier(
        n_estimators=100,
        max_depth=12,
        min_samples_leaf=3,
        class_weight="balanced",
        random_state=42,
        n_jobs=1
    ),

    "Gradient Boosting": HistGradientBoostingClassifier(
        max_iter=100,
        max_depth=6,
        class_weight="balanced",
        random_state=42
    )
}

def evaluate(model, X, y):
    pred = model.predict(X)
    scores = model.predict_proba(X)[:, 1]

    return {
        "accuracy": round(float(
            accuracy_score(y, pred)
        ), 4),
        "precision": round(float(
            precision_score(y, pred, zero_division=0)
        ), 4),
        "recall": round(float(
            recall_score(y, pred, zero_division=0)
        ), 4),
        "f1": round(float(
            f1_score(y, pred, zero_division=0)
        ), 4),
        "roc_auc": round(float(
            roc_auc_score(y, scores)
        ), 4),
        "average_precision": round(float(
            average_precision_score(y, scores)
        ), 4),
        "confusion_matrix": confusion_matrix(
            y, pred, labels=[0, 1]
        ).tolist()
    }

results = {}
best_name = None
best_f1 = -1

for name, model in models.items():
    print("\nTraining:", name, flush=True)

    model.fit(X_train, y_train)
    metrics = evaluate(model, X_val, y_val)

    results[name] = metrics
    print("Validation:", metrics)

    if name != "Majority Baseline" and metrics["f1"] > best_f1:
        best_f1 = metrics["f1"]
        best_name = name

print("\nSelected model:", best_name)

best_model = models[best_name]
best_model.fit(X_dev, y_dev)

test_metrics = evaluate(
    best_model, X_test, y_test
)

baseline = DummyClassifier(strategy="most_frequent")
baseline.fit(X_dev, y_dev)

baseline_metrics = evaluate(
    baseline, X_test, y_test
)

report = {
    "dataset": "NASA PROMISE JM1",
    "original_records": original_count,
    "duplicates_removed": duplicates_removed,
    "conflicting_rows_removed": conflicting_rows,
    "clean_records": len(df),
    "training_records": len(X_train),
    "validation_records": len(X_val),
    "test_records": len(X_test),
    "features": features,
    "random_state": 42,
    "selection_metric": "validation F1",
    "validation_results": results,
    "selected_model": best_name,
    "test_results": test_metrics,
    "test_baseline": baseline_metrics
}

joblib.dump(
    best_model,
    ROOT / "models/defect_model.joblib",
    compress=3
)

with open(ROOT / "reports/defect_metrics.json", "w") as f:
    json.dump(report, f, indent=4)

print("\n=== FINAL TEST RESULTS ===")
print(json.dumps(report, indent=4))

print("\nDefect model saved successfully.")
print("Evaluation report saved successfully.")
