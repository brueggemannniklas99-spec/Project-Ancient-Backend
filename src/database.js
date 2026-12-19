const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing. Add your PostgreSQL connection string.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Render's managed PostgreSQL may require SSL for external connections.
  // For a Render web service using the database's Internal URL, SSL is usually not needed.
  ssl: process.env.DATABASE_SSL === "true"
    ? { rejectUnauthorized: false }
    : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS launcher_users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(24) NOT NULL,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS launcher_users_username_lower_unique
    ON launcher_users (LOWER(username));
  `);

  // Added for the admin role and the launcher's stats page. Using
  // ADD COLUMN IF NOT EXISTS keeps this safe to run again against a
  // database that was created before these columns existed.
  await pool.query(`
    ALTER TABLE launcher_users
      ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS vbucks INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS wins INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS kills INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS matches_played INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS kd NUMERIC(10,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS level INTEGER NOT NULL DEFAULT 1;
  `);

  // If ADMIN_USERNAME names an account that already existed before this
  // variable was set, promote it now too (registration-time already
  // handles brand-new signups; this covers an existing one).
  const reservedAdminName = process.env.ADMIN_USERNAME;
  if (reservedAdminName) {
    await pool.query(
      `UPDATE launcher_users SET is_admin = TRUE WHERE LOWER(username) = LOWER($1)`,
      [reservedAdminName]
    );
  }

  // Original cosmetics only - your own names, art, and rarities. Nothing
  // here stores or references any other game's copyrighted assets.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cosmetics (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(60) NOT NULL,
      type VARCHAR(30) NOT NULL DEFAULT 'Outfit',
      rarity VARCHAR(20) NOT NULL DEFAULT 'Uncommon',
      section VARCHAR(30) NOT NULL DEFAULT 'Featured',
      price INTEGER NOT NULL DEFAULT 0,
      icon_url TEXT NOT NULL DEFAULT '',
      is_in_shop BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS player_cosmetics (
      user_id BIGINT NOT NULL REFERENCES launcher_users(id) ON DELETE CASCADE,
      cosmetic_id BIGINT NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
      acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, cosmetic_id)
    );
  `);

  // Single row holding when the shop's "is_in_shop" selection next refreshes.
  // The launcher only reads this to show a countdown; nothing enforces it
  // automatically yet (see admin-cosmetics.js "rotate shop").
  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_state (
      id SMALLINT PRIMARY KEY DEFAULT 1,
      refreshes_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
      CONSTRAINT shop_state_singleton CHECK (id = 1)
    );
  `);
  await pool.query(`INSERT INTO shop_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;`);

  // Simple key/value store for admin-editable server settings, like the
  // local port. A running Node process can't rebind its own listening
  // port, so changing this only takes effect the next time the process
  // starts - see src/server-settings.js and Start-Backend.bat.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS server_settings (
      key VARCHAR(50) PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

module.exports = { pool, initializeDatabase };
