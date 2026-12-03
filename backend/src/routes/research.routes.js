const express = require("express");
const requireAuth = require("../middleware/auth");
const c = require("../controllers/research.controller");

const router = express.Router();
// Phase 9A research evaluation. Read: any project member. Define/run experiments (cost LLM tokens): owner/admin.
router.get("/projects/:id/research/ml/results", requireAuth, c.mlResults);
router.get("/projects/:id/research/ml/results/:expId", requireAuth, c.mlResult);
for (const [name, h] of [["rag", c.rag], ["impact", c.impact]]) {
  router.post(`/projects/:id/research/${name}/experiments`, requireAuth, h.define);
  router.get(`/projects/:id/research/${name}/experiments`, requireAuth, h.list);
  router.get(`/projects/:id/research/${name}/experiments/:eid`, requireAuth, h.get);
  router.post(`/projects/:id/research/${name}/experiments/:eid/run`, requireAuth, h.run);
}
router.get("/projects/:id/research/summary", requireAuth, c.summary);
router.get("/projects/:id/research/export", requireAuth, c.export);
module.exports = router;
