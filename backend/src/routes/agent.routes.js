const express = require("express");
const requireAuth = require("../middleware/auth");
const c = require("../controllers/agent.controller");

const router = express.Router();

router.get("/agents", requireAuth, c.listAgents);

router.post("/projects/:id/agent-executions", requireAuth, c.startExecution);
router.get("/projects/:id/agent-executions", requireAuth, c.listExecutions);
router.get("/projects/:id/agent-executions/:executionId", requireAuth, c.getExecution);

router.get("/projects/:id/requirements", requireAuth, c.requirementsOverview);
router.put("/projects/:id/requirements", requireAuth, c.saveRequirements);
router.get("/projects/:id/requirements/compare", requireAuth, c.compareRequirements);
router.get("/projects/:id/requirements/versions/:version", requireAuth, c.requirementsVersion);
router.post("/projects/:id/requirements/versions/:version/approve", requireAuth, c.approveRequirements);

// Phase 3B
router.post("/projects/:id/agent-executions/:executionId/retry", requireAuth, c.retryExecution);

router.get("/projects/:id/artifacts", requireAuth, c.artifactOverview);
router.get("/projects/:id/artifacts/:type", requireAuth, c.artifactGet);
router.put("/projects/:id/artifacts/:type", requireAuth, c.artifactSave);
router.get("/projects/:id/artifacts/:type/versions/:version", requireAuth, c.artifactVersion);
router.post("/projects/:id/artifacts/:type/versions/:version/approve", requireAuth, c.artifactApprove);
router.get("/projects/:id/artifacts/:type/versions/:version/download", requireAuth, c.artifactDownload);

router.get("/projects/:id/orchestrator", requireAuth, c.orchestratorPlan);
router.post("/projects/:id/orchestrations", requireAuth, c.orchestrationStart);
router.get("/projects/:id/orchestrations", requireAuth, c.orchestrationList);
router.get("/projects/:id/orchestrations/:orchestrationId", requireAuth, c.orchestrationGet);
router.post("/projects/:id/orchestrations/:orchestrationId/continue", requireAuth, c.orchestrationContinue);

module.exports = router;
