// Layer 6: the list of problems, the one page and the yes. Run: node --test tools/regression/part-7.test.js
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { add, start, TOPICS } from '../../zi-platform/scripts/interview.js';
import { finish, prepare, toCheck } from '../../zi-platform/scripts/problems.js';
import { decide, make, status } from '../../zi-platform/scripts/summary.js';

import { folderOf } from '../../zi-platform/scripts/store.js';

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
const put = (dir, file, data) => fs.writeFileSync(path.join(folderOf(dir), file), JSON.stringify(data));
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
  put(dir, 'work/verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'high' }, { id: 'P2', verdict: 'wrong', reason: 'no', harm: 'none', proof: { file: 'pay.js', line: 4, quote: 'db.order.create' } }]);
  put(dir, 'work/again-verdict-1.json', [{ id: 'P2', verdict: 'wrong', reason: 'no', proof: { file: 'pay.js', line: 4, quote: 'db.order.create' } }]);
  assert.deepEqual(finish(dir), { kept: 1, refused: 1 });
});

const ready = () => {
  const dir = withProblems();
  toCheck(dir);
  put(dir, 'work/verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'ok', harm: 'high' }, { id: 'P2', verdict: 'wrong', reason: 'no', harm: 'none', proof: { file: 'pay.js', line: 4, quote: 'db.order.create' } }]);
  put(dir, 'work/again-verdict-1.json', [{ id: 'P2', verdict: 'wrong', reason: 'no', proof: { file: 'pay.js', line: 4, quote: 'db.order.create' } }]);
  finish(dir);
  return dir;
};


test('six files and one page, short, with the problem and where it is', () => {
  const dir = ready();
  const page = make(dir);
  assert.match(page, /1\. \*\*Charged before saved\*\* \(high harm, checked, `pay\.js:3`\)/);
  assert.match(page, /Say yes, or say what is wrong/);
  assert.ok(page.split('\n').length < 60);
  assert.equal(fs.readdirSync(folderOf(dir)).filter((f) => f.endsWith('.md')).length, 7);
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
  assert.ok(!fs.existsSync(path.join(folderOf(dir), 'current-system-inventory.md')));
});

test('a problem that breaks the words of the owner comes first, and one found twice is one', () => {
  const dir = project();
  prepare(dir);
  put(dir, 'work/found-1.json', { read: ['pay.js'], not_read: [], problems: [problem('First', 3, 'await charge('), problem('Second', 4, 'db.order.create'), problem('Second again', 4, 'db.order.create')] });
  toCheck(dir);
  put(dir, 'work/verdict-1.json', ['P1', 'P2', 'P3'].map((id) => ({ id, verdict: 'confirmed', reason: 'ok', harm: id === 'P1' ? 'high' : 'medium' })));
  finish(dir);
  add(dir, { same_problem: [['P2', 'P3']], against_owner: [{ id: 'P3', proof: [{ answer: 'A4', quote: 'words on if_it_is_down' }] }] });
  const page = make(dir);
  assert.match(page, /1\. \*\*Second\*\*.*You said: "words on if_it_is_down"\n2\. \*\*First/);
  assert.doesNotMatch(page, /Second again/);
  add(dir, { against_owner: [{ id: 'P9', proof: [{ answer: 'A4', quote: 'never said' }] }] });
  assert.throws(() => make(dir), /no problem P9[\s\S]*does not contain "never said"/);
});

test('more: only files that were not read are given out, and what was found stays', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, 'refund.js'), "const app = require('express')();\napp.post('/refund', async (req) => {\n  await stripe.refund(req.body.amount);\n});\n");
  prepare(dir, { chars: 200 });
  const group = () => fs.readFileSync(path.join(folderOf(dir), 'work/group-1.txt'), 'utf8').split('   [')[0];
  const one = group();
  const two = one === 'pay.js' ? 'refund.js' : 'pay.js';
  const at = (file) => ({ ...problem(`In ${file}`, 2, 'app.post('), file });
  const round = (file, id) => { put(dir, 'work/found-1.json', { read: [file], not_read: [], problems: [at(file)] }); toCheck(dir); put(dir, 'work/verdict-1.json', [{ id, verdict: 'confirmed', reason: 'ok', harm: 'high' }]); finish(dir); };
  round(one, 'P1');
  assert.equal(prepare(dir, { more: true }).files, 1);
  assert.equal(group(), two);
  round(two, 'P2');
  const all = JSON.parse(fs.readFileSync(path.join(folderOf(dir), 'problems.json'), 'utf8'));
  assert.deepEqual(all.problems.map((p) => p.id).sort(), ['P1', 'P2']);
  assert.deepEqual([all.read.length, all.left_out.length], [2, 0]);
});

test('every problem is on the page by name and file', () => {
  const dir = project();
  prepare(dir);
  put(dir, 'work/found-1.json', { read: ['pay.js'], not_read: [], problems: Array.from({ length: 9 }, (_, i) => problem(`Problem ${i + 1}`, 3, 'await charge(')) });
  toCheck(dir);
  put(dir, 'work/verdict-1.json', Array.from({ length: 9 }, (_, i) => ({ id: `P${i + 1}`, verdict: 'confirmed', reason: 'ok', harm: 'low' })));
  finish(dir);
  const page = make(dir);
  for (let i = 1; i <= 9; i += 1) assert.ok(page.includes(`| Problem ${i} | low | checked | \`pay.js:3\` |`));
  assert.match(fs.readFileSync(path.join(folderOf(dir), 'initial-assessment.md'), 'utf8'), /\| 9 \| Problem 9/);
});
