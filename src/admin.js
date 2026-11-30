
const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");

const router = express.Router();

router.use(authenticate);

// Check the user's database role on every admin request.
router.use(async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT role FROM launcher_users WHERE id = $1 LIMIT 1",
      [req.user.sub]
    );

    if (!result.rows[0] || result.rows[0].role !== "admin") {
      return res.status(403).json({
        error: "Administrator access required."
      });
    }

    next();
  } catch (error) {
    next(error);
  }
});

const cosmeticSchema = z.object({
  cosmeticKey: z.string().trim().min(2).max(100),
  name: z.string().trim().min(1).max(100),
  type: z.enum([
    "outfit",
    "backpack",
    "pickaxe",
    "emote",
    "glider",
    "wrap"
  ]),
  description: z.string().max(2000).optional().default(""),
  assetKey: z.string().trim().min(1).max(200)
});

const offerSchema = z.object({
  cosmeticId: z.coerce.number().int().positive(),
  price: z.coerce.number().int().min(0).max(1000000000)
});

const grantSchema = z.object({
  username: z.string().trim().min(3).max(24),
  amount: z.coerce.number().int().positive().max(1000000)
});

// GET /api/admin
router.get("/", async (_req, res, next) => {
  try {
    const [users, cosmetics, offers, wallets] = await Promise.all([
      pool.query("SELECT COUNT(*) FROM launcher_users"),
      pool.query("SELECT COUNT(*) FROM cosmetics"),
      pool.query(
        "SELECT COUNT(*) FROM shop_offers WHERE enabled = TRUE"
      ),
      pool.query(
        "SELECT COALESCE(SUM(balance), 0) AS total FROM player_wallets"
      )
    ]);

    res.json({
      status: "admin",
      statistics: {
        users: Number(users.rows[0].count),
        cosmetics: Number(cosmetics.rows[0].count),
        activeOffers: Number(offers.rows[0].count),
        totalCredits: wallets.rows[0].total
      }
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/admin/cosmetics
router.get("/cosmetics", async (_req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT id, cosmetic_key, name, type, description,
             asset_key, enabled, created_at
      FROM cosmetics
      ORDER BY id DESC
    `);

    res.json({ cosmetics: result.rows });
  } catch (error) {
    next(error);
  }
});

// GET /api/admin/offers
// Returns active AND disabled shop offers.
router.get("/offers", async (_req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT
        so.id AS offer_id,
        so.cosmetic_id,
        so.price,
        so.enabled,
        c.name,
        c.cosmetic_key,
        c.type
      FROM shop_offers so
      INNER JOIN cosmetics c ON c.id = so.cosmetic_id
      ORDER BY so.id DESC
    `);

    res.json({ offers: result.rows });
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/cosmetics
router.post("/cosmetics", async (req, res, next) => {
  const parsed = cosmeticSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message ||
        "Invalid cosmetic data."
    });
  }

  try {
    const data = parsed.data;

    const result = await pool.query(
      `INSERT INTO cosmetics
       (cosmetic_key, name, type, description, asset_key)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        data.cosmeticKey,
        data.name,
        data.type,
        data.description,
        data.assetKey
      ]
    );

    res.status(201).json({
      message: "Cosmetic created.",
      cosmetic: result.rows[0]
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        error: "This cosmetic key already exists."
      });
    }

    next(error);
  }
});

// POST /api/admin/offers
router.post("/offers", async (req, res, next) => {
  const parsed = offerSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Enter a valid cosmetic ID and price."
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO shop_offers (cosmetic_id, price)
       SELECT id, $2
       FROM cosmetics
       WHERE id = $1 AND enabled = TRUE
       RETURNING *`,
      [parsed.data.cosmeticId, parsed.data.price]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: "Enabled cosmetic not found."
      });
    }

    res.status(201).json({
      message: "Shop offer created.",
      offer: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/admin/offers/:id
// Enable or disable an offer without deleting it.
router.patch("/offers/:id", async (req, res, next) => {
  const id = z.coerce.number().int().positive()
    .safeParse(req.params.id);

  const enabled = z.boolean().safeParse(req.body.enabled);

  if (!id.success || !enabled.success) {
    return res.status(400).json({
      error: "Provide a valid offer ID and enabled boolean."
    });
  }

  try {
    const result = await pool.query(
      `UPDATE shop_offers
       SET enabled = $1
       WHERE id = $2
       RETURNING *`,
      [enabled.data, id.data]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: "Offer not found."
      });
    }

    res.json({
      message: "Offer updated.",
      offer: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/wallet/grant
router.post("/wallet/grant", async (req, res, next) => {
  const parsed = grantSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Provide a valid username and positive credit amount."
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO player_wallets (user_id, balance)
       SELECT id, $2
       FROM launcher_users
       WHERE LOWER(username) = LOWER($1)
       ON CONFLICT (user_id)
       DO UPDATE SET
         balance = player_wallets.balance + EXCLUDED.balance,
         updated_at = NOW()
       RETURNING user_id, balance`,
      [parsed.data.username, parsed.data.amount]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: "Player not found."
      });
    }

    res.json({
      message: "Credits added.",
      username: parsed.data.username,
      balance: result.rows[0].balance
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
