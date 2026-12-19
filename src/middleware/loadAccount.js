const { pool } = require("../database");

// Runs after `authenticate`. The JWT only proves who the caller claims to be
// at the moment it was issued - it can't know about a ban or an admin
// promotion that happened since. This middleware re-reads that account from
// the database on every request, so a ban takes effect immediately and an
// admin flag can never be forged by holding on to an old token.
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
