// Explicit allow-list serializers. Only these fields ever leave the API, so secrets cannot leak by accident.
const iso = (d) => (d instanceof Date ? d.toISOString() : d ? new Date(d).toISOString() : undefined);

function toUserDTO(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
  };
}

function toProjectDTO(project) {
  const dto = {
    id: String(project._id),
    name: project.name,
    description: project.description ?? "",
    methodology: project.methodology,
    status: project.status,
    ownerId: String(project.ownerId),
    memberIds: (project.memberIds ?? []).map(String),
  };
  if (project.currentPhase) dto.currentPhase = project.currentPhase;
  dto.createdAt = iso(project.createdAt);
  dto.updatedAt = iso(project.updatedAt);
  return dto;
}

module.exports = { toUserDTO, toProjectDTO };
