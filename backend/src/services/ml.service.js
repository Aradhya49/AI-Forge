const ApiError = require("../utils/ApiError");

const BASE_URL = (
  process.env.ML_SERVICE_URL || "http://127.0.0.1:8001"
).replace(/\/+$/, "");

async function request(path, method = "GET", body) {
  let response;
  let data;

  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
      signal: AbortSignal.timeout(15000),
    });

    data = await response.json();
  } catch {
    throw new ApiError(
      503,
      "ML_SERVICE_UNAVAILABLE",
      "The ML service is unavailable. Make sure it is running on port 8001."
    );
  }

  if (response.status === 422) {
    throw ApiError.validation(
      { ml: data.detail || "Invalid prediction input." },
      "Please check the ML prediction inputs."
    );
  }

  if (!response.ok) {
    throw new ApiError(
      502,
      "ML_SERVICE_ERROR",
      "The ML service could not complete the request."
    );
  }

  return data;
}

module.exports = {
  health: () => request("/health"),
  metrics: () => request("/metrics"),
  defectFeatures: () => request("/features/defect"),
  predictEffort: (body) =>
    request("/predict/effort", "POST", body),
  predictDefect: (body) =>
    request("/predict/defect", "POST", body),
  predictRisk: (body) =>
    request("/predict/risk", "POST", body),
};
