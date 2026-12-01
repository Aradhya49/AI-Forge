require("dotenv").config({ quiet: true });

const nodeEnv = process.env.NODE_ENV || "development";

const jwtSecret = process.env.JWT_SECRET || "";
if (jwtSecret.length < 32) {
  throw new Error(
    "JWT_SECRET is missing or shorter than 32 characters. Generate one with: " +
      "node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"",
  );
}

const port = Number(process.env.PORT) || 5000;

const config = {
  nodeEnv,
  isProd: nodeEnv === "production",
  isTest: nodeEnv === "test",
  port,
  // Validated when the server connects (see config/db.js) so offline tests can load the app.
  mongodbUri: process.env.MONGODB_URI || "",
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
  frontendOrigins: (process.env.FRONTEND_URL || "http://localhost:3000")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  bcryptRounds: 12,
  passwordResetTtlMs: 60 * 60 * 1000,
};

module.exports = config;
