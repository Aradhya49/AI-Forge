import json
import math
import joblib
import pandas as pd

from pathlib import Path
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent

app = FastAPI(
    title="AI-Forge ML Intelligence Service",
    version="1.0.0"
)

effort_model = joblib.load(
    ROOT / "models/effort_model_v2.joblib"
)

defect_model = joblib.load(
    ROOT / "models/defect_model.joblib"
)

with open(ROOT / "reports/effort_experiment_v2.json") as f:
    effort_report = json.load(f)

with open(ROOT / "reports/defect_metrics.json") as f:
    defect_report = json.load(f)

DEFECT_FEATURES = defect_report["features"]


class EffortRequest(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    description: str = Field(default="", max_length=20000)


class DefectRequest(BaseModel):
    metrics: dict[str, float]


class RiskRequest(BaseModel):
    total_tasks: int = Field(gt=0)
    overdue_tasks: int = Field(default=0, ge=0)
    blocked_tasks: int = Field(default=0, ge=0)
    critical_security_findings: int = Field(default=0, ge=0)
    requirement_changes: int = Field(default=0, ge=0)
    test_coverage: float = Field(ge=0, le=100)


@app.get("/")
def home():
    return {
        "service": "AI-Forge ML Intelligence",
        "status": "running",
        "documentation": "/docs"
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "effort_model": "loaded",
        "defect_model": "loaded",
        "risk_engine": "rule-based"
    }


@app.get("/metrics")
def metrics():
    return {
        "effort": effort_report,
        "defect": defect_report
    }


@app.get("/features/defect")
def defect_features():
    return {
        "required_features": DEFECT_FEATURES,
        "count": len(DEFECT_FEATURES)
    }


@app.post("/predict/effort")
def predict_effort(request: EffortRequest):
    text = (
        request.title + " " + request.description
    )[:3000]

    prediction = max(
        float(effort_model.predict([text])[0]), 1.0
    )

    return {
        "estimated_story_points": round(prediction, 2),
        "model": effort_report["selected_model"],
        "method": "trained_ml",
        "test_mae": effort_report["test_results"]["MAE"],
        "advisory_only": True,
        "limitation": (
            "Historical story-point estimates vary "
            "across projects and teams."
        )
    }


@app.post("/predict/defect")
def predict_defect(request: DefectRequest):
    missing = [
        feature for feature in DEFECT_FEATURES
        if feature not in request.metrics
    ]

    extra = [
        feature for feature in request.metrics
        if feature not in DEFECT_FEATURES
    ]

    if missing or extra:
        raise HTTPException(
            status_code=422,
            detail={
                "missing_features": missing,
                "unexpected_features": extra
            }
        )

    for value in request.metrics.values():
        if not math.isfinite(value) or value < 0:
            raise HTTPException(
                status_code=422,
                detail="Metrics must be finite and non-negative."
            )

    data = pd.DataFrame(
        [request.metrics],
        columns=DEFECT_FEATURES
    )

    score = float(
        defect_model.predict_proba(data)[0][1]
    )

    predicted_class = int(
        defect_model.predict(data)[0]
    )

    return {
        "defect_risk_score": round(score * 100, 2),
        "predicted_defective": bool(predicted_class),
        "model": defect_report["selected_model"],
        "method": "trained_ml",
        "test_f1": defect_report["test_results"]["f1"],
        "advisory_only": True,
        "limitation": (
            "Requires compatible JM1 software metrics. "
            "Score is not a calibrated probability "
            "or a verified defect."
        )
    }


@app.post("/predict/risk")
def predict_risk(request: RiskRequest):
    if (
        request.overdue_tasks > request.total_tasks
        or request.blocked_tasks > request.total_tasks
    ):
        raise HTTPException(
            status_code=422,
            detail="Task counts cannot exceed total tasks."
        )

    factors = {
        "overdue_tasks": round(
            25 * request.overdue_tasks / request.total_tasks, 2
        ),
        "blocked_tasks": round(
            20 * request.blocked_tasks / request.total_tasks, 2
        ),
        "security_findings": min(
            request.critical_security_findings * 10, 25
        ),
        "requirement_changes": min(
            request.requirement_changes * 2, 10
        ),
        "missing_test_coverage": round(
            20 * (1 - request.test_coverage / 100), 2
        )
    }

    score = round(min(sum(factors.values()), 100), 2)

    if score >= 60:
        level = "high"
    elif score >= 30:
        level = "medium"
    else:
        level = "low"

    recommendations = []

    if request.overdue_tasks:
        recommendations.append("Review overdue tasks.")

    if request.blocked_tasks:
        recommendations.append("Resolve blocked dependencies.")

    if request.critical_security_findings:
        recommendations.append("Prioritize critical security findings.")

    if request.requirement_changes:
        recommendations.append("Perform change impact analysis.")

    if request.test_coverage < 80:
        recommendations.append("Improve test coverage.")

    return {
        "risk_score": score,
        "risk_level": level,
        "factors": factors,
        "recommendations": recommendations,
        "method": "rule_based",
        "advisory_only": True
    }
