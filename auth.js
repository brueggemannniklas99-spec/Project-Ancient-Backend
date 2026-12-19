const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");
const { loadAccount, publicAccount } = require("./middleware/loadAccount");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login or registration attempts. Please try again later." }
});

const registerSchema = z.object({
  username: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_]+$/, "Username can contain only letters, numbers and underscores."),
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(72)
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(72)
});

function createAccessToken(user) {
  return jwt.sign(
    { sub: String(user.id), username: user.username, email: user.email },
    process.env.JWT_SECRET,
    {
      expiresIn: "8h",
      issuer: "chapter3launcher-api",
      audience: "chapter3launcher"
    }
  );
}

router.post("/register", authLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Please check your registration details."
      });
    }

    const username = parsed.data.username;
    const email = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);

    try {
      // The very first account ever created on a fresh database is made
      // admin automatically, so there's always at least one way in. This
      // has a small race window if two people register at the exact same
      // instant on a brand-new database, which is an acceptable tradeoff
      // for a small private server; see README "Admin role" for the
      // one-time bootstrap endpoint as a backup.
      const countResult = await pool.query("SELECT COUNT(*)::int AS count FROM launcher_users");
      const isFirstAccount = countResult.rows[0].count === 0;
      // ADMIN_USERNAME (optional) always makes that one username admin on
      // registration, regardless of signup order - on top of, not instead
      // of, the first-account rule above.
      const reservedAdminName = process.env.ADMIN_USERNAME;
      const isReservedAdmin = !!reservedAdminName && username.toLowerCase() === reservedAdminName.toLowerCase();

      const result = await pool.query(
        `INSERT INTO launcher_users (username, email, password_hash, is_admin)
         VALUES ($1, $2, $3, $4)
         RETURNING id, username, email, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at`,
        [username, email, passwordHash, isFirstAccount || isReservedAdmin]
      );

      const user = result.rows[0];
      return res.status(201).json({
        message: "Account created successfully.",
        accessToken: createAccessToken(user),
        tokenType: "Bearer",
        expiresIn: 28800,
        user: publicAccount(user)
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(409).json({ error: "That email address or username is already registered." });
      }
      throw error;
    }
  } catch (error) {
    next(error);
  }
});

router.post("/login", authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Enter a valid email address and password." });
    }

    const email = parsed.data.email.toLowerCase();
    const result = await pool.query(
      `SELECT id, username, email, password_hash, is_admin, banned, vbucks, wins, kills, matches_played, kd, level, created_at
       FROM launcher_users WHERE email = $1 LIMIT 1`,
      [email]
    );

    const user = result.rows[0];
    const validPassword = user
      ? await bcrypt.compare(parsed.data.password, user.password_hash)
      : false;

    if (!validPassword) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    if (user.banned) {
      return res.status(403).json({ error: "This account has been banned." });
    }

    return res.json({
      message: "Login successful.",
      accessToken: createAccessToken(user),
      tokenType: "Bearer",
      expiresIn: 28800,
      user: publicAccount(user)
    });
  } catch (error) {
    next(error);
  }
});

router.get("/me", authenticate, loadAccount, async (req, res) => {
  return res.json({ user: publicAccount(req.account) });
});

module.exports = router;
