const db = require('./index');

function listProducts() {
  return db.prepare('SELECT id, name, price_cents, stock FROM products').all();
}

function priceOf(productId) {
  return db.prepare('SELECT price_cents FROM products WHERE id = ?').get(productId);
}

module.exports = { listProducts, priceOf };
