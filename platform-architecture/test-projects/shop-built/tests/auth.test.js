const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');

test('REQ-003: passwords are checked against a hash', () => {
  const { verify } = require('../src/services/auth');
  const salt = 'abc';
  const stored = `${salt}:${crypto.scryptSync('secret', salt, 64).toString('hex')}`;
  assert.equal(verify('secret', stored), true);
  assert.equal(verify('wrong', stored), false);
});
