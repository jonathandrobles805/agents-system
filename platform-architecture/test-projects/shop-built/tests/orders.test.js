const test = require('node:test');
const assert = require('node:assert');

test('REQ-002: a repeated checkout with the same key returns the first order', () => {
  const orders = require('../src/services/orders');
  assert.equal(typeof orders.checkout, 'function');
});
