const config = require("../config/env");
const ApiError = require("../utils/ApiError");
const { LlmError } = require("../services/llm/llm.error");
const { sendFailure } = require("../utils/response");

function notFoundHandler(req, res, next) {
  next(new ApiError(404, "NOT_FOUND", "Route not found."));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof ApiError) {
    return sendFailure(res, err.status, err.code, err.message, err.details);
  }

  // LLM provider problems that surface synchronously (e.g. not configured)
  if (err instanceof LlmError) {
    const status = err.code === "LLM_NOT_CONFIGURED" ? 503 : 502;
    return sendFailure(res, status, err.code, err.message);
  }

  // Body-parser errors
  if (err.type === "entity.parse.failed") {
    return sendFailure(res, 400, "VALIDATION_ERROR", "Request body must be valid JSON.");
  }
  if (err.type === "entity.too.large") {
    return sendFailure(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  }

  // Mongoose schema validation (backstop; request validators normally catch these first)
  if (err.name === "ValidationError" && err.errors) {
    const details = {};
    for (const [path, e] of Object.entries(err.errors)) (details[path] ||= []).push(e.message);
    return sendFailure(res, 422, "VALIDATION_ERROR", "Please check the highlighted fields.", details);
  }
  if (err.name === "CastError") {
    return sendFailure(res, 400, "VALIDATION_ERROR", "A value had the wrong format.");
  }

  // Duplicate key from a unique index
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || "value";
    const message = field === "email" ? "Email is already registered" : `${field} already exists`;
    return sendFailure(res, 409, "CONFLICT", message, { [field]: [message] });
  }

  // Database unreachable
  if (/Mongo(Network|ServerSelection)|MongooseServerSelection/i.test(err.name || "")) {
    console.error(`[db] ${req.method} ${req.path}: ${err.name}`);
    return sendFailure(res, 503, "SERVICE_UNAVAILABLE", "The database is temporarily unavailable. Try again shortly.");
  }

  // Unexpected: log without request bodies, headers or tokens; never leak internals to the client.
  console.error(`[error] ${req.method} ${req.path}:`, config.isProd ? err.message : err.stack || err.message);
  return sendFailure(res, 500, "INTERNAL_ERROR", "Something went wrong on the server.");
}

module.exports = { notFoundHandler, errorHandler };
