const express = require("express");
const requireAuth = require("../middleware/auth");
const c = require("../controllers/ml.controller");

const router = express.Router();

router.get(
  "/projects/:id/ml/health",
  requireAuth,
  c.health
);

router.get(
  "/projects/:id/ml/metrics",
  requireAuth,
  c.metrics
);

router.get(
  "/projects/:id/ml/defect/features",
  requireAuth,
  c.defectFeatures
);

router.post(
  "/projects/:id/ml/effort",
  requireAuth,
  c.effort
);

router.post(
  "/projects/:id/ml/defect",
  requireAuth,
  c.defect
);

router.post(
  "/projects/:id/ml/risk",
  requireAuth,
  c.risk
);

router.get("/projects/:id/ml/tasks", requireAuth, c.tasks);
module.exports = router;
