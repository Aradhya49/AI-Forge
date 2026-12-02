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
router.get("/projects/:id/requirements/versions/:version", requireAuth, c.requirementsVersion);
router.post("/projects/:id/requirements/versions/:version/approve", requireAuth, c.approveRequirements);

module.exports = router;
