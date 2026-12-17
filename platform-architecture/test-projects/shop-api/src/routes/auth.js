const express = require('express');
const db = require('../db');

const router = express.Router();

router.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT id, password FROM users WHERE email = ?').get(email);
  if (!user || user.password !== password) return res.status(401).json({ error: 'wrong email or password' });
  res.json({ userId: user.id });
});

router.get('/admin/orders', (req, res) => {
  if (req.headers['x-admin'] !== 'true') return res.status(403).end();
  res.json(db.prepare('SELECT * FROM orders').all());
});

module.exports = router;
