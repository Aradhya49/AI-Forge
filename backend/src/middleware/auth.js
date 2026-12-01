const jwt = require("jsonwebtoken");
const config = require("../config/env");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");

/** Requires `Authorization: Bearer <JWT>`; attaches the current user document as req.user. */
module.exports = asyncHandler(async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || "").split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) {
    throw ApiError.unauthorized("Authentication required.");
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    throw ApiError.unauthorized("Your session is invalid or has expired. Please sign in again.");
  }

  if (typeof payload.sub !== "string" || !/^[a-fA-F0-9]{24}$/.test(payload.sub)) {
    throw ApiError.unauthorized("Your session is invalid or has expired. Please sign in again.");
  }

  // Loading the user means deleted accounts stop working immediately.
  const user = await User.findById(payload.sub);
  if (!user) throw ApiError.unauthorized("Your session is invalid or has expired. Please sign in again.");

  req.user = user;
  next();
});
