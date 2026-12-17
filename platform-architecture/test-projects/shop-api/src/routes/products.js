const express = require('express');
const db = require('../db');

const router = express.Router();

router.get('/', (req, res) => {
  const rows = db.prepare('SELECT id, name, price_cents, stock FROM products').all();
  res.json(rows);
});

module.exports = router;
