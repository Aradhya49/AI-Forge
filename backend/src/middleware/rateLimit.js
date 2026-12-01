const rateLimit = require("express-rate-limit");
const config = require("../config/env");
const { sendFailure } = require("../utils/response");

/**
 * Limits the public auth endpoints per IP. Disabled under NODE_ENV=test.
 * Behind a reverse proxy in production, set `app.set("trust proxy", ...)` so the real client IP is used.
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isProd ? 20 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.isTest,
  handler: (req, res) =>
    sendFailure(res, 429, "RATE_LIMITED", "Too many attempts. Please wait a few minutes and try again."),
});

module.exports = { authLimiter };
