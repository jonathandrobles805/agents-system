// Step 1: every file in one group, or openly on "not sure". Run: node --test tools/regression-2/kinds.test.js
import test from 'node:test';
import '../regression/zi_home.js';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answer, KINDS, openQuestions, sortProject } from '../../zi-platform-2/scripts/kinds.js';
import { addAnswers, makeLists, mustAsk, openLists, outline, readingPlan } from '../../zi-platform-2/scripts/kinds_reading.js';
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
  'src/pay.ts': "import Stripe from 'stripe';\nexport const pay = new Stripe('');", 'src/jobs.ts': 'export const every = 5;', 'lang/es.json': '{"hi":"hola"}',
};
// A folder that says nothing about itself.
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
const kindOf = (d, f) => [...Object.keys(KINDS).filter((k) => read(d).groups[k].includes(f)), ...(read(d).not_sure[f] ? ['Not sure'] : [])].join('+');
const command = (d, ...args) => { const env = { ...process.env }; delete env.ZI_STEPS; return spawnSync(process.execPath, [path.join(SCRIPTS, 'discover.js'), d, ...args], { encoding: 'utf8', env }); };

test('each file goes to the group of what it does', () => {
  const d = make(SHOP);
  assert.deepEqual(sortProject(d).wrong, []);
  const want = {
    'package.json': 'Settings', 'README.md': 'Documents', '.github/workflows/ci.yml': 'Settings', 'scripts/clean.js': 'Settings', 'src/app/page.tsx': 'UI', 'src/app/api/orders/route.ts': 'API',
    'src/app/actions.ts': 'API', 'src/orders.ts': 'Backend', 'src/price.ts': 'Not sure', 'src/db/schema.ts': 'Database', 'db/migrations/0001.sql': 'Database', 'src/auth/session.ts': 'Security',
    'src/orders.test.ts': 'Tests', 'src/notices.ts': 'Not sure', 'public/logo.png': 'Content',
    'src/pay.ts': 'Outside services', 'src/jobs.ts': 'Jobs', 'lang/es.json': 'Content',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((f) => [f, kindOf(d, f)])), want);
});

test('a project without git is sorted and counted too', () => {
  const d = make(SHOP, false);
  const r = sortProject(d);
  assert.deepEqual([r.wrong, r.sorted + r.not_sure], [[], Object.keys(SHOP).length]);
});

test('code of others that was saved in git is left out, and a shortcut too, without stopping', () => {
  const d = make({ ...SHOP, 'node_modules/p/i.js': '1' }, false);
  fs.symlinkSync('src', path.join(d, 'link'));
  execFileSync('git', ['init', '-q'], { cwd: d });
  execFileSync('git', ['add', '-A', '-f'], { cwd: d });
  const r = sortProject(d);
  assert.deepEqual([r.wrong, r.sorted + r.not_sure, r.left_out], [[], Object.keys(SHOP).length, 2]);
});

test('the second count catches a lost file, a file in two groups, a file that is gone, and a group that does not exist', () => {
  const d = make(SHOP);
  sortProject(d);
  const good = read(d);
  const broken = (change) => { const x = structuredClone(good); change(x); const f = path.join(folderOf(d), 'broken.json'); fs.writeFileSync(f, JSON.stringify(x)); return checkKinds(d, f).wrong; };
  assert.deepEqual(broken(() => {}), []);
  assert.deepEqual(broken((x) => { x.groups.Backend = x.groups.Backend.filter((f) => f !== 'src/orders.ts'); }), ['src/orders.ts is missing']);
  assert.deepEqual(broken((x) => { x.groups.UI.push('src/orders.ts'); }), ['src/orders.ts is there 2 times: UI and Backend']);
  assert.deepEqual(broken((x) => { x.groups.UI.push('src/orders.ts', 'src/ghost.ts'); x.groups.Backend = x.groups.Backend.filter((f) => f !== 'src/orders.ts'); }), ['src/ghost.ts is sorted, but it does not exist any more']);
  assert.deepEqual(broken((x) => { delete x.not_sure['src/price.ts']; }), ['src/price.ts is missing']);
  assert.deepEqual(broken((x) => { x.not_sure['src/orders.ts'] = {}; }), ['src/orders.ts is there 2 times: Backend and not sure']);
  assert.deepEqual(broken((x) => { x.groups.Magic = []; }), ['there is no group called Magic']);
});

test('the same signs work in other languages, and code without a sign is never put in Backend in silence', () => {
  const d = make({
    'app/Models/Order.php': '<?php\nclass Order extends Model { }', 'app/Http/Controllers/OrderController.php': '<?php\nclass OrderController { }', 'app/Support/Thing.php': '<?php\nclass Thing { }',
    'src/order.rs': '#[derive(Queryable, Debug)]\npub struct Order { id: i32 }', 'src/thing.rs': 'pub fn thing() -> i32 { 1 }', 'app/jobs/remind_job.rb': 'class RemindJob < ApplicationJob\nend',
    'lib/thing.ex': 'defmodule Thing do\nend', 'Views/Home.xaml': '<Page/>', 'Views/Home.xaml.cs': 'public partial class Home : ContentPage { }', 'pay/client.py': 'import requests\ndef pay():\n    requests.post("https://api.paycompany.com/v1")',
  });
  assert.deepEqual(sortProject(d).wrong, []);
  const want = {
    'app/Models/Order.php': 'Database', 'app/Http/Controllers/OrderController.php': 'API', 'app/Support/Thing.php': 'Not sure', 'src/order.rs': 'Database', 'src/thing.rs': 'Not sure',
    'app/jobs/remind_job.rb': 'Jobs', 'lib/thing.ex': 'Not sure', 'Views/Home.xaml': 'UI', 'Views/Home.xaml.cs': 'UI', 'pay/client.py': 'Outside services',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((f) => [f, kindOf(d, f)])), want);
});

const lone = (d) => Object.keys(read(d).not_sure).sort();
const writeAnswers = (l, change = (x) => x) => fs.writeFileSync(l.answers, JSON.stringify(change(Object.fromEntries(JSON.parse(fs.readFileSync(l.list, 'utf8')).map((x) => [x.number, x.file.includes('designs') ? { group: 'Content', purpose: 'holds a ready-made design' } : { group: 'not sure', maybe: 'UI', purpose: 'it could be two things' }])))));

test('the AI reads only after a yes, a bad answer is refused whole, and what it cannot tell stays on not sure', () => {
  const d = make(BOTH);
  sortProject(d);
  assert.deepEqual(lone(d), ['src/designs/a.ts', 'src/designs/b.ts', 'src/designs/c.ts', 'src/notices.ts', 'src/price.ts', 'src/send.ts']);
  assert.throws(() => makeLists(d, true, ''), /Only the owner decides/);
  assert.deepEqual([openLists(d).length, mustAsk(d), readingPlan(d).files.length], [0, true, 6]);
  const [l] = makeLists(d, true, 'yes');
  assert.equal(mustAsk(d), false);
  assert.throws(() => addAnswers(d, 1), /are not there/);
  for (const [change, error] of [[(x) => { delete x[1]; return x; }, /number 1 has no answer/], [(x) => ({ ...x, 1: { group: 'Magic', purpose: 'something' } }), /no group "Magic"/], [(x) => ({ ...x, 1: { group: 'UI', purpose: '' } }), /purpose is missing/], [(x) => ({ ...x, 99: { group: 'UI', purpose: 'something' } }), /99 is not on the list/]]) {
    writeAnswers(l, change);
    assert.throws(() => addAnswers(d, 1), error);
    assert.deepEqual([lone(d).length, openLists(d).length], [6, 1]); // nothing was kept, and the list is still open
  }
  writeAnswers(l);
  assert.deepEqual(addAnswers(d, 1).wrong, []);
  sortProject(d); // sorted again, as after a restart
  assert.deepEqual([kindOf(d, 'src/designs/a.ts'), lone(d), openLists(d).length, mustAsk(d)], ['Content', ['src/notices.ts', 'src/price.ts', 'src/send.ts'], 0, false]);
  fs.writeFileSync(path.join(d, 'src/extra.ts'), 'export const extra = 1;');
  sortProject(d);
  assert.deepEqual([mustAsk(d), readingPlan(d).files.map((x) => x.file)], [true, ['src/extra.ts']]); // only the new file is asked for
});

test('no key or password goes into an outline, and a file that is not text gets none', () => {
  const d = make({ 'a.ts': "export const password = 'hunter2';\nexport const other = 'sk4f8a7d6e5c4b3a2f1e0d9c8b7a6f';", 'b.bin': 'x\0y' });
  assert.doesNotMatch(outline(d, 'a.ts'), /hunter2|sk4f8a7/);
  assert.equal(outline(d, 'b.bin'), null);
});

test('the owner decides a whole folder with one answer, it stays, and it wins over the AI', () => {
  const d = make(BOTH);
  sortProject(d);
  const q = openQuestions(d)[0];
  assert.deepEqual([q.place, q.files.length], ['src/designs/', 3]);
  assert.throws(() => answer(d, 'src/designs/', 'UI', ''), /Only the owner answers/);
  assert.throws(() => answer(d, 'src/designs/', 'Pictures', 'x'), /no group called/);
  assert.throws(() => answer(d, 'src/nothing/', 'UI', 'x'), /no file or folder/);
  assert.deepEqual(answer(d, 'src/designs', 'outside SERVICES', 'x').wrong, []);
  assert.equal(kindOf(d, 'src/designs/a.ts'), 'Outside services');
  assert.deepEqual(answer(d, 'src/designs', 'ui', 'I changed my mind').wrong, []);
  const [l] = makeLists(d, true, 'yes');
  writeAnswers(l);
  addAnswers(d, 1);
  assert.equal(kindOf(d, 'src/designs/b.ts'), 'UI');
  answer(d, 'src/orders.ts', 'Database', 'move it');
  assert.equal(kindOf(d, 'src/orders.ts'), 'Database');
});

test('the command stops until the owner has answered and said yes, also when files stay on not sure, and the dashboard shows the same numbers', () => {
  const d = make(BOTH);
  const first = command(d, '--start', 'existing', '--said', 'yes');
  assert.match(first.stdout, /STEP: SORT THE FILES[\s\S]*Not sure: 6 files[\s\S]*may the AI read the 6 files[\s\S]*tokens[\s\S]*STOP here/);
  assert.doesNotMatch(first.stdout, /AGENTS|ASK THE OWNER now/);
  assert.match(command(d, '--yes', 'kinds', '--said', 'yes').stderr, /not sure come first/);
  makeLists(d, false, 'no');
  assert.match(command(d).stdout, /What is still not sure[\s\S]*may the next step start\?/);
  assert.match(command(d, '--yes', 'kinds').stderr, /Only the owner says yes/);
  const data = JSON.parse(fs.readFileSync(path.join(folderOf(d), 'dashboard.json'), 'utf8'));
  for (const k of Object.keys(KINDS)) assert.equal(data.files.filter((f) => f.kind === k).length, read(d).groups[k].length, k);
  assert.equal(data.files.filter((f) => f.kind === 'Not sure').length, 6);
  // The links are the next step: they come first, and stop too.
  for (const r of [command(d, '--yes', 'kinds', '--said', 'yes, go on'), command(d)]) { assert.match(r.stdout, /STEP: FIND THE LINKS/); assert.doesNotMatch(r.stdout, /ASK THE OWNER now/); }
  // Then the features, which need plain names before the owner sees them (features.test.js goes on from there).
  for (const r of [command(d, '--yes', 'links', '--said', 'yes, go on'), command(d)]) { assert.match(r.stdout, /STEP: GROUP BY FEATURE/); assert.doesNotMatch(r.stdout, /ASK THE OWNER now/); }
});

test('after a yes for the AI, the command gives the lists again until their answers are kept', () => {
  const d = make(BOTH);
  command(d, '--start', 'existing', '--said', 'yes');
  makeLists(d, true, 'yes');
  assert.match(command(d).stdout, /1 list is open[\s\S]*purpose-reader\.md/);
  assert.match(command(d, '--yes', 'kinds', '--said', 'yes').stderr, /not sure come first/);
  writeAnswers(openLists(d)[0]);
  addAnswers(d, 1);
  assert.match(command(d).stdout, /may the next step start\?/);
});

test('a file that starts with many comments does not hold up the sorting', () => {
  const d = make({ ...SHOP, 'src/app/heavy.ts': `${'/* a */ // b\n'.repeat(60)}export const x = 1;` }), t = Date.now();
  assert.deepEqual(sortProject(d).wrong, []); assert.ok(Date.now() - t < 20_000);
});
