const mongoose = require("mongoose");
const config = require("./env");

mongoose.set("strictQuery", true);

/**
 * Connects to MongoDB (Atlas in normal use) and makes sure indexes exist.
 * Errors are rethrown with the connection string stripped so credentials never reach logs.
 */
async function connectDB(uri = config.mongodbUri) {
  if (!uri) {
    throw new Error("MONGODB_URI is not set. Copy .env.example to .env and fill it in.");
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    // Load models so their indexes (unique email, project lookups) are built before serving traffic.
    const User = require("../models/User");
    const Project = require("../models/Project");
    const AgentExecution = require("../models/AgentExecution");
    const RequirementSet = require("../models/RequirementSet");
    await Promise.all([User.init(), Project.init(), AgentExecution.init(), RequirementSet.init()]);
  } catch (error) {
    const safe = String(error && error.message ? error.message : error).split(uri).join("<redacted-uri>");
    const wrapped = new Error(`MongoDB connection failed: ${safe}`);
    wrapped.name = "DatabaseConnectionError";
    throw wrapped;
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
