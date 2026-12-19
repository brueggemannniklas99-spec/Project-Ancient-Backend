const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");
const { loadAccount } = require("./middleware/loadAccount");
const { publicCosmetic } = require("./cosmetics");

const router = express.Router();

router.get("/shop", authenticate, loadAccount, async (req, res, next) => {
  try {
    const [items, owned, state] = await Promise.all([
      pool.query("SELECT * FROM cosmetics WHERE is_in_shop = TRUE ORDER BY id"),
      pool.query("SELECT cosmetic_id FROM player_cosmetics WHERE user_id = $1", [req.account.id]),
      pool.query("SELECT refreshes_at FROM shop_state WHERE id = 1")
    ]);
    const ownedIds = new Set(owned.rows.map((r) => String(r.cosmetic_id)));
    res.json({
      vbucks: req.account.vbucks,
      refreshesAt: state.rows[0] ? state.rows[0].refreshes_at : null,
      items: items.rows.map((c) => publicCosmetic(c, ownedIds.has(String(c.id))))
    });
  } catch (error) {
    next(error);
  }
});

const purchaseSchema = z.object({ itemId: z.coerce.number().int().positive() });

router.post("/shop/purchase", authenticate, loadAccount, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const parsed = purchaseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Missing or invalid itemId." });

    await client.query("BEGIN");
    // Lock the account row so two simultaneous purchase requests for the
    // same player can't both read the same vbucks balance and both succeed.
    const acctResult = await client.query(
      "SELECT vbucks FROM launcher_users WHERE id = $1 FOR UPDATE",
      [req.account.id]
    );
    const itemResult = await client.query(
      "SELECT * FROM cosmetics WHERE id = $1 AND is_in_shop = TRUE",
      [parsed.data.itemId]
    );
    const item = itemResult.rows[0];
    if (!item) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "That item isn't in the shop." });
    }
    const alreadyOwned = await client.query(
      "SELECT 1 FROM player_cosmetics WHERE user_id = $1 AND cosmetic_id = $2",
      [req.account.id, item.id]
    );
    if (alreadyOwned.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "That is already taken or owned." });
    }
    const vbucks = acctResult.rows[0].vbucks;
    if (vbucks < item.price) {
      await client.query("ROLLBACK");
      return res.status(402).json({ error: "Not enough V-Bucks for that item." });
    }

    const newBalance = vbucks - item.price;
    await client.query("UPDATE launcher_users SET vbucks = $1 WHERE id = $2", [newBalance, req.account.id]);
    await client.query(
      "INSERT INTO player_cosmetics (user_id, cosmetic_id) VALUES ($1, $2)",
      [req.account.id, item.id]
    );
    await client.query("COMMIT");

    res.json({ message: `${item.name} is yours.`, vbucks: newBalance });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

module.exports = router;
