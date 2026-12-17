const express = require('express');
const db = require('../db');
const payments = require('../services/payments');

const router = express.Router();

router.post('/', async (req, res) => {
  const { userId, items, cardToken } = req.body;

  let total = 0;
  for (const item of items) {
    const product = db.prepare('SELECT price_cents FROM products WHERE id = ?').get(item.productId);
    total += product.price_cents * item.quantity;
  }

  await payments.charge(cardToken, total);

  const order = db
    .prepare("INSERT INTO orders (user_id, total_cents, status, created_at) VALUES (?, ?, 'paid', datetime('now'))")
    .run(userId, total);
  for (const item of items) {
    db.prepare('INSERT INTO order_items (order_id, product_id, quantity) VALUES (?, ?, ?)')
      .run(order.lastInsertRowid, item.productId, item.quantity);
    db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(item.quantity, item.productId);
  }

  res.json({ orderId: order.lastInsertRowid });
});

module.exports = router;
