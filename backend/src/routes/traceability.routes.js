const express = require("express");
const requireAuth = require("../middleware/auth");
const c = require("../controllers/traceability.controller");

const router = express.Router();
// Phase 5A: SDLC traceability graph and change-impact analysis (read: any project member; sync: owner/admin)
router.get("/projects/:id/traceability/status", requireAuth, c.status);
router.post("/projects/:id/traceability/sync", requireAuth, c.sync);
router.get("/projects/:id/traceability/graph", requireAuth, c.graph);
router.get("/projects/:id/traceability/node", requireAuth, c.node);
router.get("/projects/:id/traceability/impact", requireAuth, c.impact);
router.get("/projects/:id/traceability/coverage", requireAuth, c.coverage);
module.exports = router;
