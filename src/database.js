
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL is missing. Add your PostgreSQL connection string."
  );
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === "true"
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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS player_profiles (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL UNIQUE
        REFERENCES launcher_users(id) ON DELETE CASCADE,
      display_name VARCHAR(24) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    INSERT INTO player_profiles (user_id, display_name)
    SELECT id, username
    FROM launcher_users
    ON CONFLICT (user_id) DO NOTHING;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS reload_account_jobs (
      id BIGSERIAL PRIMARY KEY,
      launcher_user_id TEXT NOT NULL UNIQUE,
      username VARCHAR(24) NOT NULL,
      email VARCHAR(254) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      reload_account_id VARCHAR(64),
      error_message TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    );
  `);

  // Migration for databases where the table already exists.
  await pool.query(`
    ALTER TABLE reload_account_jobs
    ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS reload_account_jobs_status_created_idx
    ON reload_account_jobs (status, created_at);
  `);
}

module.exports = {
  pool,
  initializeDatabase
};
