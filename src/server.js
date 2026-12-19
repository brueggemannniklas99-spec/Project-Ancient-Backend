require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const { initializeDatabase, pool } = require("./database");
const authRoutes = require("./auth");
const statsRoutes = require("./stats");
const shopRoutes = require("./shop");
const adminRoutes = require("./admin");
const adminCosmeticsRoutes = require("./admin-cosmetics");
const bootstrapRoutes = require("./bootstrap");
const serverSettingsRoutes = require("./server-settings");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be set and contain at least 32 characters.");
}

const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(",").map(value => value.trim()).filter(Boolean)
    : false
}));
app.use(express.json({ limit: "10kb" }));

app.get("/", (_req, res) => {
  res.json({
    name: "Chapter3Launcher API",
    status: "online",
    version: "1.0.0"
  });
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api", statsRoutes);
app.use("/api", shopRoutes);
app.use("/api/admin", bootstrapRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/admin", adminCosmeticsRoutes);
app.use("/api/admin", serverSettingsRoutes);

app.use((req, res) => {
  res.status(404).json({ error: "Endpoint not found." });
});

app.use((error, _req, res, _next) => {
  // Avoid returning database errors, stack traces, or secrets to clients.
  console.error("API request failed:", error.message);
  res.status(500).json({ error: "An unexpected server error occurred." });
});

initializeDatabase()
  .then(async () => {
    // An admin-saved port (see src/server-settings.js) wins over the
    // PORT environment variable, which wins over the 3000 default. On
    // Render, PORT is assigned by the platform and should be left as-is;
    // this is mainly for running the server on your own PC.
    let port = Number(process.env.PORT) || 3000;
    try {
      const result = await pool.query("SELECT value FROM server_settings WHERE key = 'port'");
      if (result.rows[0]) port = Number(result.rows[0].value) || port;
    } catch {
      // server_settings may not exist yet on a brand-new database; the
      // CREATE TABLE above already ran by this point, so this is just a
      // safety net, not an expected path.
    }
    app.listen(port, "0.0.0.0", () => {
      console.log(`Chapter3Launcher API listening on port ${port}`);
    });
  })
  .catch(error => {
    console.error("Could not initialize the database:", error.message);
    process.exit(1);
  });

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});
