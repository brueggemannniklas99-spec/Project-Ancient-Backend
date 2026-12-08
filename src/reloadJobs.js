
const express = require("express");
const crypto = require("crypto");
const { z } = require("zod");
const { pool } = require("./database");

const router = express.Router();

function verifyWorker(req, res, next) {
  const expected = process.env.RELOAD_WORKER_SECRET || "";
  const authorization = req.headers.authorization || "";
  const supplied = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);

  if (
    expectedBuffer.length < 32 ||
    expectedBuffer.length !== suppliedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    return res.status(401).json({ error: "Unauthorized." });
  }

  next();
}

router.use(verifyWorker);

// Claim one pending job.
router.post("/claim", async (_req, res, next) => {
  try {
    const result = await pool.query(`
      WITH next_job AS (
        SELECT id
        FROM reload_account_jobs
        WHERE status = 'pending'
          AND attempts < 5
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE reload_account_jobs AS jobs
      SET
        status = 'processing',
        attempts = jobs.attempts + 1
      FROM next_job, launcher_users AS u
      WHERE jobs.id = next_job.id
        AND u.id::text = jobs.launcher_user_id
      RETURNING
        jobs.id,
        jobs.launcher_user_id,
        jobs.username,
        jobs.email,
        jobs.attempts,
        u.password_hash
    `);

    if (result.rowCount === 0) {
      return res.json({ job: null });
    }

    return res.json({ job: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

// Mark a job as completed.
router.post("/complete", async (req, res, next) => {
  try {
    const parsed = z.object({
      jobId: z.coerce.number().int().positive(),
      reloadAccountId: z.string().min(1).max(64)
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid job data." });
    }

    const result = await pool.query(
      `UPDATE reload_account_jobs
       SET
         status = 'completed',
         reload_account_id = $2,
         error_message = NULL,
         processed_at = NOW()
       WHERE id = $1 AND status = 'processing'
       RETURNING id`,
      [parsed.data.jobId, parsed.data.reloadAccountId]
    );

    if (result.rowCount === 0) {
      return res.status(409).json({
        error: "Job not found or is no longer processing."
      });
    }

    return res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// Retry failed jobs, up to five attempts.
router.post("/fail", async (req, res, next) => {
  try {
    const parsed = z.object({
      jobId: z.coerce.number().int().positive(),
      error: z.string().max(500).optional()
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid job data." });
    }

    const result = await pool.query(
      `UPDATE reload_account_jobs
       SET
         status = CASE
           WHEN attempts >= 5 THEN 'failed'
           ELSE 'pending'
         END,
         error_message = $2,
         processed_at = CASE
           WHEN attempts >= 5 THEN NOW()
           ELSE NULL
         END
       WHERE id = $1 AND status = 'processing'
       RETURNING status`,
      [
        parsed.data.jobId,
        parsed.data.error || "Reload account creation failed."
      ]
    );

    if (result.rowCount === 0) {
      return res.status(409).json({
        error: "Job not found or is no longer processing."
      });
    }

    return res.json({
      success: true,
      status: result.rows[0].status
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
