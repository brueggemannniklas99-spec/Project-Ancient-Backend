// Deliberately NOT behind requireAdmin: its whole purpose is creating your
// first/next admin when no admin session exists. It's gated by
// ADMIN_SETUP_KEY from your server's environment instead - something only
// you, the server's owner, have. You normally won't need this, since the
// first account ever registered is made admin automatically; this is a
// backup in case that account is ever deleted or demoted by mistake.
const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { publicAccount } = require("./middleware/loadAccount");

const router = express.Router();

const bootstrapSchema = z.object({
  key: z.string().min(1),
  email: z.string().trim().email()
});

router.post("/bootstrap", async (req, res, next) => {
  try {
    const configuredKey = process.env.ADMIN_SETUP_KEY;
    if (!configuredKey) return res.status(503).json({ error: "ADMIN_SETUP_KEY is not set on the server." });

    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Provide the setup key and the account's email." });
    if (parsed.data.key !== configuredKey) return res.status(403).json({ error: "Wrong setup key." });

    const result = await pool.query(
      `UPDATE launcher_users SET is_admin = TRUE WHERE email = $1
       RETURNING id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at`,
      [parsed.data.email.toLowerCase()]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "No account with that email." });
    res.json({ player: publicAccount(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
