const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const config = require("./config/env");
const routes = require("./routes");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");

function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.frontendOrigins,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Authorization", "Content-Type", "Accept"],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  // Minimal request log: method, path without query string, status, duration. No headers or bodies.
  if (!config.isTest) {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        console.log(
          `${new Date().toISOString()} ${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${Date.now() - start}ms`,
        );
      });
      next();
    });
  }

  app.use("/api", routes);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
