// Layer 6: the list of problems, the one page and the yes. Run: node --test tools/regression/part-7.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { add, start, TOPICS } from '../../zi-platform/scripts/interview.js';
import { finish, prepare, toCheck } from '../../zi-platform/scripts/problems.js';
import { decide, make, status } from '../../zi-platform/scripts/summary.js';

const project = (kind = 'existing') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part7-'));
  if (kind === 'existing') {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x","dependencies":{"express":"1"}}');
    fs.writeFileSync(path.join(dir, 'pay.js'), "const app = require('express')();\napp.post('/pay', async (req) => {\n  await charge(req.body.amount);\n  await db.order.create({ data: req.body });\n});\n");
  }
  start(dir, kind);
  const keys = Object.keys(TOPICS);
  for (let i = 0; i < keys.length; i += 3) add(dir, { answers: keys.slice(i, i + 3).map((t) => ({ topic: t, question: `${t}?`, answer: `words on ${t}`, clear: true })) });
  add(dir, { products: [], topics: Object.fromEntries(keys.map((t, i) => [t, { status: 'answered', short: `short ${t}`, proof: [{ answer: `A${i + 1}`, quote: 'words' }] }])) });
  return dir;
};
const put = (dir, file, data) => fs.writeFileSync(path.join(dir, 'zi-architecture', file), JSON.stringify(data));
const problem = (title, line, quote) => ({ title, file: 'pay.js', line, quote, what_happens: 'x', cause: 'y', harm: 'high', sure: 'proven' });
const withProblems = () => {
  const dir = project();
  prepare(dir);
  put(dir, 'work/found-1.json', { read: ['pay.js'], not_read: [], problems: [problem('Charged before saved', 3, 'await charge('), problem('Made up', 3, 'not in the file'), problem('Harmless', 4, 'db.order.create')] });
  return dir;
};

test('a wrong quote is dropped, an unchecked problem stops the list, a refused one is left out', () => {
  const dir = withProblems();
  const r = toCheck(dir);
  assert.deepEqual([r.problems, r.dropped.length], [2, 1]);
  put(dir, 'work/verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'high' }]);
  assert.throws(() => finish(dir), /Not checked by a second AI yet: P2/);
  put(dir, 'work/verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'high' }, { id: 'P2', verdict: 'wrong', reason: 'no', harm: 'none' }]);
  assert.deepEqual(finish(dir), { kept: 1, refused: 1 });
});

const ready = () => {
  const dir = withProblems();
  toCheck(dir);
  put(dir, 'work/verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'high' }, { id: 'P2', verdict: 'wrong', reason: 'no', harm: 'none' }]);
  finish(dir);
  return dir;
};

test('six files and one page, short, with the problem and where it is', () => {
  const dir = ready();
  const page = make(dir);
  assert.match(page, /1\. \*\*Charged before saved\*\* \(high harm, checked, `pay\.js:3`\)/);
  assert.match(page, /Say yes, or say what is wrong/);
  assert.ok(page.split('\n').length < 60);
  assert.equal(fs.readdirSync(path.join(dir, 'zi-architecture')).filter((f) => f.endsWith('.md')).length, 7);
});

test('a yes needs the words of the owner, and a later change asks for a new yes', () => {
  const dir = ready();
  make(dir);
  assert.throws(() => decide(dir, { yes: true, by: 'Ana' }), /words the owner typed/);
  decide(dir, { yes: false, note: 'the budget is wrong' });
  assert.match(status(dir), /not approved: the budget is wrong/);
  decide(dir, { yes: true, by: 'Ana', said: 'yes' });
  assert.equal(status(dir), 'approved by Ana');
  add(dir, { wishes: [{ text: 'new', proof: [{ answer: 'A1', quote: 'words' }] }] });
  assert.match(status(dir), /ask for a new yes/);
});

test('without problems looked for there is no page; an idea needs none', () => {
  assert.throws(() => make(project()), /look for problems first/);
  const dir = project('idea');
  assert.match(make(dir), /Nothing is built yet/);
  assert.ok(!fs.existsSync(path.join(dir, 'zi-architecture', 'current-system-inventory.md')));
});
