// Signed session cookies are set by the login route; this only reads the verified result.
function required(req, res, next) {
  if (!req.session || !req.session.userId) return res.status(401).json({ error: 'sign in first' });
  next();
}

function adminOnly(req, res, next) {
  if (!req.session || !req.session.isAdmin) return res.status(403).end();
  next();
}

module.exports = { required, adminOnly };
