const { PrismaPg } = require('@prisma/adapter-pg');

// Only PostgreSQL is supported. Any other DATABASE_URL fails at start-up in scripts/check-db.js.
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

module.exports = { adapter };
