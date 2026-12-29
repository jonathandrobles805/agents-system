// The page says what was not checked, and a wish the code cannot do is shown with proof from the code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi19-home-'));
const S = '../../zi-platform/scripts';
const { add, check, start, TOPICS } = await import(`${S}/interview.js`);
const { finish, prepare, toCheck } = await import(`${S}/problems.js`);
const { make } = await import(`${S}/summary.js`);
const { folderOf } = await import(`${S}/store.js`);

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi19-'));
  fs.writeFileSync(path.join(dir, 'pay.js'), "app.post('/pay', async (req) => {\n  await charge(req.body.amount);\n});\n");
  start(dir, 'existing', 'yes');
  const keys = Object.keys(TOPICS);
  for (let i = 0; i < keys.length; i += 3) add(dir, { answers: keys.slice(i, i + 3).map((t) => ({ topic: t, question: `${t}?`, answer: `words on ${t}`, clear: true })) });
  add(dir, { products: [], topics: Object.fromEntries(keys.map((t, i) => [t, { status: 'answered', short: `short ${t}`, proof: [{ answer: `A${i + 1}`, quote: 'words' }] }])), wishes: [{ text: 'Take a fee', proof: [{ answer: 'A1', quote: 'words' }] }] });
  prepare(dir);
  fs.writeFileSync(path.join(folderOf(dir), 'work', 'found-1.json'), JSON.stringify({ read: ['pay.js'], not_read: [], problems: [] }));
  toCheck(dir);
  finish(dir);
  return dir;
}
const fits = { wish: 'Take a fee', says: 'The charge has no place for a fee', proof: [{ file: 'pay.js', line: 2, quote: 'await charge(req.body.amount)' }] };

test('a wish that does not fit needs the wish and a line of code', () => {
  const dir = project();
  add(dir, { against_code: [{ ...fits, wish: 'No such wish' }] });
  assert.match(check(dir).join('\n'), /there is no wish/);
  add(dir, { against_code: [{ ...fits, proof: [{ answer: 'A1', quote: 'words' }] }] });
  assert.ok(check(dir).length);
  add(dir, { against_code: [fits] });
  assert.deepEqual(check(dir), []);
});

test('the page shows the wish with its proof, and what was not checked', () => {
  const dir = project();
  add(dir, { against_code: [fits] });
  const page = make(dir);
  assert.match(page, /## Wishes that do not fit the code today\n\n- \*\*Take a fee:\*\* The charge has no place for a fee \(`pay\.js:2`\)/);
  assert.match(page, /## Not checked\n\nThe AI read 1 file for problems/);
  assert.match(page, /Unsafe packages: not checked/);
  assert.match(page, /The app was not run/);
});
