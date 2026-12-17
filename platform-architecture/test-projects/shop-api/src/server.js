const express = require('express');
const products = require('./routes/products');
const checkout = require('./routes/checkout');
const auth = require('./routes/auth');

const app = express();
app.use(express.json());
app.use(express.static('public'));

app.use('/api/products', products);
app.use('/api/checkout', checkout);
app.use('/api/auth', auth);

app.listen(process.env.PORT || 3000);
