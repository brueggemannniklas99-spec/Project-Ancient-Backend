const jwt = require("jsonwebtoken");

function authenticate(req, res, next) {
  const header = req.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({ error: "Authentication required." });
  }

  try {
    req.user = jwt.verify(match[1], process.env.JWT_SECRET, {
      issuer: "chapter3launcher-api",
      audience: "chapter3launcher"
    });
    return next();
  } catch {
    return res.status(401).json({ error: "Your session is invalid or has expired. Please log in again." });
  }
}

module.exports = { authenticate };
