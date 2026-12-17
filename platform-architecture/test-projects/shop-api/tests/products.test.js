const test = require('node:test');
const assert = require('node:assert');

test('products route exists', () => {
  const router = require('../src/routes/products');
  assert.ok(router);
});
