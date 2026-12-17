const express = require('express');
const products = require('../services/products');

const router = express.Router();

router.get('/', (req, res) => res.json(products.list()));

module.exports = router;
