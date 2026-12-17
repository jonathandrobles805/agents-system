const express = require('express');
const auth = require('../services/auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const user = auth.login(req.body.email, req.body.password);
  if (!user) return res.status(401).json({ error: 'wrong email or password' });
  req.session = { userId: user.userId, isAdmin: user.isAdmin };
  res.json({ userId: user.userId });
});

module.exports = router;
