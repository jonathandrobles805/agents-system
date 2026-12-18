const base = require('./default');
const production = require('./production');

module.exports = process.env.NODE_ENV === 'production' ? { ...base, ...production } : base;
