let config, connectDB, disconnectDB, createApp;
try {
  config = require("./config/env");
  ({ connectDB, disconnectDB } = require("./config/db"));
  ({ createApp } = require("./app"));
} catch (error) {
  console.error(`Configuration error: ${error.message}`);
  process.exit(1);
}

async function main() {
  await connectDB();
  console.log("MongoDB connected.");

  const server = createApp().listen(config.port, () => {
    console.log(`AI-Forge API listening on http://localhost:${config.port}/api (${config.nodeEnv})`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down.`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason instanceof Error ? reason.message : reason);
});

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
