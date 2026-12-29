// One mistake is listed once, lost money and data come first, and helper scripts stand apart.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi18-home-'));
const S = '../../zi-platform/scripts';
const P = await import(`${S}/problems.js`);
const { folderOf, makeFolder } = await import(`${S}/store.js`);

const code = Array.from({ length: 30 }, (_, i) => `const line${i + 1} = run(${i + 1});`).join('\n');
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi18-'));
  for (const f of ['src/a.js', 'src/b.js', 'src/c.js', 'scripts/x.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), `${code}\n`);
  }
  makeFolder(dir);
  return dir;
}
const bug = (file, line, title, harm = 'medium') => ({ title, file, line, quote: `const line${line} = run(${line});`, what_happens: 'x', cause: 'y', harm });
function round(dir, problems, verdict) {
  const work = path.join(folderOf(dir), 'work');
  P.prepareFiles(dir, [{ file: 'src/a.js', chars: 100, why: [] }]);
  fs.writeFileSync(path.join(work, 'found-1.json'), JSON.stringify({ read: ['src/a.js'], problems }));
  P.toCheck(dir);
  const checked = JSON.parse(fs.readFileSync(path.join(work, 'check-1.json'), 'utf8'));
  fs.writeFileSync(path.join(work, 'verdict-1.json'), JSON.stringify(checked.map((p) => ({ id: p.id, verdict: 'confirmed', reason: 'r', harm: p.harm, ...verdict(p) }))));
  const r = P.finish(dir);
  return { r, checked, list: JSON.parse(fs.readFileSync(path.join(folderOf(dir), 'problems.json'), 'utf8')) };
}

test('the same mistake is listed once, with its other places and the worse harm', () => {
  const { r, list } = round(project(), [
    bug('src/a.js', 1, 'total amount is rounded wrong'), bug('src/a.js', 2, 'the total amount is rounded wrong', 'high'),
    bug('src/b.js', 5, 'wallet overwritten'), bug('src/c.js', 9, 'import replaces the existing one'), bug('src/a.js', 20, 'password written to log'),
  ], (p) => (p.title.startsWith('import') ? { same_as: 'P3' } : {}));
  assert.equal(r.joined, 2);
  assert.equal(r.refused, 0);
  assert.equal(list.refused, 0);
  assert.deepEqual(list.problems.map((p) => [p.title, p.harm, p.also ?? []]).sort(), [
    ['password written to log', 'medium', []], ['total amount is rounded wrong', 'high', ['src/a.js:2']], ['wallet overwritten', 'medium', ['src/c.js:9']]]);
});

test('two reports that name each other stay one, not none', () => {
  const { list } = round(project(), [bug('src/b.js', 5, 'first words here'), bug('src/c.js', 9, 'other words there')], (p) => ({ same_as: p.id === 'P1' ? 'P2' : 'P1' }));
  assert.equal(list.problems.length, 1);
});

test('money and data come first among equal harm, helper scripts last', () => {
  const { list, checked } = round(project(), [bug('scripts/x.js', 1, 'script fails', 'high'), bug('src/a.js', 4, 'label is cut off'), bug('src/b.js', 3, 'amount ten times larger')],
    (p) => (p.title.startsWith('amount') ? { about: 'money', mark: 'mistake' } : p.title.startsWith('label') ? { mark: 'not built yet' } : {}));
  assert.deepEqual(checked.map((p) => p.file), ['scripts/x.js', 'src/a.js', 'src/b.js']);
  assert.deepEqual(list.problems.map((p) => p.title), ['amount ten times larger', 'label is cut off', 'script fails']);
  assert.deepEqual(list.problems.map((p) => [p.about, p.mark, p.helper]), [['money', undefined, undefined], [undefined, 'not built yet', undefined], [undefined, undefined, true]]);
});
