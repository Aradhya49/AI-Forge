const express = require("express");
const requireAuth = require("../middleware/auth");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const svc = require("../services/security/security.service");

const router = express.Router();
// Phase 7B.1: read-only security analysis view (any project member). Nothing is executed or scanned externally.
router.get("/projects/:id/security", requireAuth, asyncHandler(async (req, res) => sendSuccess(res, await svc.analyze(req.user, req.params.id))));
module.exports = router;
