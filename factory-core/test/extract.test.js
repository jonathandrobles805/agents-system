// Regression tests for false links found when running on a real codebase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findEvents, findTableUses, DEFAULT_IGNORED_EVENTS } from '../lib/map/extract.js';
import { lineIndex } from '../lib/map/source.js';

const tables = (code) => findTableUses(code, lineIndex(code)).map((t) => t.table);
const events = (code) => {
  const r = findEvents(code, lineIndex(code), DEFAULT_IGNORED_EVENTS);
  return { emits: r.emits.map((e) => e.topic), listens: r.listens.map((e) => e.topic) };
};

test('tables: plain sentences are not SQL', () => {
  assert.deepEqual(tables(`log('delete from the list and update it later');`), []);
  assert.deepEqual(tables(`const msg = "Select a file from the menu";`), []);
  assert.deepEqual(tables(`const help = 'not done yet: run update from the root';`), []);
});

test('tables: real SQL is still found', () => {
  assert.deepEqual(tables(`db.query('SELECT id FROM users WHERE id = $1');`), ['users']);
  assert.deepEqual(tables(`db.query("select * from orders o join items i on i.order_id = o.id");`), ['orders', 'items']);
  assert.deepEqual(tables('db.query(`INSERT INTO history (a) VALUES ($1)`);'), ['history']);
  assert.deepEqual(tables(`db.query('UPDATE accounts SET balance = 0');`), ['accounts']);
  assert.deepEqual(tables(`prisma.history.findMany({})`), ['history']);
});

test('events: built-in and non-topic calls are ignored', () => {
  const r = events(`
    process.on('SIGINT', stop);
    page.on('console', log); page.on('pageerror', log);
    server.on('listening', ok); child.on('spawn', ok);
    present.add('golangci-lint'); res.send('ok');
  `);
  assert.deepEqual(r, { emits: [], listens: [] });
});

test('events: app topics are still found', () => {
  const r = events(`bus.emit('history.updated', x); bus.on('history.updated', f); queue.publish('orders.created', o);`);
  assert.deepEqual(r, { emits: ['history.updated', 'orders.created'], listens: ['history.updated'] });
});
