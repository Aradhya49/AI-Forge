const express = require("express");
const mongoose = require("mongoose");
const requireAuth = require("../middleware/auth");
const { authLimiter } = require("../middleware/rateLimit");
const authController = require("../controllers/auth.controller");
const projectController = require("../controllers/project.controller");
const dashboardController = require("../controllers/dashboard.controller");
const { sendSuccess } = require("../utils/response");

const router = express.Router();

// Public
router.get("/health", (req, res) => {
  const states = ["disconnected", "connected", "connecting", "disconnecting"];
  sendSuccess(res, {
    status: "ok",
    database: states[mongoose.connection.readyState] || "unknown",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});
router.post("/auth/register", authLimiter, authController.register);
router.post("/auth/login", authLimiter, authController.login);
router.post("/auth/forgot-password", authLimiter, authController.forgotPassword);

// Authenticated
router.get("/auth/me", requireAuth, authController.me);

router.get("/dashboard", requireAuth, dashboardController.get);

router.get("/projects", requireAuth, projectController.list);
router.post("/projects", requireAuth, projectController.create);
router.get("/projects/:id", requireAuth, projectController.get);
router.patch("/projects/:id", requireAuth, projectController.update);
router.delete("/projects/:id", requireAuth, projectController.remove);

const workflow = require('../services/workflow.service');
const asyncHandler = require('../utils/asyncHandler');
router.get('/projects/:id/workflow', requireAuth, asyncHandler(async(req,res)=>sendSuccess(res,await workflow.get(req.user,req.params.id))));
router.post('/projects/:id/workflow', requireAuth, asyncHandler(async(req,res)=>sendSuccess(res,await workflow.mutate(req.user,req.params.id,req.body))));
router.use(require('./agent.routes'));
router.use(require('./knowledge.routes')); // Phase 4: knowledge base / RAG
router.use(require('./traceability.routes')); // Phase 5A: traceability graph / impact analysis
router.use(require("./ml.routes")); // Phase 6B: ML Intelligence
router.use(require("./testing.routes")); // Phase 7A.1: software testing view
router.use(require("./security.routes")); // Phase 7B.1: security analysis view
router.use(require("./research.routes")); // Phase 9A: research evaluation
module.exports = router;
