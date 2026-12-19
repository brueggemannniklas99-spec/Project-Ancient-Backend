const express = require("express");
const { authenticate } = require("./middleware/authenticate");
const { loadAccount, publicAccount } = require("./middleware/loadAccount");

const router = express.Router();

router.get("/stats", authenticate, loadAccount, (req, res) => {
  const a = publicAccount(req.account);
  res.json({ vbucks: a.vbucks, wins: a.wins, kills: a.kills, matches: a.matches, kd: a.kd, level: a.level });
});

// No matchmaking exists yet, so this always reports an empty queue. The
// launcher already handles an empty array by showing "No matches pending."
router.get("/matches/pending", authenticate, loadAccount, (_req, res) => {
  res.json([]);
});

module.exports = router;
