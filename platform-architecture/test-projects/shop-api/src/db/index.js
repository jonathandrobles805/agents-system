const Database = require('better-sqlite3');

const db = new Database(process.env.DB_FILE || 'shop.db');

module.exports = db;
