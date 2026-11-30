
const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");

const router = express.Router();

router.use(authenticate);

const slots = [
  "outfit",
  "backpack",
  "pickaxe",
  "emote",
  "glider",
  "wrap"
];

// GET /api/locker
router.get("/", async (req, res, next) => {
  try {
    const userId = req.user.sub;

    const result = await pool.query(
      `SELECT
         c.id,
         c.cosmetic_key,
         c.name,
         c.type,
         c.description,
         c.asset_key,
         uc.purchased_at,
         (pe.cosmetic_id IS NOT NULL) AS equipped
       FROM user_cosmetics uc
       JOIN cosmetics c ON c.id = uc.cosmetic_id
       LEFT JOIN player_equipped pe
         ON pe.user_id = uc.user_id
         AND pe.cosmetic_id = uc.cosmetic_id
       WHERE uc.user_id = $1
       ORDER BY c.type, c.name`,
      [userId]
    );

    const equipped = await pool.query(
      `SELECT
         pe.slot,
         c.id,
         c.cosmetic_key,
         c.name,
         c.type,
         c.asset_key
       FROM player_equipped pe
       JOIN cosmetics c ON c.id = pe.cosmetic_id
       WHERE pe.user_id = $1
       ORDER BY pe.slot`,
      [userId]
    );

    return res.json({
      cosmetics: result.rows,
      equipped: equipped.rows
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/locker/equip/:slot
router.put("/equip/:slot", async (req, res, next) => {
  const slot = req.params.slot;

  if (!slots.includes(slot)) {
    return res.status(400).json({ error: "Invalid locker slot." });
  }

  const parsed = z.object({
    cosmeticId: z.coerce.number().int().positive()
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid cosmetic ID." });
  }

  try {
    const userId = req.user.sub;
    const cosmeticId = parsed.data.cosmeticId;

    const owned = await pool.query(
      `SELECT c.id, c.name, c.type, c.cosmetic_key, c.asset_key
       FROM user_cosmetics uc
       JOIN cosmetics c ON c.id = uc.cosmetic_id
       WHERE uc.user_id = $1
         AND c.id = $2
         AND c.enabled = TRUE
       LIMIT 1`,
      [userId, cosmeticId]
    );

    const cosmetic = owned.rows[0];

    if (!cosmetic) {
      return res.status(404).json({
        error: "Cosmetic not found in your locker."
      });
    }

    if (cosmetic.type !== slot) {
      return res.status(400).json({
        error: "This cosmetic does not fit this locker slot."
      });
    }

    await pool.query(
      `INSERT INTO player_equipped (user_id, slot, cosmetic_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, slot)
       DO UPDATE SET
         cosmetic_id = EXCLUDED.cosmetic_id,
         updated_at = NOW()`,
      [userId, slot, cosmeticId]
    );

    return res.json({
      message: "Cosmetic equipped successfully.",
      slot,
      cosmetic
    });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/locker/equip/:slot
router.delete("/equip/:slot", async (req, res, next) => {
  const slot = req.params.slot;

  if (!slots.includes(slot)) {
    return res.status(400).json({ error: "Invalid locker slot." });
  }

  try {
    await pool.query(
      `DELETE FROM player_equipped
       WHERE user_id = $1 AND slot = $2`,
      [req.user.sub, slot]
    );

    return res.json({
      message: "Locker slot cleared.",
      slot
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
