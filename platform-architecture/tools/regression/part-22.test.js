// Nothing learned is lost (PLAN-PHASE-1.md, 8.0). Run: ZI_SCIP=/path node --test tools/regression/part-22.test.js (without ZI_SCIP the button tests are skipped)
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as actions from '../../zi-platform/scripts/actions.js';
import * as checks from '../../zi-platform/scripts/checks.js';
import { ready } from '../../zi-platform/scripts/connections.js';
import { finish, prepareFiles, toCheck } from '../../zi-platform/scripts/problems.js';
import { makePlan, statuses } from '../../zi-platform/scripts/reading_plan.js';
import * as store from '../../zi-platform/scripts/store.js';

const skip = ready() ? false : 'ZI_SCIP is not set to a folder with the pinned SCIP';
const DISCOVER = new URL('../../zi-platform/scripts/discover.js', import.meta.url).pathname;
const run = (d, ...a) => execFileSync(process.execPath, [DISCOVER, d, ...a], { encoding: 'utf8' });
const project = (files) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part22-')));
  for (const [f, text] of Object.entries({ 'package.json': '{"name":"x"}', ...files })) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), text); }
  store.makeFolder(d);
  return d;
};
const at = (d, ...p) => path.join(store.folderOf(d), ...p);
const json = (d, ...p) => JSON.parse(fs.readFileSync(at(d, ...p), 'utf8'));
const put = (d, file, data) => fs.writeFileSync(at(d, file), JSON.stringify(data));
const PAY = 'export async function pay(db, amount) {\n  await stripe.charge(amount);\n  await db.order.create({ amount });\n}\n';
const shop = () => project({ 'src/pay.js': PAY, 'src/refund.js': PAY.replace('pay(', 'refund(') });
const file = (name) => ({ file: name, chars: PAY.length, why: ['money'] });
const problem = (name, title) => ({ title, file: name, line: 2, quote: 'stripe.charge(amount)', what_happens: 'x', cause: 'y', harm: 'high' });
// One whole round about the given files: the reader finds one problem, and the second AI confirms it.
function reader(d, names, title) { put(d, 'work/found-1.json', { read: names, ends: Object.fromEntries(names.map((n) => [n, 'await db.order.create({ amount });'])), problems: [problem(names[0], title)] }); }
function passes(d) { for (const f of fs.readdirSync(at(d, 'work')).filter((x) => /^pass-/.test(x))) put(d, `work/${f.replace('pass-', 'passed-').replace('.txt', '.json')}`, { answered: fs.readFileSync(at(d, 'work', f), 'utf8').trim().split('\n').map((_, i) => i + 1), problems: [] }); }
function confirm(d) { toCheck(d); put(d, 'work/verdict-1.json', json(d, 'work', 'check-1.json').map((p) => ({ id: p.id, verdict: 'confirmed', reason: 'ok', harm: 'high' }))); }
function round(d, names, title) { prepareFiles(d, names.map(file)); reader(d, names, title); passes(d); confirm(d); return finish(d); }
const titles = (d) => json(d, 'problems.json').problems.map((p) => p.title).sort();

test('a round that is stopped, and started again, takes nothing from the finished list', () => {
  const d = shop();
  round(d, ['src/pay.js'], 'Charged first');
  prepareFiles(d, [file('src/refund.js')]);
  assert.deepEqual(titles(d), ['Charged first'], 'the finished list is there during the round');
  prepareFiles(d, [file('src/refund.js')]);
  reader(d, ['src/refund.js'], 'Refunded twice'); passes(d); confirm(d); finish(d);
  assert.deepEqual(titles(d), ['Charged first', 'Refunded twice']);
});

test('a run that stops between saving the list and closing the round counts nothing twice', () => {
  const d = shop();
  round(d, ['src/pay.js'], 'Charged first');
  prepareFiles(d, [file('src/refund.js')]);
  reader(d, ['src/refund.js'], 'Refunded twice'); passes(d); confirm(d);
  const open = fs.readFileSync(at(d, 'work', 'round.json'), 'utf8');
  finish(d);
  const saved = fs.readFileSync(at(d, 'problems.json'), 'utf8');
  fs.writeFileSync(at(d, 'work', 'round.json'), open);
  finish(d);
  assert.equal(fs.readFileSync(at(d, 'problems.json'), 'utf8'), saved);
  assert.equal(fs.existsSync(at(d, 'work', 'round.json')), false);
});

test('a new session goes on with an open round, also when the code is looked at again', () => {
  const d = shop();
  const first = run(d, '--start', 'existing', '--said', 'a test');
  assert.match(first, /Reader 1:/);
  reader(d, ['src/pay.js', 'src/refund.js'], 'Charged first');
  assert.doesNotMatch(run(d, '--again'), /Reader 1:/, 'the reader answered, and is not asked again');
});

test('a file that changes while it is read is read again', () => {
  const d = shop();
  makePlan(d);
  prepareFiles(d, [file('src/pay.js'), file('src/refund.js')]);
  reader(d, ['src/pay.js', 'src/refund.js'], 'Charged first'); passes(d); confirm(d);
  fs.appendFileSync(path.join(d, 'src/refund.js'), '// changed\n');
  finish(d);
  const now = statuses(d);
  assert.deepEqual([now.get('src/pay.js').status, now.get('src/refund.js').status], ['read', 'changed']);
});

test('answers that are ready are kept when their list is made again: scores', () => {
  const d = project(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`src/pay${i}.js`, PAY + `export const text${i} = '${'x'.repeat(60)}';\n`.repeat(200)])));
  assert.equal(makePlan(d).to_score, 12);
  put(d, 'work/scored.json', { scores: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 3])) });
  assert.equal(makePlan(d).to_score, 0);
  assert.equal(Object.keys(json(d, 'scores.json')).length, 12);
});

test('answers that are ready are kept when their list is made again: descriptions', () => {
  const d = project({ 'src/pay.js': 'export const total = (list) => list.reduce((n, x) => n + x.price, 0);\n' });
  run(d, '--start', 'existing', '--said', 'a test');
  run(d, '--describe', '--said', 'yes');
  const name = fs.readFileSync(at(d, 'work', 'describe-1.txt'), 'utf8').trim().split('\n')[0];
  put(d, 'work/about-1.json', { about: { [name]: 'Adds up the prices' } });
  assert.doesNotMatch(run(d, '--describe', '--said', 'yes'), /Describer 1:[^\n]*pay\.js/);
  assert.equal(json(d, 'purposes.json')[name].is, 'Adds up the prices');
});

test('answers that are ready are kept when their list is made again: reports of the free tools', async () => {
  const d = shop();
  put(d, 'checks.json', { when: 'x', tools: [], packages: [], types: [], unused: { files: [], packages: [] }, places: [{ id: 'T1', tool: 'ESLint', rule: 'r', file: 'src/pay.js', line: 2, quote: 'q', says: 's' }] });
  put(d, 'work/tool-check-1.json', [{ id: 'T1' }]);
  put(d, 'work/tool-verdict-1.json', [{ id: 'T1', verdict: 'confirmed', harm: 'low', reason: 'real' }]);
  const seen = [];
  const write = fs.renameSync;
  fs.renameSync = (from, to) => { write(from, to); if (/checks\.json$/.test(to)) seen.push(JSON.parse(fs.readFileSync(to, 'utf8')).places[0]?.verdict); };
  try { await checks.check(d); } finally { fs.renameSync = write; }
  assert.equal(seen[0], 'confirmed', 'the verdict is saved before the tools run again');
});

test('an answer about a changed list stays until the new one is there', () => {
  const d = project({ 'src/pay.js': PAY, 'server.js': "import express from 'express';\nconst app = express();\napp.get('/a', (q, r) => r.end());\n" });
  run(d, '--start', 'existing', '--said', 'a test');
  put(d, 'work/inventory-check.json', { ways: [{ section: 'apis', how: 'sockets', in_code: 5, in_list: 0, complete: false }] });
  put(d, 'followed.json', { action: 'Pay', steps: [{ name: 'a', file: 'src/pay.js', line: 2, quote: 'stripe.charge(amount)' }, { name: 'b', file: 'src/pay.js', line: 3, quote: 'db.order.create' }] });
  assert.doesNotMatch(run(d), /- Inventory check:|- Follow one action/);
  fs.appendFileSync(path.join(d, 'server.js'), "app.get('/b', (q, r) => r.end());\n");
  fs.writeFileSync(path.join(d, 'src/pay.js'), PAY.replace('stripe.charge', 'bank.charge'));
  const again = run(d, '--again');
  assert.match(again, /- Inventory check:/);
  assert.match(again, /- Follow one action, again\. Wrong last time/);
  assert.equal(json(d, 'work', 'inventory-check.json').ways[0].how, 'sockets');
  assert.equal(json(d, 'followed.json').action, 'Pay');
});

test('a file is whole or not there, and a broken result is never written over', () => {
  const d = shop();
  const f = at(d, 'x.json');
  store.saveJson(f, { a: 1 });
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('the computer stopped'); };
  try { assert.throws(() => store.saveJson(f, { a: 2 }), /stopped/); } finally { fs.renameSync = rename; }
  assert.deepEqual(store.readJson(f), { a: 1 });
  assert.equal(store.readJson(at(d, 'none.json')), null);
  fs.writeFileSync(at(d, 'scores.json'), '{"src/pay.js": {"sco');
  assert.throws(() => makePlan(d), /scores\.json cannot be read/);
  assert.equal(fs.readFileSync(at(d, 'scores.json'), 'utf8'), '{"src/pay.js": {"sco');
});

// ---------- the buttons ----------
const page = (n) => `export function Page() {\n  return <div>${Array.from({ length: n }, (_, i) => `<button onClick={() => fetch('/api/save${i}', { method: 'POST' })}>Save ${i}</button>`).join('\n')}</div>;\n}\n`;
const api = "export default function h(req, res) { if (req.method === 'POST') res.end(); }\n";
const answerTests = (d, wrongLabel) => {
  const { sample } = json(d, 'work', 'actions-list-1.json');
  const bad = sample.find((s) => s.action.includes(`"${wrongLabel}"`));
  put(d, 'work/actions-check-1.json', { answers: [], checked: sample.map((s) => s.id), wrong: [{ id: bad.id, truth: 'it never sends', evidence: { file: bad.file, line: bad.line, quote: `Save` } }] });
  return sample.length;
};
const shown = (d) => json(d, 'dashboard.json').actions;

test('a button that the AI showed to be wrong does not become proven again after a rerun', { skip }, () => {
  const d = project({ 'app/page.tsx': page(3), 'pages/api/save0.ts': api, 'pages/api/save1.ts': api, 'pages/api/save2.ts': api });
  run(d, '--start', 'existing', '--said', 'a test');
  const tested = answerTests(d, 'Save 1');
  run(d);
  const now = () => [shown(d).list.find((a) => a.label === 'Save 1').result, shown(d).checked.sample, shown(d).checked.wrong.length];
  assert.deepEqual(now(), ['not proven', tested, 1]);
  fs.writeFileSync(path.join(d, 'pages/api/other.ts'), api); // one more API: every button is followed again
  assert.doesNotMatch(run(d, '--again'), /Buttons check/, 'nothing about the same code is asked again');
  assert.deepEqual(now(), ['not proven', tested, 1]);
});

test('when the code of a button changes, only that question is asked again, and the old answer is remembered', { skip }, () => {
  const d = project({ 'app/a.tsx': page(1), 'app/b.tsx': page(1).replace('Page', 'Other').replace('Save 0', 'Other 0'), 'pages/api/save0.ts': api });
  run(d, '--start', 'existing', '--said', 'a test');
  answerTests(d, 'Save 0');
  run(d);
  fs.appendFileSync(path.join(d, 'app/a.tsx'), '// changed\n');
  assert.match(run(d, '--again'), /Buttons check 1:/);
  const { sample } = json(d, 'work', 'actions-list-1.json');
  assert.deepEqual(sample.map((s) => s.file), ['app/a.tsx']);
  assert.equal(shown(d).list.find((a) => a.label === 'Save 0').result, 'proven', 'an answer about other code does not count');
  put(d, 'work/actions-check-1.json', { answers: [], checked: sample.map((s) => s.id), wrong: [] });
  run(d);
  const kept = json(d, 'button-answers.json');
  assert.equal(kept.length, 2);
  assert.equal(kept.find((a) => a.q.file === 'app/a.tsx').before.said.wrong.truth, 'it never sends');
});

// ---------- what the review of 29 Dec found ----------
// Stops the run at the nth file that is put in its place, the way a crash does.
function stopAt(match, work) {
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => { if (match.test(to)) throw new Error('the computer stopped'); rename(from, to); };
  try { assert.throws(work, /the computer stopped/); } finally { fs.renameSync = rename; }
}

test('a run that stops while a round is made leaves no open round, and the finished list as it was', () => {
  const d = shop();
  run(d, '--start', 'existing', '--said', 'a test');
  reader(d, ['src/pay.js', 'src/refund.js'], 'Charged first'); passes(d); confirm(d); finish(d);
  for (const where of [/group-1\.txt$/, /pass-\w+-1\.txt$/, /round\.json$/]) {
    stopAt(where, () => prepareFiles(d, [file('src/pay.js')]));
    assert.equal(fs.existsSync(at(d, 'work', 'round.json')), false, String(where));
    run(d);
    assert.deepEqual(titles(d), ['Charged first'], String(where));
  }
});

test('a round that the version before this one left open goes on, with its answers and its list', () => {
  const d = shop();
  run(d, '--start', 'existing', '--said', 'a test');
  const { read } = json(d, 'work', 'round.json');
  fs.rmSync(at(d, 'work', 'round.json'));
  put(d, 'work/list.json', { read, left_out: [], no_sign: 0, could_not_read: [] });
  put(d, 'work/earlier.json', { read: ['src/old.js'], refused: 0, problems: [{ id: 'P1', ...problem('src/old.js', 'Old one'), sure: 'checked' }], held: [{ id: 'P2', ...problem('src/pay.js', 'Read again'), sure: 'checked' }] });
  reader(d, read, 'New one');
  assert.doesNotMatch(run(d, '--again'), /Reader 1:/);
  assert.deepEqual(titles(d), ['Old one', 'Read again'], 'the list is back during the round');
  passes(d); confirm(d); finish(d);
  assert.deepEqual(titles(d), ['New one', 'Old one']);
});

test('a second opinion that is ready stays while another one is waited for', () => {
  const d = shop();
  prepareFiles(d, [file('src/pay.js')]);
  put(d, 'work/found-1.json', { read: ['src/pay.js'], ends: { 'src/pay.js': 'await db.order.create({ amount });' }, problems: Array.from({ length: 25 }, (_, i) => problem('src/pay.js', `Number ${i} of its own kind`)) });
  passes(d); toCheck(d);
  const wrong = (list) => list.map((p) => ({ id: p.id, verdict: 'wrong', reason: 'no', proof: { file: 'src/pay.js', line: 1, quote: 'export async function pay' } }));
  for (const f of fs.readdirSync(at(d, 'work')).filter((x) => /^check-/.test(x))) put(d, `work/${f.replace('check', 'verdict')}`, wrong(json(d, 'work', f)));
  assert.equal(finish(d).waiting, 25);
  put(d, 'work/again-verdict-1.json', wrong(json(d, 'work', 'again-1.json')));
  assert.equal(finish(d).waiting, 25);
  assert.ok(fs.existsSync(at(d, 'work', 'again-verdict-1.json')));
  put(d, 'work/again-verdict-2.json', wrong(json(d, 'work', 'again-2.json')));
  assert.equal(finish(d).kept, 0);
});

test('half-written files of a stopped run block nothing', () => {
  const d = shop();
  run(d, '--start', 'existing', '--said', 'a test');
  const { writeFileSync: write } = fs;
  const left = [];
  fs.writeFileSync = (f, ...a) => { left.push(String(f)); return write(f, ...a); };
  try { stopAt(/group-2\.txt$/, () => store.saveFile(at(d, 'work', 'group-2.txt'), 'x\n')); } finally { fs.writeFileSync = write; }
  assert.doesNotMatch(run(d), /Reader 2:/);
  fs.utimesSync(left[0], new Date(0), new Date(0));
  store.makeFolder(d);
  assert.equal(fs.existsSync(left[0]), false);
});

test('a late answer to an older list lands on nothing', { skip }, () => {
  const d = project({ 'app/page.tsx': page(3), 'pages/api/save0.ts': api, 'pages/api/save1.ts': api, 'pages/api/save2.ts': api });
  run(d, '--start', 'existing', '--said', 'a test');
  const old = json(d, 'work', 'actions-list-1.json').sample;
  fs.writeFileSync(path.join(d, 'app/page.tsx'), page(3).replace('Save 0', 'Send').replace('Save 2', 'Go'));
  run(d, '--again');
  put(d, 'work/actions-check-1.json', { answers: [], checked: old.map((s) => s.id), wrong: old.slice(0, 1).map((s) => ({ id: s.id, truth: 'x', evidence: { file: 'app/page.tsx', line: s.line, quote: 'button' } })) });
  assert.match(run(d), /Buttons check 1:/, 'the new list is still asked');
  assert.equal(shown(d).checked, null);
  assert.equal(shown(d).totals.results.proven, 3);
});

test('a file with a space in its name keeps its answers, and a test of what the script no longer says does not count', { skip }, () => {
  const d = project({ 'app/my page/page.tsx': page(1), 'pages/api/save0.ts': api });
  run(d, '--start', 'existing', '--said', 'a test');
  answerTests(d, 'Save 0');
  run(d);
  assert.equal(shown(d).list[0].result, 'not proven');
  const kept = json(d, 'button-answers.json');
  kept[0].q.says = 'only the screen';
  put(d, 'button-answers.json', kept);
  for (const f of ['list', 'check']) fs.rmSync(at(d, 'work', `actions-${f}-1.json`));
  run(d);
  assert.equal(shown(d).list[0].result, 'proven');
});

test('a round is not stuck when the run stops between two lists of second opinions', () => {
  const d = shop();
  prepareFiles(d, [file('src/pay.js')]);
  put(d, 'work/found-1.json', { read: ['src/pay.js'], ends: { 'src/pay.js': 'await db.order.create({ amount });' }, problems: Array.from({ length: 21 }, (_, i) => problem('src/pay.js', `Number ${i} of its own kind`)) });
  passes(d); toCheck(d);
  const wrong = (list) => list.map((p) => ({ id: p.id, verdict: 'wrong', reason: 'no', proof: { file: 'src/pay.js', line: 1, quote: 'export async function pay' } }));
  for (const f of fs.readdirSync(at(d, 'work')).filter((x) => /^check-/.test(x))) put(d, `work/${f.replace('check', 'verdict')}`, wrong(json(d, 'work', f)));
  stopAt(/again-2\.json$/, () => finish(d));
  put(d, 'work/again-verdict-1.json', wrong(json(d, 'work', 'again-1.json')));
  assert.equal(finish(d).waiting, 21);
  assert.equal(json(d, 'work', 'again-2.json').length, 1);
  put(d, 'work/again-verdict-2.json', wrong(json(d, 'work', 'again-2.json')));
  assert.equal(finish(d).kept, 0);
});

test('two buttons without a name on one line: an answer about the first one counts', { skip }, () => {
  const d = project({ 'app/page.tsx': "export function Page() {\n  return <div><button onClick={() => fetch('/api/save0', { method: 'POST' })} /><button onClick={() => fetch('/api/save1', { method: 'POST' })} /></div>;\n}\n", 'pages/api/save0.ts': api, 'pages/api/save1.ts': api });
  run(d, '--start', 'existing', '--said', 'a test');
  const { sample } = json(d, 'work', 'actions-list-1.json');
  const first = sample.find((s) => /save0/.test(s.api));
  put(d, 'work/actions-check-1.json', { answers: [], checked: sample.map((s) => s.id), wrong: [{ id: first.id, truth: 'it never sends', evidence: { file: 'app/page.tsx', line: 2, quote: 'button' } }] });
  run(d);
  assert.equal(shown(d).checked.wrong.length, 1);
  assert.equal(shown(d).totals.results['not proven'], 2);
});
