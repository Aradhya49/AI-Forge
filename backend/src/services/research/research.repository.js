const Model = require("../../models/ResearchExperiment");

const mongoRepo = {
  insert: (doc) => Model.create(doc).then((d) => d.toObject()),
  update: (id, patch) => Model.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean(),
  findById: (id) => Model.findById(id).lean(),
  listByProject: (projectId, limit = 100) => Model.find({ projectId }).sort({ createdAt: -1 }).limit(limit).lean(),
};
let current = mongoRepo;

module.exports = {
  insert: (d) => current.insert(d),
  update: (i, p) => current.update(i, p),
  findById: (i) => current.findById(i),
  listByProject: (p, l) => current.listByProject(p, l),
  /** TEST ONLY */
  __use(repo) {
    if (process.env.NODE_ENV !== "test") throw new Error("research.repository.__use is only available when NODE_ENV=test.");
    current = repo || mongoRepo;
  },
};
