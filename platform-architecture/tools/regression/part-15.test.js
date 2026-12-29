// Nothing that can hold a problem is left out in silence, and nothing that was found is lost.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi15-home-'));
const S = '../../zi-platform/scripts';
const { buildMap } = await import(`${S}/inspect_project.js`);
const { takeInventory } = await import(`${S}/inventory.js`);
const { readingList } = await import(`${S}/reading_list.js`);
const { go } = await import(`${S}/discover.js`);
const { start } = await import(`${S}/interview.js`);
const P = await import(`${S}/problems.js`);
const { folderOf, makeFolder } = await import(`${S}/store.js`);

function make(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi15-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
const listOf = (dir) => { const map = buildMap(dir); return readingList(dir, map, takeInventory(dir, map), { chars: Infinity, eachAtMost: Infinity }); };

test('code that deletes data has a sign of risk in other languages too', () => {
  const dir = make({
    'h/notes.go': 'package h\nfunc Remove(w http.ResponseWriter, r *http.Request) {\n\tdb.Exec("DELETE FROM notes WHERE id=" + r.URL.Query().Get("id"))\n}\n',
    'app/notes_controller.rb': 'class NotesController\n  def destroy\n    Note.find(params[:id]).destroy\n  end\nend\n',
    'public/index.php': '<?php\n$db->query("DELETE FROM notes WHERE id=".$_GET["id"]);\n',
  });
  const risky = listOf(dir).order.filter((f) => f.points).map((f) => f.file).sort();
  assert.deepEqual(risky, ['app/notes_controller.rb', 'h/notes.go', 'public/index.php']);
});

test('database and server settings are read, also SQL in migrations', () => {
  const dir = make({ 'db/migrations/1.sql': 'GRANT ALL ON users TO public;\n', 'docker-compose.yml': 'services:\n  db:\n    ports: ["5432:5432"]\n' });
  assert.deepEqual(listOf(dir).order.map((f) => f.file).sort(), ['db/migrations/1.sql', 'docker-compose.yml']);
});

test('a settings file with a secret in it is not sent to the AI', () => {
  const key = ['ghp_', 'R7kQm2VxT9bLpW4nZc8sJd5fHa3gYe6uNiB1'].join('');
  const l = listOf(make({ 'docker-compose.yml': `services:\n  app:\n    environment:\n      GITHUB_TOKEN: ${key}\n` }));
  assert.deepEqual(l.order, []);
  assert.match(l.could_not_read[0].why, /holds a secret/);
});

test('one long line in a normal file does not make it minified', () => {
  const data = `const sample = '${'x'.repeat(8000)}';\n`;
  const map = buildMap(make({ 'a.js': data + 'run(sample);\n'.repeat(60), 'b.min.js': 'run(1);\n', 'c.js': data }));
  assert.deepEqual(map.files.map((f) => [f.path, Boolean(f.not_read)]), [['a.js', false], ['b.min.js', true], ['c.js', true]]);
});

test('a large code file and a binary file are told apart, and the large one is named', () => {
  const dir = make({ 'big.py': 'run(10000)\n'.repeat(800_000), 'pic.png': '\0\0\0' });
  const why = Object.fromEntries(buildMap(dir).files.map((f) => [f.path, f.not_read]));
  assert.equal(why['big.py'], 'text larger than 8 MB: not read');
  assert.equal(why['pic.png'], 'binary: not text');
  start(dir, 'existing', 'yes');
  assert.match(go(dir).join('\n'), /TOO LARGE: 1 code files.*big\.py/);
});

test('a file of stored rows is not sent to the AI, a file of rules is', () => {
  const rows = Array.from({ length: 30 }, (_, i) => `INSERT INTO users VALUES (${i}, 'a@b.c');`).join('\n');
  const l = listOf(make({ 'dump.sql': rows, 'rules.sql': 'ALTER TABLE users ENABLE ROW LEVEL SECURITY;\n' }));
  assert.deepEqual(l.order.map((f) => f.file), ['rules.sql']);
  assert.match(l.aside[0].why, /stored data/);
});

test('hand-written code under public/ and database migrations are read, copied libraries are not', () => {
  const code = 'export const go = () => db.users.deleteMany({});\n';
  const l = listOf(make({ 'public/src/votes.js': code, 'public/libs/x.js': code, 'db/migrations/1.js': code, 'app.config.js': code }));
  assert.deepEqual(l.order.map((f) => f.file).sort(), ['db/migrations/1.js', 'public/src/votes.js']);
});

test('a small project is read completely, also files without a sign of risk', () => {
  const dir = make({ 'sum.py': 'def avg(a):\n    return sum(a) / (len(a) - 1)\n', 'app.py': '@app.route("/x")\ndef x():\n    return "ok"\n' });
  start(dir, 'existing', 'yes');
  go(dir);
  const group = fs.readFileSync(path.join(folderOf(dir), 'work', 'group-1.txt'), 'utf8');
  assert.match(group, /sum\.py/);
});

function round(dir, found, verdicts) {
  const work = path.join(folderOf(dir), 'work');
  P.prepareFiles(dir, [{ file: 'a.js', chars: 100, why: [] }]);
  fs.writeFileSync(path.join(work, 'found-1.json'), JSON.stringify(found));
  P.toCheck(dir);
  if (fs.existsSync(path.join(work, 'check-1.json'))) fs.writeFileSync(path.join(work, 'verdict-1.json'), JSON.stringify(verdicts));
  P.finish(dir);
  return JSON.parse(fs.readFileSync(path.join(folderOf(dir), 'problems.json'), 'utf8'));
}
const bug = (line) => ({ title: 'wrong total', file: 'a.js', line, quote: 'const total = price * qty;', what_happens: 'x', cause: 'y', harm: 'high' });
const code = '// 1\n// 2\n// 3\n// 4\n// 5\nconst total = price * qty;\nsave(total);\n';

test('a wrong line number does not lose the problem, and "no harm" is not shown as high', () => {
  const dir = make({ 'a.js': code });
  makeFolder(dir);
  const r = round(dir, { read: ['a.js'], problems: [bug(1)] }, [{ id: 'P1', verdict: 'confirmed', reason: 'r', harm: 'none' }]);
  assert.deepEqual(r.problems.map((p) => [p.line, p.harm]), [[6, 'low']]);
});

test('a changed file that no reader could read keeps its old problems', () => {
  const dir = make({ 'a.js': code });
  makeFolder(dir);
  round(dir, { read: ['a.js'], problems: [bug(6)] }, [{ id: 'P1', verdict: 'confirmed', reason: 'r', harm: 'high' }]);
  fs.appendFileSync(path.join(dir, 'a.js'), '// changed\n');
  const r = round(dir, { read: [], problems: [] }, []);
  assert.deepEqual(r.problems.map((p) => p.id), ['P1']);
});
