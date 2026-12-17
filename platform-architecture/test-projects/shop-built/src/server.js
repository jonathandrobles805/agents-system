const express = require('express');
const products = require('./http/products');
const checkout = require('./http/checkout');
const auth = require('./http/auth');

const app = express();
app.use(express.json());
app.use(express.static('public'));

app.use('/api/products', products);
app.use('/api/checkout', checkout);
app.use('/api/auth', auth);

app.listen(process.env.PORT || 3000);
