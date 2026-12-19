const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");
const { loadAccount } = require("./middleware/loadAccount");
const { requireAdmin } = require("./middleware/requireAdmin");

const router = express.Router();
router.use(authenticate, loadAccount, requireAdmin);

// A running process can't move itself to a different network port, so
// saving a new port here only writes it to the database - it takes effect
// the next time the server process starts. See Start-Backend.bat, which
// restarts the process automatically after a restart is requested below.
router.get("/server-settings", async (_req, res, next) => {
  try {
    const result = await pool.query("SELECT value FROM server_settings WHERE key = 'port'");
    const port = result.rows[0] ? Number(result.rows[0].value) : Number(process.env.PORT) || 3000;
    res.json({ port, currentlyRunningOn: Number(process.env.PORT) || 3000 });
  } catch (error) {
    next(error);
  }
});

const portSchema = z.object({ port: z.number().int().min(1024).max(65535) });

router.patch("/server-settings", async (req, res, next) => {
  try {
    const parsed = portSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Port must be a number between 1024 and 65535." });
    await pool.query(
      `INSERT INTO server_settings (key, value) VALUES ('port', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [String(parsed.data.port)]
    );
    res.json({ port: parsed.data.port, message: "Saved. Restart the server for this to take effect." });
  } catch (error) {
    next(error);
  }
});

// Asks the current process to exit cleanly. Only useful if the server was
// started with Start-Backend.bat, whose loop restarts node automatically
// after it exits - running it with a bare `npm start` means this just
// stops the server until you start it again by hand.
router.post("/server/restart", (_req, res) => {
  res.json({ message: "Restarting now." });
  setTimeout(() => process.exit(0), 250);
});

module.exports = router;
