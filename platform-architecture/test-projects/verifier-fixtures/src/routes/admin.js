const express = require('express');
const { createOrder } = require('../services/orders');

const router = express.Router();

// Staff can place an order for a customer over the phone.
router.post('/orders', (req, res) => {
  const order = createOrder(req.body.customerId, req.body.items);
  res.json(order);
});

module.exports = router;
