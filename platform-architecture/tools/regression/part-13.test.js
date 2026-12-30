// Part 13: how much the AI reads: the score, the cost, the owner's choice, one state for every code file, and only what changed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import './zi_home.js';
import { go, readMore } from '../../zi-platform/scripts/discover.js';
import { start } from '../../zi-platform/scripts/interview.js';
import { choices, count, openFiles, statuses } from '../../zi-platform/scripts/reading_plan.js';
import { folderOf } from '../../zi-platform/scripts/store.js';

process.env.ZI_SCIP = path.join(os.tmpdir(), 'no-scip-here');
const put = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
const work = (d, f) => path.join(folderOf(d), 'work', f);
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const pay = (n, more = '') => `export async function pay${n}(req, res) {\n  const payment = await stripe.charge(req.body.amount);\n  await db.order.create({ data: { n: ${n}, payment } });\n${more}}\n${'export const filler = 1; // words\n'.repeat(0)}${'const x = "0123456789012345678901234567890123456789";\n'.repeat(140)}`;
function big() {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part13-')));
  put(d, 'package.json', '{"name":"x"}');
  for (let i = 1; i <= 30; i += 1) put(d, `src/pay${i}.js`, pay(i));
  put(d, 'src/color.js', 'export const red = 1;\n');
  put(d, 'src/pay1.test.js', 'test();\n');
  put(d, 'app.config.js', 'export default {};\n');
  start(d, 'existing', 'yes');
  return d;
}
// The three passes (places that agree, timing, outside calls) answer too, and find nothing.
const passed = (d) => { for (const f of fs.readdirSync(path.join(folderOf(d), 'work')).filter((x) => /^pass-\w+-\d+\.txt$/.test(x))) fs.writeFileSync(path.join(folderOf(d), 'work', f.replace('pass-', 'passed-').replace('.txt', '.json')), JSON.stringify({ answered: fs.readFileSync(path.join(folderOf(d), 'work', f), 'utf8').trim().split('\n').map((_, i) => i + 1), problems: [] })); };
// The agents of a round answer: they read what they were given, and find one problem in the first file.
function answer(d) {
  for (const f of fs.readdirSync(path.join(folderOf(d), 'work')).filter((x) => /^group-\d+\.txt$/.test(x))) {
    const files = fs.readFileSync(work(d, f), 'utf8').trim().split('\n').map((l) => l.replace(/ {3}\[.*$/, ''));
    put(folderOf(d), `work/found-${f.match(/\d+/)[0]}.json`, JSON.stringify({ read: files, ends: Object.fromEntries(files.map((x) => [x, fs.readFileSync(path.join(d, x), 'utf8').trim().split('\n').at(-1)])), not_read: [], problems: [{ title: `Charged first ${files[0]}`, file: files[0], line: 2, quote: 'stripe.charge(', what_happens: 'x', cause: 'y', harm: 'high' }] }));
  }
  return answer2(d);
}
function answer2(d) {
  passed(d);
  go(d);
  for (const f of fs.readdirSync(path.join(folderOf(d), 'work')).filter((x) => /^check-\d+\.json$/.test(x))) put(folderOf(d), `work/${f.replace('check', 'verdict')}`, JSON.stringify(json(work(d, f)).map((p) => ({ id: p.id, verdict: 'confirmed', reason: 'ok', harm: 'high' }))));
  return go(d).join('\n');
}

test('from the score to the choice, and later only what changed is read', () => {
  const d = big();
  const first = go(d).join('\n');
  assert.match(first, /READING: an AI is scoring the files first/);
  assert.match(first, /Score the files: [^\n]*file-scorer\.md/);
  assert.doesNotMatch(first, /Reader 1/, 'nothing is read before the owner chose');
  const list = fs.readFileSync(work(d, 'score-list.txt'), 'utf8').trim().split('\n');
  assert.equal(list.length, 31); // also the file without a sign of risk
  put(folderOf(d), 'work/scored.json', JSON.stringify({ scores: { 1: 9 } }));
  assert.match(go(d).join('\n'), /Score the files, again\. Wrong last time: [^\n]*missing: 1, 2/);
  put(folderOf(d), 'work/scored.json', JSON.stringify({ scores: Object.fromEntries(list.map((l, i) => [i + 1, /color/.test(l) ? 2 : i <= 3 ? 5 : i <= 10 ? 4 : 2])), why: { 2: 'takes the money' } }));
  const asked = go(d).join('\n');
  assert.match(asked, /READING\. Code files: 30 not read yet, with a sign of risk, 1 without a sign of risk, 2 tests or without logic/);
  assert.match(asked, /- risky: [^\n]*3 files, about 2 agents and [\d.]+ million tokens[\s\S]*- more: [^\n]*10 files[\s\S]*- all: [^\n]*30 files[\s\S]*- everything: [^\n]*31 files[\s\S]*- none/);
  assert.throws(() => readMore(d, 'risky', ''), /ask the owner first/);
  assert.throws(() => readMore(d, 'lots', 'yes'), /needs one of: risky, more, all, everything, none/);
  readMore(d, 'risky', 'only the riskiest');
  assert.match(go(d).join('\n'), /Reader 1/);
  assert.throws(() => readMore(d, 'more', 'yes'), /not finished yet/);
  assert.match(answer(d), /PROBLEMS: 1 kept/);
  assert.deepEqual(count(d), { read: 3, 'left out': 27, 'no sign': 1, aside: 2 });
  assert.match([...statuses(d).values()].find((s) => s.status === 'left out').why, /the AI gave it [24] of 5/);

  // One file that was read changes, one is new.
  const read = Object.keys(json(path.join(folderOf(d), 'read.json')));
  const was = json(path.join(folderOf(d), 'problems.json')).problems[0];
  fs.appendFileSync(path.join(d, was.file), '\n// changed\n');
  put(d, 'src/pay99.js', pay(99));
  const again = go(d, { again: true }).join('\n');
  assert.deepEqual(count(d), { read: 2, changed: 1, 'left out': 28, 'no sign': 1, aside: 2 });
  assert.equal(openFiles(d)[0].file, was.file, 'what changed comes first');
  assert.match(again, /- changed: [^\n]*1 files/);
  assert.doesNotMatch(again, /Score the files/, 'one new file is not worth an agent');
  readMore(d, 'changed', 'yes, only that');
  assert.equal(fs.readFileSync(work(d, 'group-1.txt'), 'utf8').trim().split('\n').length, 1);
  answer(d);
  const now = json(path.join(folderOf(d), 'problems.json'));
  assert.equal(now.problems.length, 1, 'the old answer about that file made place for the new one');
  assert.deepEqual([...now.read].sort(), read.sort());
  assert.deepEqual(count(d), { read: 3, 'left out': 28, 'no sign': 1, aside: 2 });
  assert.match(go(d, { more: true }).join('\n'), /READING\. Code files: 3 read/);
  readMore(d, 'none');
  assert.doesNotMatch(go(d).join('\n'), /READING/);
});

test('every code file has one state, and the states add up', () => {
  const d = big();
  go(d);
  const code = fs.readdirSync(path.join(d, 'src')).length + 1;
  assert.equal(statuses(d).size, code);
  assert.equal(Object.values(count(d)).reduce((a, b) => a + b, 0), code);
  assert.ok(choices(d).every((c, i, all) => !i || c.files > all[i - 1].files), 'each choice holds more than the one before');
});

test('results from before: a file that was not touched since then counts as read', () => {
  const d = big();
  const old = path.join(folderOf(d), 'problems.json');
  for (const f of ['src/pay1.js', 'src/pay2.js']) fs.utimesSync(path.join(d, f), new Date(2020, 1, 1), new Date(2020, 1, 1));
  put(folderOf(d), 'problems.json', JSON.stringify({ read: ['src/pay1.js', 'src/pay2.js', 'src/gone.js'], left_out: [], no_sign: 0, could_not_read: [], refused: 0, problems: [] }));
  fs.utimesSync(old, new Date(2021, 1, 1), new Date(2021, 1, 1));
  fs.utimesSync(path.join(d, 'src/pay2.js'), new Date(2022, 1, 1), new Date(2022, 1, 1));
  go(d);
  assert.deepEqual([statuses(d).get('src/pay1.js').status, statuses(d).get('src/pay2.js').status], ['read', 'changed']);
});

test('finished results of an older version, without a plan: nothing breaks, nothing is asked, and more can still be read', () => {
  const d = big();
  put(folderOf(d), 'look.json', JSON.stringify({ code: 'old', files: 1, own_architecture_files: [] }));
  put(folderOf(d), 'problems.json', JSON.stringify({ read: ['src/pay1.js'], left_out: ['src/pay2.js'], no_sign: 0, could_not_read: [], refused: 0, problems: [] }));
  fs.utimesSync(path.join(d, 'src/pay1.js'), new Date(2020, 1, 1), new Date(2020, 1, 1));
  assert.doesNotMatch(go(d).join('\n'), /READING|Score the files/);
  assert.equal(count(d).read, 1);
  assert.match(go(d, { more: true }).join('\n'), /Score the files/);
  const n = fs.readFileSync(work(d, 'score-list.txt'), 'utf8').trim().split('\n').length;
  put(folderOf(d), 'work/scored.json', JSON.stringify({ scores: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, i < 3 ? 5 : 2])) }));
  assert.match(go(d).join('\n'), /READING\. Code files: 1 read[\s\S]*- risky/, 'the choices come after the score, without --more again');
  readMore(d, 'none');
  assert.doesNotMatch(go(d).join('\n'), /READING/);
});

test('a second look: same files, with the list of what was found; everything found before stays', () => {
  const d = big();
  go(d);
  const n = fs.readFileSync(work(d, 'score-list.txt'), 'utf8').trim().split('\n').length;
  put(folderOf(d), 'work/scored.json', JSON.stringify({ scores: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, i >= 1 && i <= 3 ? 5 : 2])) })); // number 1 is color.js
  assert.doesNotMatch(go(d).join('\n'), /- second/, 'nothing was read yet, so there is no second look');
  readMore(d, 'risky', 'yes');
  answer(d);
  assert.match(go(d, { more: true }).join('\n'), /- second: [^\n]*read once, with the list of what was found[^\n]*3 files, about 2 agents/);
  assert.throws(() => readMore(d, 'second', ''), /ask the owner first/);
  readMore(d, 'second', 'yes, look again');
  const was = json(path.join(folderOf(d), 'problems.json')).problems[0]; // the finished list stays where it is during a round
  assert.match(fs.readFileSync(work(d, 'known-1.txt'), 'utf8'), new RegExp(`${was.file}:2  Charged first`));
  assert.match(go(d).join('\n'), /Reader 1: [^\n]*what was already found [^\n]*known-1\.txt/);
  const files = fs.readFileSync(work(d, 'group-1.txt'), 'utf8').trim().split('\n').map((l) => l.replace(/ {3}\[.*$/, ''));
  put(folderOf(d), 'work/found-1.json', JSON.stringify({ read: files, ends: Object.fromEntries(files.map((x) => [x, fs.readFileSync(path.join(d, x), 'utf8').trim().split('\n').at(-1)])), not_read: [], problems: [{ title: 'Saved after the charge', file: files[1], line: 3, quote: 'db.order.create(', what_happens: 'x', cause: 'y', harm: 'medium' }] }));
  assert.match(answer2(d), /PROBLEMS: 1 kept, 0 refused[^\n]*These 1 are new, from the second look/);
  const now = json(path.join(folderOf(d), 'problems.json'));
  assert.equal(now.problems.length, 2);
  assert.ok(now.problems.some((p) => p.id === was.id && p.title === was.title), 'the first one keeps its id');
  assert.equal(new Set(now.read).size, now.read.length, 'no file is counted twice');
  assert.match(go(d, { more: true }).join('\n'), /- second: [^\n]*read 2 times/);
});
