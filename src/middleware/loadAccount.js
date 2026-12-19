const { pool } = require("../database");

async function loadAccount(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at
       FROM launcher_users WHERE id = $1 LIMIT 1`,
      [req.user.sub]
    );
    const account = result.rows[0];
    if (!account) {
      return res.status(401).json({ error: "Account no longer exists." });
    }
    if (account.banned) {
      return res.status(403).json({ error: "This account has been banned." });
    }
    req.account = account;
    return next();
  } catch (error) {
    return next(error);
  }
}

function publicAccount(a) {
  return {
    id: String(a.id),
    username: a.username,
    email: a.email,
    isAdmin: a.is_admin,
    banned: a.banned,
    vbucks: a.vbucks,
    wins: a.wins,
    kills: a.kills,
    matches: a.matches_played,
    kd: Number(a.kd),
    level: a.level,
    createdAt: a.created_at
  };
}

module.exports = { loadAccount, publicAccount };
