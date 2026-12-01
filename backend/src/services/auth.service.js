const crypto = require("crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const config = require("../config/env");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const { toUserDTO } = require("../utils/serializers");

// Compared against when the email is unknown so login timing does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", config.bcryptRounds);

const GENERIC_LOGIN_ERROR = "Invalid email or password.";

function signToken(user) {
  return jwt.sign({ sub: String(user._id) }, config.jwtSecret, {
    algorithm: "HS256",
    expiresIn: config.jwtExpiresIn,
  });
}

async function register({ name, email, password }) {
  const existing = await User.exists({ email });
  if (existing) throw ApiError.conflict("Email is already registered", { email: ["Email is already registered"] });

  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  let user;
  try {
    // Role is never taken from the request; the schema default (developer) applies.
    user = await User.create({ name, email, passwordHash });
  } catch (error) {
    // Race: two requests registered the same email at once; the unique index decides.
    if (error && error.code === 11000) {
      throw ApiError.conflict("Email is already registered", { email: ["Email is already registered"] });
    }
    throw error;
  }
  return { token: signToken(user), user: toUserDTO(user) };
}

async function login({ email, password }) {
  const user = await User.findOne({ email }).select("+passwordHash");
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
  return { token: signToken(user), user: toUserDTO(user) };
}

/**
 * Creates a single-use reset token and stores only its SHA-256 hash with an expiry.
 * Returns the raw token (or null if no such account) for a future mailer to deliver.
 * Phase 2A has no email delivery and no reset-completion endpoint, so the raw token is discarded.
 */
async function createPasswordResetToken(email) {
  const user = await User.findOne({ email });
  if (!user) return null;
  const rawToken = crypto.randomBytes(32).toString("hex");
  user.passwordResetTokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  user.passwordResetExpiresAt = new Date(Date.now() + config.passwordResetTtlMs);
  await user.save();
  return rawToken;
}

module.exports = { register, login, signToken, createPasswordResetToken };
