const Project = require("../models/Project");
const ApiError = require("../utils/ApiError");
const { toProjectDTO } = require("../utils/serializers");
const { parseObjectId } = require("../utils/validators");

const isAdmin = (user) => user.role === "admin";
const isOwner = (project, user) => String(project.ownerId) === String(user._id);
const isMember = (project, user) => (project.memberIds || []).some((id) => String(id) === String(user._id));

/** Loads a project the user may read (owner, member or admin) or throws 404 / 403. */
async function loadReadable(id, user) {
  const project = await Project.findById(parseObjectId(id));
  if (!project) throw ApiError.notFound("Project not found.");
  if (!(isOwner(project, user) || isMember(project, user) || isAdmin(user))) {
    throw ApiError.forbidden("You do not have access to this project.");
  }
  return project;
}

/** Owner or admin only (members are read-only). */
async function loadManageable(id, user) {
  const project = await loadReadable(id, user);
  if (!(isOwner(project, user) || isAdmin(user))) {
    throw ApiError.forbidden("Only the project owner or an admin can do that.");
  }
  return project;
}

function accessFilter(user) {
  return { $or: [{ ownerId: user._id }, { memberIds: user._id }] };
}

async function list(user, { page, pageSize, status }) {
  const filter = accessFilter(user);
  if (status) filter.status = status;
  const [items, total] = await Promise.all([
    Project.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Project.countDocuments(filter),
  ]);
  return { items: items.map(toProjectDTO), page, pageSize, total };
}

async function create(user, { name, description, methodology }) {
  const project = await Project.create({
    name,
    description: description ?? "",
    methodology,
    status: "planning",
    ownerId: user._id,
    memberIds: [],
  });
  return toProjectDTO(project);
}

async function get(user, id) {
  return toProjectDTO(await loadReadable(id, user));
}

async function update(user, id, changes) {
  const project = await loadManageable(id, user);
  if (changes.methodology && changes.methodology !== project.methodology && project.workflow) throw ApiError.conflict("Methodology cannot change after workflow initialization. Create a new project to use another methodology.");
  project.set(changes);
  await project.save();
  return toProjectDTO(project);
}

async function remove(user, id) {
  const project = await loadManageable(id, user);
  await project.deleteOne();
  await require("./traceability/trace.service").purgeProject(project._id).catch(() => {}); // Phase 5A: derived graph only
  return { id: String(project._id) };
}

module.exports = { list, create, get, update, remove, accessFilter, loadReadable, loadManageable };
