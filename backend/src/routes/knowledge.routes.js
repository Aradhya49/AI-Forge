const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const requireAuth = require("../middleware/auth");
const config = require("../config/env");
const rag = require("../config/rag.config");
const ApiError = require("../utils/ApiError");
const { sendFailure } = require("../utils/response");
const c = require("../controllers/knowledge.controller");
require("../services/rag/agent-integration"); // registers the knowledge provider with the agent context builder

const router = express.Router();

// Files are parsed in memory (max RAG_MAX_FILE_MB) and never written to disk.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: rag.maxFileBytes, files: 1, fields: 10, fieldSize: 2000 } });
const uploadOne = (req, res, next) =>
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") return next(new ApiError(413, "PAYLOAD_TOO_LARGE", `The file is larger than the ${rag.maxFileBytes / 1024 / 1024} MB limit.`));
    return next(ApiError.validation({ file: [err.message || "Upload failed."] }));
  });

// Search embeds text and evaluation may call the LLM: keep both bounded per IP. Disabled under NODE_ENV=test.
const limiter = (limit, message) =>
  rateLimit({ windowMs: 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, skip: () => config.isTest, handler: (req, res) => sendFailure(res, 429, "RATE_LIMITED", message) });

const base = "/projects/:id/knowledge";
router.get(`${base}/status`, requireAuth, c.status);
router.get(`${base}/documents`, requireAuth, c.list);
router.post(`${base}/documents`, requireAuth, uploadOne, c.upload);
router.post(`${base}/text`, requireAuth, c.addText);
router.get(`${base}/documents/:docId`, requireAuth, c.get);
router.get(`${base}/documents/:docId/chunks`, requireAuth, c.chunks);
router.post(`${base}/documents/:docId/reprocess`, requireAuth, c.reprocess);
router.delete(`${base}/documents/:docId`, requireAuth, c.remove);
router.post(`${base}/search`, requireAuth, limiter(60, "Too many searches. Wait a minute and try again."), c.search);
router.post(`${base}/evaluations`, requireAuth, limiter(10, "Too many evaluation runs. Wait a minute and try again."), c.evaluate);
router.get(`${base}/evaluations`, requireAuth, c.listEvaluations);
router.get(`${base}/evaluations/:evalId`, requireAuth, c.getEvaluation);

module.exports = router;
