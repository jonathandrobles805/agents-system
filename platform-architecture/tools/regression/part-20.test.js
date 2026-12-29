// What was not looked for is not "not found", a serious report needs two refusals with proof, a reader shows it reached
// the end, a folder's name does not hide a file, one cause is listed once, and a large file is read in pieces.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi20-home-'));
const S = '../../zi-platform/scripts';
const P = await import(`${S}/problems.js`);
const { takeInventory } = await import(`${S}/inventory.js`);
const { buildMap } = await import(`${S}/inspect_project.js`);
const { readingList, inPieces } = await import(`${S}/reading_list.js`);
const { folderOf, makeFolder } = await import(`${S}/store.js`);

function project(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi20-')));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  makeFolder(dir);
  fs.mkdirSync(path.join(folderOf(dir), 'work'), { recursive: true });
  return dir;
}
const work = (d, f) => path.join(folderOf(d), 'work', f);
const put = (d, f, data) => fs.writeFileSync(work(d, f), JSON.stringify(data));
const section = (d, id) => takeInventory(d, buildMap(d)).sections.find((s) => s.id === id);
const app = { 'pay.js': 'export function takeMoney(cents) {\n  return send("/charges", cents);\n}\n' };
const bug = (title, harm = 'medium') => ({ title, file: 'pay.js', line: 2, quote: 'return send("/charges", cents);', what_happens: 'x', cause: 'y', harm });
const proof = { file: 'pay.js', line: 1, quote: 'export function takeMoney' };
function round(d, problems, extra = {}) {
  P.prepareFiles(d, [{ file: 'pay.js', chars: 80, why: [] }]);
  put(d, 'found-1.json', { read: ['pay.js'], problems, ...extra });
  P.toCheck(d);
}
const list = (d) => JSON.parse(fs.readFileSync(path.join(folderOf(d), 'problems.json'), 'utf8'));

test('a kind nobody looked for is not checked yet; what the AI saw is listed, with its line proven', () => {
  const d = project(app);
  assert.equal(section(d, 'payments').unconfirmed, true);
  put(d, 'inventory-check.json', { ways: [], looked: ['payments', 'login'], items: [
    { section: 'payments', name: 'takes money', file: 'pay.js', line: 2, quote: 'send("/charges", cents)' },
    { section: 'payments', name: 'made up', file: 'pay.js', line: 2, quote: 'refund(everything)' }] });
  assert.deepEqual(section(d, 'payments').items.map((i) => i.name), ['takes money']);
  assert.deepEqual([section(d, 'login').status, section(d, 'login').unconfirmed], ['not found', undefined]);
  assert.equal(section(d, 'roles').unconfirmed, true);
});

test('a refusal without a line of proof does not remove a report', () => {
  const d = project(app);
  round(d, [bug('charges twice')]);
  put(d, 'verdict-1.json', [{ id: 'P1', verdict: 'wrong', reason: 'looks fine' }]);
  assert.equal(P.finish(d).kept, 1);
  assert.equal(list(d).problems[0].sure, 'not sure');
});

test('a serious report is removed only by two checkers, and stays where it can be seen', () => {
  for (const [second, kept] of [['wrong', 0], ['confirmed', 1]]) {
    const d = project(app);
    round(d, [bug('charges twice', 'high')]);
    put(d, 'verdict-1.json', [{ id: 'P1', verdict: 'wrong', reason: 'guarded', proof }]);
    assert.deepEqual(P.finish(d), { waiting: 1 });
    put(d, 'again-verdict-1.json', [{ id: 'P1', verdict: second, reason: 'r', harm: 'high', proof }]);
    assert.equal(P.finish(d).kept, kept);
    assert.equal(list(d).rejected.length, 1 - kept);
  }
});

test('a file counts as read only when the reader copied a line from its end', () => {
  for (const [end, read] of [['return send("/charges", cents);', 1], ['something else entirely', 0]]) {
    const d = project(app);
    round(d, [], { ends: { 'pay.js': end } });
    P.finish(d);
    assert.equal(list(d).read.length, read);
  }
});

test('the same cause in the same function is one problem, whatever the titles say', () => {
  const d = project(app);
  round(d, [bug('charges twice'), bug('buyer pays again after a retry')]);
  put(d, 'verdict-1.json', ['P1', 'P2'].map((id) => ({ id, verdict: 'confirmed', reason: 'r', function: 'takeMoney', cause: 'no retry key' })));
  assert.equal(P.finish(d).joined, 1);
  assert.equal(list(d).problems[0].also.length, 1);
});

test('a folder name does not set a file aside', () => {
  const code = 'export const go = () => db.users.deleteMany({});\n';
  const d = project({ 'fixtures/x.js': code, 'src/vendor/y.js': code, 'node_modules/z/a.js': code });
  const l = readingList(d, buildMap(d), takeInventory(d, buildMap(d)), { chars: Infinity, eachAtMost: Infinity });
  assert.deepEqual(l.order.map((f) => f.file).sort(), ['fixtures/x.js', 'src/vendor/y.js']);
});

test('a file too large for one reader is given out in pieces that cover every line once', () => {
  const big = Array.from({ length: 30_000 }, (_, i) => `export function f${i}() {\n  return ${i};\n}\n`).join('');
  const cut = inPieces(big, P.PER_READER);
  assert.ok(cut.length > 5);
  assert.equal(cut[0].lines[0], 1);
  assert.equal(cut.at(-1).lines[1], big.split('\n').length);
  cut.slice(1).forEach((c, i) => assert.equal(c.lines[0], cut[i].lines[1] + 1));
  const d = project({ 'big.js': big });
  assert.equal(buildMap(d).files[0].not_read, undefined);
  P.prepareFiles(d, [{ file: 'big.js', chars: big.length, why: [] }]);
  const labels = fs.readdirSync(path.join(folderOf(d), 'work')).filter((f) => /^group-/.test(f)).flatMap((f) => fs.readFileSync(work(d, f), 'utf8').trim().split('\n').map((x) => x.replace(/ {3}\[.*$/, '')));
  assert.equal(labels.length, cut.length);
  assert.match(labels[0], /^big\.js lines 1-\d+$/);
});

const { workLists } = await import(`${S}/passes.js`);

test('the passes list what must agree, what saves in steps and what calls out; their reports are checked like any other', () => {
  const d = project({
    'package.json': '{"dependencies":{"express":"4"}}',
    'server.js': "const app = require('express')();\napp.post('/wallet/send', async (req) => {\n  await db.wallet.update({ a: 1 });\n  await db.wallet.update({ b: 2 });\n  await fetch('https://pay.example.com/x');\n});\nconst a = order.status === 'canceled';\nconst b = order.status === 'cancelled';\n",
    'client.js': "export const send = (key) => fetch('/wallet/send', { headers: { key: process.env.PAY_KEY } });\n",
    '.env.example': 'OTHER_KEY=\n',
  });
  const l = workLists(d, buildMap(d), takeInventory(d, buildMap(d)));
  assert.match(l.pairs.join('\n'), /API POST \/wallet\/send is declared at server\.js:2 and named at client\.js:1/);
  assert.match(l.pairs.join('\n'), /Setting PAY_KEY is read at client\.js:1 and set in none of \.env\.example/);
  assert.match(l.pairs.join('\n'), /"canceled" \(server\.js:7\) and "cancelled" \(server\.js:8\)/);
  assert.match(l.timing.join('\n'), /^server\.js: saves at line 3, 4/);
  assert.match(l.outside.join('\n'), /server\.js: calls out at line 5/);

  P.prepareFiles(d, [{ file: 'server.js', chars: 300, why: [] }]);
  const lists = fs.readdirSync(path.join(folderOf(d), 'work')).filter((f) => /^pass-/.test(f));
  assert.equal(lists.length, 3);
  put(d, 'found-1.json', { read: ['server.js'], problems: [] });
  assert.throws(() => P.toCheck(d), /that pass has not finished/);
  for (const f of lists) put(d, f.replace('pass-', 'passed-').replace('.txt', '.json'), f.includes('outside')
    ? { answered: [1], problems: [{ title: 'no time limit', file: 'server.js', line: 5, quote: "await fetch('https://pay.example.com/x');", what_happens: 'x', cause: 'y', harm: 'medium' }], undecided: [{ item: 1, why: 'how the service answers' }] }
    : { answered: [], problems: [] });
  P.toCheck(d);
  put(d, 'verdict-1.json', [{ id: 'P1', verdict: 'confirmed', reason: 'r' }]);
  P.finish(d);
  assert.equal(list(d).problems[0].title, 'no time limit');
  assert.ok(list(d).undecided.some((u) => u.why === 'how the service answers'));
  assert.ok(list(d).undecided.some((u) => u.why === 'the AI did not answer it'), 'a question nobody answered is told');
});

test('the reports of one file go to one checker', () => {
  const of = (file, n) => Array.from({ length: n }, (_, i) => ({ file, line: i + 1 }));
  const parts = P.batches([...of('a.js', 15), ...of('b.js', 12), ...of('c.js', 45)]);
  assert.deepEqual(parts.map((p) => [...new Set(p.map((x) => x.file))].join()), ['a.js', 'b.js', 'c.js', 'c.js']);
  assert.ok(parts.every((p) => p.length <= 30));
  assert.equal(parts.flat().length, 72);
});

test('the scoreboard matches titles first, so one long report does not hide another known mistake', async () => {
  const { score } = await import('../scoreboard.js');
  const p = (title, what_happens) => ({ file: 'w.js', line: 1, title, what_happens, cause: '' });
  const { rows, extra } = score([{ name: 'negative', file: 'w.js', words: 'negative' }, { name: 'twice', file: 'w.js', words: 'twice' }, { name: 'gone', file: 'w.js', words: 'lost' }],
    [p('Money spent twice', 'also with a negative amount'), p('A negative amount is accepted', ''), p('Something else', '')]);
  assert.deepEqual(rows.map((r) => Boolean(r.found)), [true, true, false]);
  assert.equal(extra.length, 1);
});
