// Mount after authenticate + loadAccount. req.account comes from a database
// read on this same request (see loadAccount.js), so this check can't be
// bypassed by an old token and never lets a request act as a different
// account - it only decides whether THIS signed-in account may proceed.
function requireAdmin(req, res, next) {
  if (!req.account || !req.account.is_admin) {
    return res.status(403).json({ error: "Admin access required." });
  }
  return next();
}

module.exports = { requireAdmin };
