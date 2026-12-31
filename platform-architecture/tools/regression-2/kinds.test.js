// Step 1: every file in one group. Run: node --test tools/regression-2/kinds.test.js
import test from 'node:test';
import '../regression/zi_home.js';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answer, KINDS, openQuestions, sortProject } from '../../zi-platform-2/scripts/kinds.js';
import { checkKinds } from '../../zi-platform-2/scripts/kinds_check.js';
import { folderOf } from '../../zi-platform-2/scripts/store.js';

const SCRIPTS = path.resolve(import.meta.dirname, '../../zi-platform-2/scripts');
const SHOP = {
  'package.json': '{"name":"shop"}', 'README.md': 'A shop.', '.github/workflows/ci.yml': 'on: push', 'scripts/clean.js': 'console.log(1);',
  'src/app/page.tsx': "import { price } from '../price';\nexport default function Page() { return <p>{price(1)}</p>; }",
  'src/app/api/orders/route.ts': "import { save } from '../../../orders';\nexport async function POST() { await save(); return new Response('ok'); }",
  'src/app/actions.ts': "'use server';\nexport async function buy() { return 1; }",
  'src/orders.ts': "import { orders } from './db/schema';\nexport async function save() { return orders; }",
  'src/price.ts': 'export const price = (n: number) => `$${n}`;',
  'src/db/schema.ts': "import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const orders = pgTable('orders', { id: text('id') });",
  'db/migrations/0001.sql': 'create table orders (id text);', 'src/auth/session.ts': 'export const session = 1;',
  'src/orders.test.ts': "import { save } from './orders';\nsave();", 'src/notices.ts': "export const paid = 'You were paid';", 'public/logo.png': 'x',
};
// A folder that the screens and the server both use, and that says nothing about itself.
const DESIGNS = Object.fromEntries(['a', 'b', 'c'].map((n) => [`src/designs/${n}.ts`, `export const ${n} = { name: '${n}' };`]));
const USES = "import { a } from './designs/a';\nimport { b } from './designs/b';\nimport { c } from './designs/c';\nexport const list = [a, b, c];";
const BOTH = { ...SHOP, ...DESIGNS, 'src/show.tsx': `${USES}\nexport const Show = () => <p>{list.length}</p>;`, 'src/send.ts': `import fs from 'node:fs';\n${USES}\nfs.writeFileSync('x', '');` };
const make = (files, git = true) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi2-kinds-')));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  if (git) { execFileSync('git', ['init', '-q'], { cwd: d }); execFileSync('git', ['add', '-A'], { cwd: d }); }
  return d;
};
const saved = (d) => path.join(folderOf(d), 'kinds.json');
const read = (d) => JSON.parse(fs.readFileSync(saved(d), 'utf8'));
const kindOf = (d, f) => Object.keys(KINDS).filter((k) => read(d).groups[k].includes(f)).join('+');
const command = (d, ...args) => { const env = { ...process.env }; delete env.ZI_STEPS; return spawnSync(process.execPath, [path.join(SCRIPTS, 'discover.js'), d, ...args], { encoding: 'utf8', env }); };

test('each file goes to the group of what it does', () => {
  const d = make(SHOP);
  assert.deepEqual(sortProject(d).wrong, []);
  const want = {
    'package.json': 'Settings', 'README.md': 'Documents', '.github/workflows/ci.yml': 'Settings', 'scripts/clean.js': 'Settings', 'src/app/page.tsx': 'UI', 'src/app/api/orders/route.ts': 'API',
    'src/app/actions.ts': 'API', 'src/orders.ts': 'Backend', 'src/price.ts': 'UI', 'src/db/schema.ts': 'Database', 'db/migrations/0001.sql': 'Database', 'src/auth/session.ts': 'Security',
    'src/orders.test.ts': 'Tests', 'src/notices.ts': 'Backend', 'public/logo.png': 'UI',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((f) => [f, kindOf(d, f)])), want);
});

test('a project without git is sorted and counted too', () => {
  const d = make(SHOP, false);
  const r = sortProject(d);
  assert.deepEqual([r.wrong, r.sorted], [[], Object.keys(SHOP).length]);
});

test('code of others that was saved in git is left out, and a shortcut too, without stopping', () => {
  const d = make({ ...SHOP, 'node_modules/p/i.js': '1' }, false);
  fs.symlinkSync('src', path.join(d, 'link'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  execFileSync('git', ['add', '-A', '-f'], { cwd: d });
  const r = sortProject(d);
  assert.deepEqual([r.wrong, r.sorted, r.left_out], [[], Object.keys(SHOP).length, 2]);
});

test('the second count catches a lost file, a file in two groups, a file that is gone, and a group that does not exist', () => {
  const d = make(SHOP);
  sortProject(d);
  const good = read(d);
  const broken = (change) => { const x = structuredClone(good); change(x); const f = path.join(folderOf(d), 'broken.json'); fs.writeFileSync(f, JSON.stringify(x)); return checkKinds(d, f).wrong; };
  assert.deepEqual(broken(() => {}), []);
  assert.deepEqual(broken((x) => { x.groups.Backend = x.groups.Backend.filter((f) => f !== 'src/orders.ts'); }), ['src/orders.ts is in no group']);
  assert.deepEqual(broken((x) => { x.groups.UI.push('src/orders.ts'); }), ['src/orders.ts is there 2 times: UI and Backend']);
  assert.deepEqual(broken((x) => { x.groups.UI.push('src/orders.ts', 'src/ghost.ts'); x.groups.Backend = x.groups.Backend.filter((f) => f !== 'src/orders.ts'); }), ['src/ghost.ts is sorted, but it does not exist any more']);
  assert.deepEqual(broken((x) => { x.groups.Magic = []; }), ['there is no group called Magic']);
});

test('what could be in two groups is asked, as one question for the folder, and the answer stays', () => {
  const d = make(BOTH);
  sortProject(d);
  const [q, ...more] = openQuestions(d);
  assert.deepEqual([q.place, q.files.length, q.suggestion, q.or, more.length], ['src/designs/', 3, 'Backend', 'UI', 0]);
  assert.throws(() => answer(d, 'src/designs/', 'UI', ''), /Only the owner answers/);
  assert.throws(() => answer(d, 'src/designs/', 'Pictures', 'x'), /no group called/);
  assert.throws(() => answer(d, 'src/nothing/', 'UI', 'x'), /no file or folder/);
  assert.deepEqual(answer(d, 'src/designs', 'ui', 'they are designs').wrong, []);
  assert.deepEqual([openQuestions(d), kindOf(d, 'src/designs/a.ts')], [[], 'UI']);
  fs.writeFileSync(path.join(d, 'src/designs/d.ts'), 'export const d = 1;');
  sortProject(d); // sorted again, as after a restart
  assert.deepEqual([openQuestions(d), kindOf(d, 'src/designs/b.ts')], [[], 'UI']);
  answer(d, 'src/price.ts', 'Backend', 'move it');
  assert.equal(kindOf(d, 'src/price.ts'), 'Backend');
});

test('the command stops after this step until the owner has answered and said yes, and the dashboard shows the same numbers', () => {
  const d = make(BOTH);
  const first = command(d, '--start', 'existing', '--said', 'yes');
  assert.match(first.stdout, /STEP: SORT THE FILES[\s\S]*src\/designs\/ \(3 files\): Backend \(suggested\) or UI\?[\s\S]*STOP here/);
  assert.doesNotMatch(first.stdout, /AGENTS|ASK THE OWNER now/);
  assert.match(command(d, '--yes', 'kinds', '--said', 'yes').stderr, /1 questions are still open/);
  answer(d, 'src/designs/', 'UI', 'designs');
  assert.match(command(d).stdout, /may the next step start\?/);
  assert.match(command(d, '--yes', 'kinds').stderr, /Only the owner says yes/);
  const data = JSON.parse(fs.readFileSync(path.join(folderOf(d), 'dashboard.json'), 'utf8'));
  for (const k of Object.keys(KINDS)) assert.equal(data.files.filter((f) => f.kind === k).length, read(d).groups[k].length, k);
  assert.match(command(d, '--yes', 'kinds', '--said', 'yes, go on').stdout, /ASK THE OWNER now/);
  assert.match(command(d).stdout, /ASK THE OWNER now/); // the yes is kept
});
