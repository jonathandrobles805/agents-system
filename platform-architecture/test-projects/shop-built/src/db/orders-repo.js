const db = require('./index');

function findByKey(idempotencyKey) {
  return db.prepare('SELECT id, status FROM orders WHERE idempotency_key = ?').get(idempotencyKey);
}

function createPending(userId, idempotencyKey, totalCents, items) {
  return db.transaction(() => {
    const order = db
      .prepare("INSERT INTO orders (user_id, idempotency_key, total_cents, status, created_at) VALUES (?, ?, ?, 'pending', datetime('now'))")
      .run(userId, idempotencyKey, totalCents);
    for (const item of items) {
      db.prepare('INSERT INTO order_items (order_id, product_id, quantity) VALUES (?, ?, ?)')
        .run(order.lastInsertRowid, item.productId, item.quantity);
      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(item.quantity, item.productId);
    }
    return order.lastInsertRowid;
  })();
}

function markPaid(orderId, paymentId) {
  db.prepare("UPDATE orders SET status = 'paid', payment_id = ? WHERE id = ?").run(paymentId, orderId);
}

module.exports = { findByKey, createPending, markPaid };
