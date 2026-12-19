const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");
const { loadAccount, publicAccount } = require("./middleware/loadAccount");
const { requireAdmin } = require("./middleware/requireAdmin");

const router = express.Router();
// Every route below requires a valid, non-banned session (authenticate +
// loadAccount) AND that account's own is_admin flag (requireAdmin). A normal
// player's token is refused with 403 here - there is no path from these
// routes to acting as, or signing in as, a different account.
router.use(authenticate, loadAccount, requireAdmin);

const patchSchema = z.object({
  vbucks: z.number().int().min(0).max(1_000_000_000).optional(),
  wins: z.number().int().min(0).optional(),
  kills: z.number().int().min(0).optional(),
  matches: z.number().int().min(0).optional(),
  kd: z.number().min(0).optional(),
  level: z.number().int().min(1).optional()
});

const idParam = z.coerce.number().int().positive();

router.get("/players", async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const result = q
      ? await pool.query(
          `SELECT id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at
           FROM launcher_users
           WHERE username ILIKE $1 OR email ILIKE $1
           ORDER BY id`,
          [`%${q}%`]
        )
      : await pool.query(
          `SELECT id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at
           FROM launcher_users ORDER BY id`
        );
    res.json({ players: result.rows.map(publicAccount) });
  } catch (error) {
    next(error);
  }
});

router.patch("/players/:id", async (req, res, next) => {
  try {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid player id." });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid values." });

    const fields = { ...parsed.data };
    if ("matches" in fields) { fields.matches_played = fields.matches; delete fields.matches; }
    const keys = Object.keys(fields);
    if (keys.length === 0) return res.status(400).json({ error: "Nothing to update." });

    const setClause = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
    const result = await pool.query(
      `UPDATE launcher_users SET ${setClause} WHERE id = $1
       RETURNING id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at`,
      [id.data, ...keys.map((k) => fields[k])]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Player not found." });
    res.json({ player: publicAccount(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

async function setFlag(req, res, next, column, value, guard) {
  try {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid player id." });
    if (guard && id.data === req.account.id) return res.status(400).json({ error: guard });

    const result = await pool.query(
      `UPDATE launcher_users SET ${column} = $2 WHERE id = $1
       RETURNING id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at`,
      [id.data, value]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Player not found." });
    res.json({ player: publicAccount(result.rows[0]) });
  } catch (error) {
    next(error);
  }
}

router.post("/players/:id/ban", (req, res, next) => setFlag(req, res, next, "banned", true, "You can't ban yourself."));
router.post("/players/:id/unban", (req, res, next) => setFlag(req, res, next, "banned", false));
router.post("/players/:id/promote", (req, res, next) => setFlag(req, res, next, "is_admin", true));
router.post("/players/:id/demote", (req, res, next) => setFlag(req, res, next, "is_admin", false, "You can't remove your own admin role."));

router.delete("/players/:id", async (req, res, next) => {
  try {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid player id." });
    if (id.data === req.account.id) return res.status(400).json({ error: "You can't delete your own account from here." });

    const result = await pool.query("DELETE FROM launcher_users WHERE id = $1 RETURNING id", [id.data]);
    if (!result.rows[0]) return res.status(404).json({ error: "Player not found." });
    res.json({ message: "Player deleted." });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
