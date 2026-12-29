// The map lists every API the AI check found, by name, and every file has its line or is counted as not described.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi17-home-'));
const S = '../../zi-platform/scripts';
const { buildMap } = await import(`${S}/inspect_project.js`);
const { takeInventory } = await import(`${S}/inventory.js`);
const { keepPurposes, purposes, undescribed } = await import(`${S}/purposes.js`);
const { go } = await import(`${S}/discover.js`);
const { start } = await import(`${S}/interview.js`);
const { folderOf, makeFolder } = await import(`${S}/store.js`);

function make(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi17-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
const project = () => make({
  'src/server.js': "route('log-in', logIn);\nroute('send-money', send);\n// route('old', x);\n",
  'src/helper.js': 'export const add = (a, b) => a + b;\n',
  'tests/a.test.js': 'test();\n',
});
const check = (dir, ways) => { makeFolder(dir); fs.mkdirSync(path.join(folderOf(dir), 'work'), { recursive: true }); fs.writeFileSync(path.join(folderOf(dir), 'work', 'inventory-check.json'), JSON.stringify({ ways })); };
const way = { section: 'apis', how: 'route(name)', in_code: 2, in_list: 0, complete: false, pattern: "route\\(\\s*'([^']+)", files: '^src/' };
const names = (dir) => takeInventory(dir, buildMap(dir)).sections.find((s) => s.id === 'apis').items.map((i) => `${i.name} ${i.file}:${i.line}`).sort();

test('what the AI check found is listed by name, file and line, and comments are not counted', () => {
  const dir = project();
  check(dir, [way]);
  assert.deepEqual(names(dir), ['log-in src/server.js:1', 'send-money src/server.js:2']);
  assert.equal(takeInventory(dir, buildMap(dir), { checked: false }).sections.find((s) => s.id === 'apis').items.length, 0);
});

test('a broken or missing pattern adds nothing and breaks nothing', () => {
  const dir = project();
  check(dir, [{ ...way, pattern: '(' }, { ...way, pattern: undefined }, { ...way, section: 'other' }]);
  assert.deepEqual(names(dir), []);
});

test('a line per file: the AI words, else what the script sees, else it is counted; a changed file loses its old line', () => {
  const dir = project();
  check(dir, [way]);
  keepPurposes(dir, { 'src/server.js': 'Lets people log in and send money.', '../outside.js': 'x', 'gone.js': 'x' });
  const now = () => { const map = buildMap(dir); const known = purposes(dir, map, takeInventory(dir, map), []); return { known, blank: undescribed(map, known) }; };
  assert.deepEqual(now().known.get('src/server.js'), { what: 'Lets people log in and send money.', by: 'AI' });
  assert.equal(now().known.get('tests/a.test.js').what, 'A test');
  assert.deepEqual(now().blank, ['src/helper.js']);
  fs.appendFileSync(path.join(dir, 'src/server.js'), '\n');
  assert.equal(now().known.get('src/server.js').by, 'script');
});

test('the owner can have the rest described, and the dashboard shows their lines', () => {
  const dir = project();
  start(dir, 'existing', 'yes');
  go(dir);
  const work = path.join(folderOf(dir), 'work');
  fs.writeFileSync(path.join(work, 'describe-1.txt'), 'src/helper.js\n');
  fs.writeFileSync(path.join(work, 'about-1.json'), JSON.stringify({ about: { 'src/helper.js': 'Adds two numbers.' } }));
  go(dir);
  assert.ok(!fs.existsSync(path.join(work, 'describe-1.txt')));
  const rows = JSON.parse(fs.readFileSync(path.join(folderOf(dir), 'dashboard.json'), 'utf8')).files;
  assert.deepEqual(rows.filter((r) => r.path === 'src/helper.js').map((r) => [r.what, r.what_by]), [['Adds two numbers.', 'AI']]);
});
