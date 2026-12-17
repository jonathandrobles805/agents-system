const express = require('express');
const orders = require('../services/orders');
const session = require('./session');

const router = express.Router();

router.post('/', session.required, async (req, res) => {
  const idempotencyKey = req.get('Idempotency-Key');
  if (!idempotencyKey) return res.status(400).json({ error: 'Idempotency-Key header is required' });
  const result = await orders.checkout({
    userId: req.session.userId,
    items: req.body.items,
    cardToken: req.body.cardToken,
    idempotencyKey,
  });
  res.json(result);
});

module.exports = router;
