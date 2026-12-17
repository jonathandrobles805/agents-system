const productsRepo = require('../db/products-repo');
const ordersRepo = require('../db/orders-repo');
const payments = require('./payments');

async function checkout({ userId, items, cardToken, idempotencyKey }) {
  const existing = ordersRepo.findByKey(idempotencyKey);
  if (existing) return { orderId: existing.id, status: existing.status };

  let total = 0;
  for (const item of items) total += productsRepo.priceOf(item.productId).price_cents * item.quantity;

  const orderId = ordersRepo.createPending(userId, idempotencyKey, total, items);
  const payment = await payments.charge(cardToken, total, idempotencyKey);
  ordersRepo.markPaid(orderId, payment.id);
  return { orderId, status: 'paid' };
}

module.exports = { checkout };
