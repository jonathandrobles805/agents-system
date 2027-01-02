// Step 4: the drawings, C4 and UML, in any language. Run: node --test tools/regression-2/diagrams.test.js
import test from 'node:test';
import '../regression/zi_home.js';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeLinks } from '../../zi-platform-2/scripts/code_links.js';
import { takeWords, writeDiagrams } from '../../zi-platform-2/scripts/diagrams.js';
import { checkDiagrams } from '../../zi-platform-2/scripts/diagrams_check.js';
import { takeList, writeFeatures } from '../../zi-platform-2/scripts/features.js';
import { folderOf } from '../../zi-platform-2/scripts/store.js';

const SCRIPTS = path.resolve(import.meta.dirname, '../../zi-platform-2/scripts');
const make = (files) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi2-drawings-')));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  execFileSync('git', ['init', '-q'], { cwd: d }); execFileSync('git', ['add', '-A'], { cwd: d }); return d;
};
const SHOP = {
  'package.json': '{"name":"shop","dependencies":{"next":"1","react":"1","drizzle-orm":"1","pg":"1","stripe":"1"}}',
  'src/db/schema.ts': "import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const shops = pgTable('shops', { id: text('id') });\nexport const orders = pgTable('orders', {\n  id: text('id'),\n  shopId: text('shop_id').references(() => shops.id),\n  noteId: text('note_id'),\n});\nexport const notes = pgTable('notes', { id: text('id') });",
  'src/orders/rules.ts': "import Stripe from 'stripe';\nimport { orders } from '../db/schema';\nexport async function buyThing(db: any) {\n  await db.insert(orders).values({ id: '1' });\n  return new Stripe('x');\n}\nexport function helperOnly() {\n  return 1;\n}",
  'src/app/api/orders/route.ts': "import { buyThing } from '../../../orders/rules';\nexport async function POST() {\n  await buyThing({});\n  return new Response('ok');\n}",
  'src/app/shop/page.tsx': "import Link from 'next/link';\nexport default function Shop() {\n  return <Link href=\"/orders\">buy</Link>;\n}",
  'src/app/orders/page.tsx': "export default function Orders() {\n  return <button onClick={() => fetch('/api/orders', { method: 'POST' })}>buy</button>;\n}",
};
const drawn = (files = SHOP) => { const d = make(files); writeLinks(d); writeFeatures(d); return [d, writeDiagrams(d)]; };

test('C4: the parts that run, the database by its name, the service of another company, and every file in one piece', () => {
  const [, r] = drawn(), part = (id) => r.c4.parts.find((p) => p.id === id);
  assert.deepEqual(r.check.wrong, []); assert.deepEqual(r.c4.parts.map((p) => p.id), ['ui', 'server', 'database']); assert.equal(part('database').tech, 'PostgreSQL'); assert.equal(part('ui').tech, 'Next.js');
  assert.deepEqual(r.c4.services.map((s) => [s.name, s.file]), [['Stripe', 'src/orders/rules.ts']]); const arrow = (a, b) => r.c4.links.find((l) => l.from === a && l.to === b);
  assert.ok(arrow('ui', 'server')); assert.equal(arrow('server', 'database').what, 'reads and changes'); assert.ok(arrow('server', 'service:Stripe')); assert.ok(!arrow('database', 'server'));
  assert.deepEqual(r.c4.inside.server.boxes.flatMap((b) => b.files).sort(), part('server').files); assert.deepEqual(r.c4.code['src/orders/rules.ts'].map(([n, l]) => [n, l]), [['buyThing', 3], ['helperOnly', 7]]);
});

test('UML: the steps go from the person to the table and to the service, each with its line', () => {
  const [, r] = drawn(), s = Object.values(r.uml.steps).find((x) => x.steps.some((y) => y.fn === 'buyThing')), say = s.steps.map((x) => `${x.to}: ${x.say}`);
  assert.ok(say.includes('Database: changes orders'), say.join()); assert.ok(!say.some((x) => /helper only/.test(x))); assert.equal(s.lanes[0], 'People');
  const db = s.steps.find((x) => x.to === 'Database'); assert.deepEqual([db.file, db.line], ['src/orders/rules.ts', 4]);
});

test('a page that links to a page proves a part of a flow; the AI may order the features, not invent or forget one', () => {
  const d = make(SHOP), f = writeFeatures(d), way = (n) => f.ways.find((w) => w.file.includes(n)).id, file = path.join(d, '..', `${path.basename(d)}.json`), write = (x) => fs.writeFileSync(file, JSON.stringify(x));
  write({ features: [{ name: 'Look at the shop', who: 'Customers', ways: [way('shop/page')] }, { name: 'Buy something', who: 'Customers', ways: f.ways.filter((w) => !w.file.includes('shop/page')).map((w) => w.id) }] }); takeList(d, file); writeFeatures(d); writeDiagrams(d);
  const flow = (steps) => ({ flows: [{ who: 'Customers', steps }] });
  for (const [steps, why] of [[['Look at the shop'], /"Buy something" is missing/], [['Look at the shop', 'Buy something', 'Fly to the moon'], /is no feature of theirs/], [['Look at the shop', 'Buy something', 'Buy something'], /stands there 2 times/], [['Look at the shop', { choose: [{ when: 'x', then: ['Buy something'] }] }], /a choice needs two ways/]]) { write(flow(steps)); assert.throws(() => takeWords(d, file), why); }
  write({ functions: { notThere: 'Does it' } }); assert.throws(() => takeWords(d, file), /there is no function notThere/);
  write({ ...flow(['Look at the shop', 'Buy something']), functions: { buyThing: 'Keeps the order' }, parts: { 'src/orders': 'Orders' } }); takeWords(d, file); const r = writeDiagrams(d);
  assert.deepEqual(r.check.wrong, []); const l = r.uml.flows[0].links[0]; assert.deepEqual([l.from, l.to, l.sure, l.file, l.line], ['Look at the shop', 'Buy something', 'proven', 'src/app/shop/page.tsx', 3]);
  assert.ok(r.uml.steps['Buy something'].steps.some((s) => s.say === 'Keeps the order')); assert.ok(Object.values(r.c4.inside).some((c) => c.boxes.some((b) => b.name === 'Orders')));
});

test('tables: what the code says is proven, the name of a column is only a guess, and two columns together are one link', () => {
  const links = (files) => drawn(files)[1].uml.tables.links.map((l) => `${l.from}.${l.column} > ${l.to} ${l.sure}`).sort();
  assert.deepEqual(links(SHOP), ['orders.note_id > notes best guess', 'orders.shop_id > shops proven']);
  const sql = { 'db/1.sql': 'CREATE TABLE shops (id int);\nCREATE TABLE orders (id int, shop_id int REFERENCES shops(id));\nCREATE TABLE lines (id int, shop_id int, order_id int,\n  FOREIGN KEY (shop_id, order_id) REFERENCES orders (shop_id, id));', 'main.py': 'print(1)' };
  assert.deepEqual(links(sql), ['lines.order_id > orders proven', 'orders.shop_id > shops proven']);
  const rails = { Gemfile: "gem 'rails'", 'db/schema.rb': 'ActiveRecord::Schema.define do\n  create_table "shops" do |t|\n    t.string "name"\n  end\n  create_table "orders" do |t|\n    t.integer "buyer_id"\n  end\nend', 'app/models/application_record.rb': 'class ApplicationRecord < ActiveRecord::Base\nend', 'app/models/shop.rb': 'class Shop < ApplicationRecord\nend', 'app/models/order.rb': 'class Order < ApplicationRecord\n  belongs_to :buyer, class_name: "Shop"\nend' };
  assert.deepEqual(links(rails), ['orders.buyer_id > shops proven']);
  const django = { 'manage.py': 'import django', 'shop/models.py': "from django.db import models\n\n\nclass Shop(models.Model):\n    name = models.CharField(max_length=5)\n\n\nclass Order(models.Model):\n    shop = models.ForeignKey(Shop, on_delete=models.CASCADE)\n" };
  assert.deepEqual(links(django), ['Order.shop > Shop proven']);
  const laravel = { 'composer.json': '{}', artisan: 'x', 'database/migrations/2020_create.php': "<?php\nreturn new class extends Migration {\n  public function up() {\n    Schema::create('shops', function (Blueprint $table) {\n      $table->id();\n    });\n    Schema::create('orders', function (Blueprint $table) {\n      $table->foreignId('shop_id')->constrained();\n    });\n  }\n};" };
  assert.deepEqual(links(laravel), ['orders.shop_id > shops proven']);
});

test('the second check finds what is wrong in the drawings', () => {
  const [d] = drawn(), file = path.join(folderOf(d), 'diagrams.json'), good = fs.readFileSync(file, 'utf8'), bad = (f) => { const x = JSON.parse(good); f(x); fs.writeFileSync(file, JSON.stringify(x)); return checkDiagrams(d, file).wrong.join('; '); };
  assert.match(bad((x) => { x.c4.parts[0].files.pop(); }), /differ/); assert.match(bad((x) => { x.c4.links.push({ ...x.c4.links[0], to: 'moon' }); }), /joins nothing/); assert.match(bad((x) => { x.c4.services[0].line = 2; }), /does not say stripe/i);
  assert.match(bad((x) => { x.uml.tables.tables.pop(); }), /is not drawn/); assert.match(bad((x) => { x.uml.flows[0].steps = []; }), /0 times in the flows/); assert.match(bad((x) => { Object.values(x.uml.steps)[0].steps[0].line = 999; }), /has no line 999/);
});

test('step 4 stops for the owner, and needs plain words first', { timeout: 120_000 }, () => {
  const d = make(SHOP), env = { ...process.env }; delete env.ZI_STEPS; const run = (s, ...a) => spawnSync(process.execPath, [path.join(SCRIPTS, s), d, ...a], { encoding: 'utf8', env }), work = path.join(folderOf(d), 'work');
  run('discover.js', '--start', 'existing', '--said', 'yes'); run('kinds_reading.js', '--no', '--said', 'no'); run('discover.js', '--yes', 'kinds', '--said', 'yes'); run('discover.js', '--yes', 'links', '--said', 'yes');
  const f = JSON.parse(fs.readFileSync(path.join(folderOf(d), 'features.json'), 'utf8')), mine = path.join(work, 'm.json'); fs.writeFileSync(mine, JSON.stringify({ features: [{ name: 'Buy something', who: 'Customers', ways: f.ways.map((w) => w.id) }] })); run('features.js', 'list', mine);
  const first = run('discover.js', '--yes', 'features', '--said', 'yes'); assert.match(first.stdout, /STEP: DRAW IT[\s\S]*give them plain words yourself/, first.stderr); assert.match(run('discover.js', '--yes', 'drawings', '--said', 'yes').stderr, /no plain words yet/);
  fs.writeFileSync(mine, JSON.stringify({ system: { what: 'A shop' } })); assert.equal(run('diagrams.js', 'take', mine).status, 0); const two = run('discover.js').stdout; assert.match(two, /four drawings, each one separate[\s\S]*STOP here/); assert.match(two, /Stripe/);
  assert.match(run('discover.js', '--yes', 'drawings', '--said', 'yes').stdout, /ASK THE OWNER now/);
});
