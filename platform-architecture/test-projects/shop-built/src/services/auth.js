const crypto = require('node:crypto');
const usersRepo = require('../db/users-repo');

function verify(password, stored) {
  const [salt, hash] = stored.split(':');
  const attempt = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(attempt, 'hex'), Buffer.from(hash, 'hex'));
}

function login(email, password) {
  const user = usersRepo.findByEmail(email);
  if (!user || !verify(password, user.password_hash)) return null;
  return { userId: user.id, isAdmin: user.is_admin === 1 };
}

module.exports = { login, verify };
