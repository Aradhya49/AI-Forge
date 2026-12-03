const express = require("express");
const requireAuth = require("../middleware/auth");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const svc = require("../services/testing/testing.service");

const router = express.Router();
// Phase 7A.1: read-only software testing view (any project member). Nothing is executed.
router.get("/projects/:id/testing", requireAuth, asyncHandler(async (req, res) => sendSuccess(res, await svc.overview(req.user, req.params.id))));
router.get("/projects/:id/testing/cases", requireAuth, asyncHandler(async (req, res) => sendSuccess(res, await svc.listCases(req.user, req.params.id, req.query))));
router.get("/projects/:id/testing/traceability", requireAuth, asyncHandler(async (req, res) => sendSuccess(res, await svc.traceability(req.user, req.params.id))));
module.exports = router;
