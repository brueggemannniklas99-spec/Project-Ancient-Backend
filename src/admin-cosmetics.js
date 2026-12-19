const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");
const { loadAccount } = require("./middleware/loadAccount");
const { requireAdmin } = require("./middleware/requireAdmin");
const { publicCosmetic } = require("./cosmetics");

const router = express.Router();
// Same guarantee as src/admin.js: a non-admin token is refused with 403
// before any handler below runs.
router.use(authenticate, loadAccount, requireAdmin);

const RARITIES = ["Uncommon", "Rare", "Epic", "Legendary"];
const idParam = z.coerce.number().int().positive();

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.string().trim().min(1).max(30).default("Outfit"),
  rarity: z.enum(RARITIES).default("Uncommon"),
  section: z.string().trim().min(1).max(30).default("Featured"),
  price: z.number().int().min(0).max(1_000_000),
  imageUrl: z.string().trim().max(2048).optional().default(""),
  inShop: z.boolean().optional().default(false)
});

const patchSchema = createSchema.partial();

router.get("/cosmetics", async (_req, res, next) => {
  try {
    const result = await pool.query("SELECT * FROM cosmetics ORDER BY id DESC");
    res.json({ cosmetics: result.rows.map((c) => publicCosmetic(c)) });
  } catch (error) {
    next(error);
  }
});

router.post("/cosmetics", async (req, res, next) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid item." });
    const d = parsed.data;
    const result = await pool.query(
      `INSERT INTO cosmetics (name, type, rarity, section, price, icon_url, is_in_shop)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [d.name, d.type, d.rarity, d.section, d.price, d.imageUrl, d.inShop]
    );
    res.status(201).json({ item: publicCosmetic(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

const COLUMN_FOR = { name: "name", type: "type", rarity: "rarity", section: "section", price: "price", imageUrl: "icon_url", inShop: "is_in_shop" };

router.patch("/cosmetics/:id", async (req, res, next) => {
  try {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid item id." });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid values." });

    const keys = Object.keys(parsed.data);
    if (keys.length === 0) return res.status(400).json({ error: "Nothing to update." });
    const setClause = keys.map((k, i) => `${COLUMN_FOR[k]} = $${i + 2}`).join(", ");
    const result = await pool.query(
      `UPDATE cosmetics SET ${setClause} WHERE id = $1 RETURNING *`,
      [id.data, ...keys.map((k) => parsed.data[k])]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Item not found." });
    res.json({ item: publicCosmetic(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.delete("/cosmetics/:id", async (req, res, next) => {
  try {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid item id." });
    const result = await pool.query("DELETE FROM cosmetics WHERE id = $1 RETURNING id", [id.data]);
    if (!result.rows[0]) return res.status(404).json({ error: "Item not found." });
    res.json({ message: "Item deleted." });
  } catch (error) {
    next(error);
  }
});

const rotateSchema = z.object({ hours: z.number().min(0.1).max(24 * 30).default(24) });

router.post("/shop/refresh-timer", async (req, res, next) => {
  try {
    const parsed = rotateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "hours must be a positive number." });
    const result = await pool.query(
      `UPDATE shop_state SET refreshes_at = NOW() + ($1 || ' hours')::INTERVAL WHERE id = 1 RETURNING refreshes_at`,
      [parsed.data.hours]
    );
    res.json({ refreshesAt: result.rows[0].refreshes_at });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
