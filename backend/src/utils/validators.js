const mongoose = require("mongoose");
const ApiError = require("./ApiError");
const { METHODOLOGIES, PROJECT_STATUSES } = require("../config/constants");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const add = (errors, field, message) => {
  (errors[field] ||= []).push(message);
};
const finish = (errors) => {
  if (Object.keys(errors).length > 0) throw ApiError.validation(errors);
};

function checkEmail(raw, errors) {
  if (typeof raw !== "string" || raw.trim() === "") {
    add(errors, "email", "Email is required");
    return undefined;
  }
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    add(errors, "email", "Enter a valid email address");
    return undefined;
  }
  return email;
}

function validateRegister(body) {
  const errors = {};
  const input = isObject(body) ? body : {};

  let name;
  if (typeof input.name !== "string" || input.name.trim().length < 2) {
    add(errors, "name", "Name must be at least 2 characters");
  } else if (input.name.trim().length > 100) {
    add(errors, "name", "Name must be at most 100 characters");
  } else {
    name = input.name.trim();
  }

  const email = checkEmail(input.email, errors);

  const password = input.password;
  if (typeof password !== "string" || password.length === 0) {
    add(errors, "password", "Password is required");
  } else {
    if (password.length < 8) add(errors, "password", "Password must be at least 8 characters");
    // bcrypt only uses the first 72 bytes; refuse longer input rather than silently truncating.
    if (Buffer.byteLength(password, "utf8") > 72) add(errors, "password", "Password must be at most 72 bytes");
    if (!/[A-Za-z]/.test(password)) add(errors, "password", "Password must contain at least one letter");
    if (!/\d/.test(password)) add(errors, "password", "Password must contain at least one number");
  }

  finish(errors);
  // Any `role` in the body is deliberately ignored: users can never choose their own role.
  return { name, email, password };
}

function validateLogin(body) {
  const errors = {};
  const input = isObject(body) ? body : {};
  const email = checkEmail(input.email, errors);
  if (typeof input.password !== "string" || input.password.length === 0) {
    add(errors, "password", "Password is required");
  } else if (input.password.length > 1024) {
    add(errors, "password", "Password is too long");
  }
  finish(errors);
  return { email, password: input.password };
}

function validateForgotPassword(body) {
  const errors = {};
  const input = isObject(body) ? body : {};
  const email = checkEmail(input.email, errors);
  finish(errors);
  return { email };
}

function checkProjectFields(input, errors, { partial }) {
  const out = {};

  if (!partial || input.name !== undefined) {
    if (typeof input.name !== "string" || input.name.trim().length < 2) {
      add(errors, "name", "Project name must be at least 2 characters");
    } else if (input.name.trim().length > 120) {
      add(errors, "name", "Project name must be at most 120 characters");
    } else {
      out.name = input.name.trim();
    }
  }

  if (input.description !== undefined) {
    if (typeof input.description !== "string") {
      add(errors, "description", "Description must be text");
    } else if (input.description.trim().length > 2000) {
      add(errors, "description", "Description must be at most 2000 characters");
    } else {
      out.description = input.description.trim();
    }
  }

  if (!partial || input.methodology !== undefined) {
    if (!METHODOLOGIES.includes(input.methodology)) {
      add(errors, "methodology", `Methodology must be one of: ${METHODOLOGIES.join(", ")}`);
    } else {
      out.methodology = input.methodology;
    }
  }

  return out;
}

function validateCreateProject(body) {
  const errors = {};
  const input = isObject(body) ? body : {};
  const value = checkProjectFields(input, errors, { partial: false });
  finish(errors);
  return value;
}

function validateUpdateProject(body) {
  const errors = {};
  const input = isObject(body) ? body : {};
  const value = checkProjectFields(input, errors, { partial: true });

  if (input.status !== undefined) {
    if (!PROJECT_STATUSES.includes(input.status)) {
      add(errors, "status", `Status must be one of: ${PROJECT_STATUSES.join(", ")}`);
    } else {
      value.status = input.status;
    }
  }

  finish(errors);
  if (Object.keys(value).length === 0) {
    throw ApiError.validation({
      _form: ["Provide at least one of: name, description, methodology, status"],
    });
  }
  return value;
}

function validateListQuery(query) {
  const errors = {};
  const q = isObject(query) ? query : {};
  const int = (raw, field, fallback, min, max) => {
    if (raw === undefined || raw === "") return fallback;
    if (typeof raw !== "string" || !/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
      add(errors, field, `${field} must be an integer between ${min} and ${max}`);
      return fallback;
    }
    return Number(raw);
  };
  const page = int(q.page, "page", 1, 1, 1_000_000);
  const pageSize = int(q.pageSize, "pageSize", 20, 1, 100);

  let status;
  if (q.status !== undefined && q.status !== "") {
    if (typeof q.status !== "string" || !PROJECT_STATUSES.includes(q.status)) {
      add(errors, "status", `Status must be one of: ${PROJECT_STATUSES.join(", ")}`);
    } else {
      status = q.status;
    }
  }
  finish(errors);
  return { page, pageSize, status };
}

/** Parses a route :id. Invalid ids are reported as not found, like any other missing project. */
function parseObjectId(id) {
  if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id) || !mongoose.isValidObjectId(id)) {
    throw ApiError.notFound("Project not found.");
  }
  return id;
}

module.exports = {
  validateRegister,
  validateLogin,
  validateForgotPassword,
  validateCreateProject,
  validateUpdateProject,
  validateListQuery,
  parseObjectId,
};
