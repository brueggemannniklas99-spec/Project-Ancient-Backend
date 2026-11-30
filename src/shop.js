
const express = require("express");
const { z } = require("zod");
const { pool } = require("./database");
const { authenticate } = require("./middleware/authenticate");

const router = express.Router();

router.use(authenticate);

const validOfferId = z.coerce.number().int().positive();

async function ensureWallet(client, userId) {
  await client.query(
    `INSERT INTO player_wallets (user_id, balance)
     VALUES ($1, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );

  const result = await client.query(
    `SELECT balance
     FROM player_wallets
     WHERE user_id = $1`,
    [userId]
  );

  return result.rows[0];
}

// GET /api/shop
router.get("/", async (req, res, next) => {
  try {
    const userId = req.user.sub;
    const client = await pool.connect();

    try {
      const wallet = await ensureWallet(client, userId);

      const offers = await client.query(`
        SELECT
          o.id AS offer_id,
          o.price,
          c.id AS cosmetic_id,
          c.cosmetic_key,
          c.name,
          c.type,
          c.description,
          c.asset_key,
          EXISTS (
            SELECT 1
            FROM user_cosmetics uc
            WHERE uc.user_id = $1
              AND uc.cosmetic_id = c.id
          ) AS owned
        FROM shop_offers o
        JOIN cosmetics c ON c.id = o.cosmetic_id
        WHERE o.enabled = TRUE
          AND c.enabled = TRUE
          AND (o.starts_at IS NULL OR o.starts_at <= NOW())
          AND (o.ends_at IS NULL OR o.ends_at > NOW())
        ORDER BY o.id DESC
      `, [userId]);

      return res.json({
        currency: "credits",
        balance: wallet.balance,
        offers: offers.rows
      });
    } finally {
      client.release();
    }
  } catch (error) {
    next(error);
  }
});

// POST /api/shop/purchase/:offerId
router.post("/purchase/:offerId", async (req, res, next) => {
  const parsedId = validOfferId.safeParse(req.params.offerId);

  if (!parsedId.success) {
    return res.status(400).json({ error: "Invalid offer ID." });
  }

  const userId = req.user.sub;
  const offerId = parsedId.data;
  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    await ensureWallet(client, userId);

    const walletResult = await client.query(
      `SELECT balance
       FROM player_wallets
       WHERE user_id = $1
       FOR UPDATE`,
      [userId]
    );

    const offerResult = await client.query(
      `SELECT
         o.id,
         o.price,
         c.id AS cosmetic_id,
         c.name,
         c.cosmetic_key,
         c.type,
         c.asset_key
       FROM shop_offers o
       JOIN cosmetics c ON c.id = o.cosmetic_id
       WHERE o.id = $1
         AND o.enabled = TRUE
         AND c.enabled = TRUE
         AND (o.starts_at IS NULL OR o.starts_at <= NOW())
         AND (o.ends_at IS NULL OR o.ends_at > NOW())
       FOR UPDATE OF o`,
      [offerId]
    );

    const offer = offerResult.rows[0];

    if (!offer) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Offer not found or expired." });
    }

    const ownedResult = await client.query(
      `SELECT 1
       FROM user_cosmetics
       WHERE user_id = $1 AND cosmetic_id = $2`,
      [userId, offer.cosmetic_id]
    );

    if (ownedResult.rowCount > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "You already own this cosmetic." });
    }

    const balance = BigInt(walletResult.rows[0].balance);
    const price = BigInt(offer.price);

    if (balance < price) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "Not enough credits.",
        balance: balance.toString(),
        price: price.toString()
      });
    }

    const updatedWallet = await client.query(
      `UPDATE player_wallets
       SET balance = balance - $1,
           updated_at = NOW()
       WHERE user_id = $2
       RETURNING balance`,
      [offer.price, userId]
    );

    await client.query(
      `INSERT INTO user_cosmetics (user_id, cosmetic_id)
       VALUES ($1, $2)`,
      [userId, offer.cosmetic_id]
    );

    await client.query("COMMIT");

    return res.json({
      message: "Cosmetic purchased successfully.",
      currency: "credits",
      balance: updatedWallet.rows[0].balance,
      cosmetic: {
        id: offer.cosmetic_id,
        key: offer.cosmetic_key,
        name: offer.name,
        type: offer.type,
        assetKey: offer.asset_key
      }
    });
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    next(error);
  } finally {
    client?.release();
  }
});

module.exports = router;
