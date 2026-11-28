const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");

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
      const result = await pool.query(
        `INSERT INTO launcher_users (username, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, username, email, created_at`,
        [username, email, passwordHash]
      );

      const user = result.rows[0];
      return res.status(201).json({
        message: "Account created successfully.",
        accessToken: createAccessToken(user),
        tokenType: "Bearer",
        expiresIn: 28800,
        user: {
          id: String(user.id),
          username: user.username,
          email: user.email,
          createdAt: user.created_at
        }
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
      `SELECT id, username, email, password_hash, created_at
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

    return res.json({
      message: "Login successful.",
      accessToken: createAccessToken(user),
      tokenType: "Bearer",
      expiresIn: 28800,
      user: {
        id: String(user.id),
        username: user.username,
        email: user.email,
        createdAt: user.created_at
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get("/me", authenticate, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, created_at
       FROM launcher_users WHERE id = $1 LIMIT 1`,
      [req.user.sub]
    );

    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: "Account no longer exists." });
    }

    return res.json({
      user: {
        id: String(user.id),
        username: user.username,
        email: user.email,
        createdAt: user.created_at
      }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
