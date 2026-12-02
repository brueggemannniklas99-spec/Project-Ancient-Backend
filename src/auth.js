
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
  message: {
    error: "Too many login or registration attempts. Please try again later."
  }
});

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(
      /^[A-Za-z0-9_]+$/,
      "Username can contain only letters, numbers and underscores."
    ),
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(72)
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(72)
});

function createAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      username: user.username,
      email: user.email
    },
    process.env.JWT_SECRET,
    {
      expiresIn: "8h",
      issuer: "chapter3launcher-api",
      audience: "chapter3launcher"
    }
  );
}

// REGISTER
router.post("/register", authLimiter, async (req, res, next) => {
  let client;

  try {
    const parsed = registerSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error:
          parsed.error.issues[0]?.message ||
          "Please check your registration details."
      });
    }

    const username = parsed.data.username;
    const email = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);

    client = await pool.connect();

    try {
      await client.query("BEGIN");

      const result = await client.query(
        `INSERT INTO launcher_users
          (username, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, username, email, created_at`,
        [username, email, passwordHash]
      );

      const user = result.rows[0];

      const profileResult = await client.query(
        `INSERT INTO player_profiles (user_id, display_name)
         VALUES ($1, $2)
         RETURNING id, display_name, created_at`,
        [user.id, user.username]
      );

      // Queue a Reload account creation job.
      await client.query(
        `INSERT INTO reload_account_jobs
          (launcher_user_id, username, email)
         VALUES ($1, $2, $3)`,
        [String(user.id), user.username, user.email]
      );

      await client.query("COMMIT");

      return res.status(201).json({
        message: "Account created successfully.",
        accessToken: createAccessToken(user),
        tokenType: "Bearer",
        expiresIn: 28800,
        reloadProvisioning: {
          status: "pending",
          message: "Reload account creation is waiting to be processed."
        },
        user: {
          id: String(user.id),
          username: user.username,
          email: user.email,
          createdAt: user.created_at
        },
        playerProfile: {
          id: String(profileResult.rows[0].id),
          displayName: profileResult.rows[0].display_name,
          createdAt: profileResult.rows[0].created_at
        }
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});

      if (error.code === "23505") {
        return res.status(409).json({
          error: "That email address or username is already registered."
        });
      }

      throw error;
    }
  } catch (error) {
    next(error);
  } finally {
    client?.release();
  }
});

// LOGIN
router.post("/login", authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Enter a valid email address and password."
      });
    }

    const email = parsed.data.email.toLowerCase();

    const result = await pool.query(
      `SELECT
         u.id,
         u.username,
         u.email,
         u.password_hash,
         u.created_at,
         p.id AS profile_id,
         p.display_name,
         p.created_at AS profile_created_at
       FROM launcher_users u
       LEFT JOIN player_profiles p ON p.user_id = u.id
       WHERE u.email = $1
       LIMIT 1`,
      [email]
    );

    const user = result.rows[0];

    const validPassword = user
      ? await bcrypt.compare(parsed.data.password, user.password_hash)
      : false;

    if (!validPassword) {
      return res.status(401).json({
        error: "Email or password is incorrect."
      });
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
      },
      playerProfile: user.profile_id
        ? {
            id: String(user.profile_id),
            displayName: user.display_name,
            createdAt: user.profile_created_at
          }
        : null
    });
  } catch (error) {
    next(error);
  }
});

// VEXORA → RELOAD ACCOUNT LINK
router.get(
  "/reload-link",
  authenticate,
  authLimiter,
  async (req, res) => {
    try {
      const linkSecret = process.env.RELOAD_LINK_SECRET;

      if (!linkSecret || linkSecret.length < 32) {
        return res.status(503).json({
          error: "Reload account linking is not configured."
        });
      }

      if (
        !req.user?.sub ||
        !req.user?.username ||
        !req.user?.email
      ) {
        return res.status(401).json({
          error: "The VEXORA session is missing required account details."
        });
      }

      const linkToken = jwt.sign(
        {
          sub: String(req.user.sub),
          username: req.user.username,
          email: req.user.email
        },
        linkSecret,
        {
          expiresIn: "120s",
          issuer: "vexora-account-api",
          audience: "reload-account-link"
        }
      );

      return res.json({
        linkToken,
        expiresIn: 120
      });
    } catch (error) {
      console.error("Reload link token error:", error);

      return res.status(500).json({
        error: "Could not create the Reload account link."
      });
    }
  }
);

// CURRENT USER
router.get("/me", authenticate, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         u.id,
         u.username,
         u.email,
         u.created_at,
         p.id AS profile_id,
         p.display_name,
         p.created_at AS profile_created_at
       FROM launcher_users u
       LEFT JOIN player_profiles p ON p.user_id = u.id
       WHERE u.id = $1
       LIMIT 1`,
      [req.user.sub]
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        error: "Account no longer exists."
      });
    }

    return res.json({
      user: {
        id: String(user.id),
        username: user.username,
        email: user.email,
        createdAt: user.created_at
      },
      playerProfile: user.profile_id
        ? {
            id: String(user.profile_id),
            displayName: user.display_name,
            createdAt: user.profile_created_at
          }
        : null
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
