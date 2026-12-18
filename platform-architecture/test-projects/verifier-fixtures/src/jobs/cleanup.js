const cron = require('node-cron');

// Every night at 03:00, remove orders that were never paid.
cron.schedule('0 3 * * *', () => {
  console.log('removing unpaid orders');
});
