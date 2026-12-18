const express = require('express');
const config = require('../config');
const checkout = require('./routes/checkout');
const admin = require('./routes/admin');
const items = require('./api/items');
require('./jobs/cleanup');

const app = express();
app.use(express.json());
app.use('/api/checkout', checkout);
app.use('/api/admin', admin);
app.use('/api/items', items);

const server = app.listen(config.port);
server.setTimeout(config.requestTimeoutMs);
