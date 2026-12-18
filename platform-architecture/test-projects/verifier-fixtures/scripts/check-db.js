// Runs before the app starts.
const { PrismaPg } = require('@prisma/adapter-pg');

const url = new URL(process.env.DATABASE_URL);
const adapter = new PrismaPg({ connectionString: url.toString() });

async function main() {
  try {
    await adapter.connect();
    console.log('Database connection successful.');
  } catch (e) {
    console.error('Unable to connect to the database.');
    process.exit(1);
  }
}

main();
