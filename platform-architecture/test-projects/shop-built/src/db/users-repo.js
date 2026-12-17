const db = require('./index');

function findByEmail(email) {
  return db.prepare('SELECT id, password_hash, is_admin FROM users WHERE email = ?').get(email);
}

module.exports = { findByEmail };
