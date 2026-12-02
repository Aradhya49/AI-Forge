import json
import joblib
import numpy as np
import pandas as pd

from pathlib import Path
from sklearn.model_selection import GroupShuffleSplit
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.compose import TransformedTargetRegressor
from sklearn.linear_model import Ridge
from sklearn.svm import LinearSVR
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

ROOT = Path(__file__).resolve().parents[1]

print("Loading dataset...")
df = pd.read_csv(ROOT / "data/raw/deep-se.csv")

df = df.drop_duplicates(["project", "issuekey"])
df = df.dropna(subset=["title", "storypoint"])
df = df[df["storypoint"] > 0].copy()

df["description"] = df["description"].fillna("")
df["text"] = (
    df["title"] + " " + df["description"]
).str.slice(0, 3000)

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

models = {
    "Log Ridge": TransformedTargetRegressor(
        regressor=Ridge(alpha=1.0),
        func=np.log1p,
        inverse_func=np.expm1
    ),
    "Log Linear SVR": TransformedTargetRegressor(
        regressor=LinearSVR(
            C=0.5,
            max_iter=10000,
            random_state=42
        ),
        func=np.log1p,
        inverse_func=np.expm1
    ),
    "Linear SVR C=0.1": LinearSVR(
        C=0.1, max_iter=10000, random_state=42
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
        "MAE": round(float(
            mean_absolute_error(y, pred)
        ), 4),
        "RMSE": round(float(np.sqrt(
            mean_squared_error(y, pred)
        )), 4),
        "R2": round(float(r2_score(y, pred)), 4)
    }

baseline = evaluate(
    val["storypoint"],
    np.full(len(val), train["storypoint"].median())
)

print("Validation baseline:", baseline)

results = {}
best_name = None
best_mae = float("inf")

for name, model in models.items():
    print("\nTraining:", name, flush=True)

    pipeline = build_pipeline(model)
    pipeline.fit(train["text"], train["storypoint"])

    metrics = evaluate(
        val["storypoint"],
        pipeline.predict(val["text"])
    )

    results[name] = metrics
    print("Validation:", metrics)

    if metrics["MAE"] < best_mae:
        best_mae = metrics["MAE"]
        best_name = name

best_model = build_pipeline(models[best_name])
best_model.fit(dev["text"], dev["storypoint"])

test_metrics = evaluate(
    test["storypoint"],
    best_model.predict(test["text"])
)

test_baseline = evaluate(
    test["storypoint"],
    np.full(len(test), dev["storypoint"].median())
)

report = {
    "dataset": "Deep-SE",
    "experiment": "v2",
    "records": len(df),
    "split_method": "Project-disjoint holdout",
    "random_state": 42,
    "validation_baseline": baseline,
    "validation_results": results,
    "selected_model": best_name,
    "beats_validation_baseline": best_mae < baseline["MAE"],
    "test_results": test_metrics,
    "test_baseline": test_baseline,
    "beats_test_baseline": (
        test_metrics["MAE"] < test_baseline["MAE"]
    ),
    "test_projects": sorted(
        test["project"].unique().tolist()
    )
}

joblib.dump(
    best_model,
    ROOT / "models/effort_model_v2.joblib",
    compress=3
)

with open(
    ROOT / "reports/effort_experiment_v2.json", "w"
) as f:
    json.dump(report, f, indent=4)

print("\n=== FINAL RESULTS ===")
print(json.dumps(report, indent=4))

print("\nSample predictions:")

samples = [
    "Fix a spelling mistake on the login page.",
    "Implement user registration and JWT authentication.",
    "Build a complete crop disease detection system with image processing and model integration."
]

predictions = best_model.predict(samples)

for text, pred in zip(samples, predictions):
    print(text)
    print("Estimated story points:", round(max(float(pred), 1), 2))

print("\nModel and report saved successfully.")
