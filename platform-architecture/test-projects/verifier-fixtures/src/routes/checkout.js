const express = require('express');
const { createOrder } = require('../services/orders');

const router = express.Router();

router.post('/', (req, res) => {
  const order = createOrder(req.body.userId, req.body.items);
  res.json(order);
});

module.exports = router;
