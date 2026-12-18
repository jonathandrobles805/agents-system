const orders = [];

function createOrder(userId, items) {
  const order = { id: orders.length + 1, userId, items, status: 'new' };
  orders.push(order);
  return order;
}

module.exports = { createOrder };
