import json
from urllib.request import Request, urlopen
from urllib.error import HTTPError

BASE = "http://127.0.0.1:8001"

def test(name, path, payload=None, expected=200, check=None):
    data = json.dumps(payload).encode() if payload is not None else None

    req = Request(
        BASE + path,
        data=data,
        headers={"Content-Type": "application/json"}
    )

    try:
        with urlopen(req, timeout=30) as response:
            status = response.status
            body = json.loads(response.read())
    except HTTPError as error:
        status = error.code
        body = json.loads(error.read())

    passed = status == expected

    if passed and check:
        passed = bool(check(body))

    print(f"{'PASS' if passed else 'FAIL'}: {name} ({status})")
    return passed

results = []

results.append(test("Home", "/"))

results.append(test(
    "Service health", "/health",
    check=lambda b: b["status"] == "healthy"
))

results.append(test(
    "Model metrics", "/metrics",
    check=lambda b: "effort" in b and "defect" in b
))

results.append(test(
    "Defect feature schema", "/features/defect",
    check=lambda b: b["count"] == 21
))

results.append(test(
    "Effort prediction", "/predict/effort",
    {
        "title": "Implement JWT authentication",
        "description": "Secure registration and login"
    },
    check=lambda b: b["estimated_story_points"] >= 1
))

results.append(test(
    "Reject empty task title", "/predict/effort",
    {"title": "", "description": ""},
    expected=422
))

results.append(test(
    "Defect prediction", "/predict/defect",
    {
        "metrics": {
            "loc": 1.1,
            "v(g)": 1.4,
            "ev(g)": 1.4,
            "iv(g)": 1.4,
            "n": 1.3,
            "v": 1.3,
            "l": 1.3,
            "d": 1.3,
            "i": 1.3,
            "e": 1.3,
            "b": 1.3,
            "t": 1.3,
            "lOCode": 2,
            "lOComment": 2,
            "lOBlank": 2,
            "locCodeAndComment": 2,
            "uniq_Op": 1.2,
            "uniq_Opnd": 1.2,
            "total_Op": 1.2,
            "total_Opnd": 1.2,
            "branchCount": 1.4
        }
    },
    check=lambda b: 0 <= b["defect_risk_score"] <= 100
))

results.append(test(
    "Reject incomplete defect metrics",
    "/predict/defect",
    {"metrics": {"loc": 100}},
    expected=422
))

results.append(test(
    "Project risk calculation", "/predict/risk",
    {
        "total_tasks": 15,
        "overdue_tasks": 4,
        "blocked_tasks": 3,
        "critical_security_findings": 2,
        "requirement_changes": 3,
        "test_coverage": 45
    },
    check=lambda b: (
        b["risk_score"] == 47.67
        and b["risk_level"] == "medium"
    )
))

results.append(test(
    "Reject invalid task counts", "/predict/risk",
    {
        "total_tasks": 5,
        "overdue_tasks": 10,
        "test_coverage": 80
    },
    expected=422
))

results.append(test(
    "Reject invalid coverage", "/predict/risk",
    {
        "total_tasks": 10,
        "test_coverage": 150
    },
    expected=422
))

print("\n==============================")
print(f"Passed: {sum(results)}/{len(results)}")
print(f"Failed: {len(results) - sum(results)}")
print("==============================")

raise SystemExit(0 if all(results) else 1)
