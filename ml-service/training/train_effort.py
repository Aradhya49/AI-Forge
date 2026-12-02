import json
import joblib
import numpy as np
import pandas as pd

from pathlib import Path
from sklearn.model_selection import GroupShuffleSplit
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import Ridge, SGDRegressor
from sklearn.svm import LinearSVR
from sklearn.dummy import DummyRegressor
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

ROOT = Path(__file__).resolve().parents[1]

print("Loading Deep-SE dataset...")
df = pd.read_csv(ROOT / "data/raw/deep-se.csv")

df = df.drop_duplicates(["project", "issuekey"])
df = df.dropna(subset=["title", "storypoint"])
df = df[df["storypoint"] > 0].copy()

df["description"] = df["description"].fillna("")
df["text"] = (df["title"] + " " + df["description"]).str.slice(0, 3000)

# Keep projects separate to evaluate unseen projects.
split = GroupShuffleSplit(
    n_splits=1, test_size=0.2, random_state=42
)

dev_idx, test_idx = next(
    split.split(df, groups=df["project"])
)

dev = df.iloc[dev_idx]
test = df.iloc[test_idx]

split2 = GroupShuffleSplit(
    n_splits=1, test_size=0.25, random_state=42
)

train_idx, val_idx = next(
    split2.split(dev, groups=dev["project"])
)

train = dev.iloc[train_idx]
val = dev.iloc[val_idx]

print("Training records:", len(train))
print("Validation records:", len(val))
print("Testing records:", len(test))

models = {
    "Median Baseline": DummyRegressor(strategy="median"),
    "Ridge Regression": Ridge(alpha=10.0),
    "Linear SVR": LinearSVR(
        C=1.0, max_iter=10000, random_state=42
    ),
    "SGD Regressor": SGDRegressor(
        loss="huber", max_iter=2000, random_state=42
    )
}

def build_pipeline(model):
    return Pipeline([
        ("tfidf", TfidfVectorizer(
            max_features=8000,
            dtype=np.float32,
            ngram_range=(1, 1),
            min_df=3,
            sublinear_tf=True
        )),
        ("model", model)
    ])

def evaluate(y, pred):
    pred = np.maximum(pred, 1)

    return {
        "MAE": round(float(mean_absolute_error(y, pred)), 4),
        "RMSE": round(float(np.sqrt(
            mean_squared_error(y, pred)
        )), 4),
        "R2": round(float(r2_score(y, pred)), 4)
    }

results = {}
best_name = None
best_mae = float("inf")

for name, model in models.items():
    print("\nTraining:", name, flush=True)

    pipeline = build_pipeline(model)

    pipeline.fit(train["text"], train["storypoint"])

    pred = pipeline.predict(val["text"])
    metrics = evaluate(val["storypoint"], pred)

    results[name] = metrics
    print("Validation:", metrics)

    if metrics["MAE"] < best_mae:
        best_mae = metrics["MAE"]
        best_name = name

print("\nSelected model:", best_name)

best_model = build_pipeline(models[best_name])
best_model.fit(dev["text"], dev["storypoint"])

test_predictions = best_model.predict(test["text"])
test_metrics = evaluate(
    test["storypoint"], test_predictions
)

baseline_predictions = np.full(
    len(test), dev["storypoint"].median()
)

baseline_metrics = evaluate(
    test["storypoint"], baseline_predictions
)

report = {
    "dataset": "Deep-SE",
    "records": len(df),
    "split_method": "Project-disjoint holdout",
    "random_state": 42,
    "training_records": len(train),
    "validation_records": len(val),
    "test_records": len(test),
    "training_projects": sorted(train["project"].unique().tolist()),
    "validation_projects": sorted(val["project"].unique().tolist()),
    "test_projects": sorted(test["project"].unique().tolist()),
    "validation_results": results,
    "selected_model": best_name,
    "test_results": test_metrics,
    "test_median_baseline": baseline_metrics
}

(ROOT / "models").mkdir(exist_ok=True)
(ROOT / "reports").mkdir(exist_ok=True)

joblib.dump(
    best_model,
    ROOT / "models/effort_model.joblib",
    compress=3
)

with open(ROOT / "reports/effort_metrics.json", "w") as f:
    json.dump(report, f, indent=4)

print("\n=== FINAL TEST RESULTS ===")
print(json.dumps(report, indent=4))

print("\nModel saved successfully.")
print("Evaluation report saved successfully.")
