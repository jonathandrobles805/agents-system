// Step 3: the files by feature, in any language. Run: node --test tools/regression-2/features.test.js
import test from 'node:test';
import '../regression/zi_home.js';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { draft, takeList, writeFeatures } from '../../zi-platform-2/scripts/features.js';
import { checkFeatures } from '../../zi-platform-2/scripts/features_check.js';
import { folderOf } from '../../zi-platform-2/scripts/store.js';

const SCRIPTS = path.resolve(import.meta.dirname, '../../zi-platform-2/scripts');
const make = (files) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi2-features-')));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  execFileSync('git', ['init', '-q'], { cwd: d }); execFileSync('git', ['add', '-A'], { cwd: d });
  return d;
};
const filesOf = (r, name) => { const f = r.features.find((x) => x.name === name); assert.ok(f, `no feature ${name} in ${r.features.map((x) => x.name)}`); return f.files.map((x) => x.file); };

// One file of rules serves two features: each feature gets only the functions it uses.
const SHOP = {
  'package.json': '{"name":"shop","dependencies":{"next":"1","drizzle-orm":"1"}}',
  'src/db/schema.ts': "import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const orders = pgTable('orders', { id: text('id') });\nexport const team = pgTable('team', { id: text('id') });",
  'src/rules.ts': "import { orders, team } from './db/schema';\nimport { price } from './price';\nimport { invite } from './invite';\nexport async function buy(db: any) {\n  return db.insert(orders).values({ cost: price(1) });\n}\nexport async function addPerson(db: any) {\n  invite();\n  return db.insert(team).values({});\n}",
  'src/price.ts': 'export const price = (n: number) => n * 2;', 'src/invite.ts': 'export function invite() { return 1; }', 'src/price.test.ts': "import { price } from './price';\nprice(1);",
  'src/app/api/orders/route.ts': "import { buy } from '../../../rules';\nexport async function POST() {\n  await buy({});\n  return new Response('ok');\n}",
  'src/app/api/team/route.ts': "import { addPerson } from '../../../rules';\nexport async function POST() {\n  await addPerson({});\n  return new Response('ok');\n}",
  'src/app/orders/page.tsx': "import dynamic from 'next/dynamic';\nconst Late = dynamic(() => import('./late'));\nexport default function Page() {\n  return <div onClick={() => fetch('/api/orders', { method: 'POST' })}><Late /></div>;\n}",
  'src/app/orders/late.tsx': 'export default function Late() { return <p>late</p>; }',
  'src/app/layout.tsx': 'export default function Layout({ children }: any) { return <html>{children}</html>; }',
  'src/lonely.ts': 'export function lonely() { return 1; }', 'public/logo.png': 'x', 'README.md': 'A shop.',
};

test('a feature gets its own functions of a shared file, its late parts, its tests and its table', () => {
  const r = writeFeatures(make(SHOP));
  assert.deepEqual(r.check.wrong, []);
  const orders = filesOf(r, 'Orders'), team = filesOf(r, 'Team');
  for (const f of ['src/app/orders/page.tsx', 'src/app/orders/late.tsx', 'src/app/api/orders/route.ts', 'src/rules.ts', 'src/price.ts', 'src/price.test.ts', 'src/db/schema.ts']) assert.ok(orders.includes(f), f);
  assert.ok(!orders.includes('src/invite.ts')); assert.ok(team.includes('src/invite.ts')); assert.ok(!team.includes('src/price.ts'));
  assert.deepEqual(r.features.find((f) => f.name === 'Orders').tables.map((t) => t.table), ['orders']);
});

test('what no feature leads to is not guessed, and what is for the whole app is told apart', () => {
  const r = writeFeatures(make(SHOP));
  assert.deepEqual(Object.keys(r.not_sure), ['src/lonely.ts']);
  for (const f of ['src/app/layout.tsx', 'public/logo.png', 'README.md', 'package.json']) assert.ok(r.whole.includes(f), f);
});

test('Java: the label above a method belongs to it, and a message finds the class that handles it', () => {
  const r = writeFeatures(make({
    'pom.xml': '<project/>', 'src/main/java/shop/OrderController.java': 'package shop;\n\nimport org.springframework.web.bind.annotation.*;\n\n@RestController\npublic class OrderController {\n  private final OrderStore store;\n\n  @GetMapping("/orders/{id}")\n  public String show(Long id) {\n    return store.findOne(id);\n  }\n\n  @PostMapping("/orders")\n  public void pay() {\n    events.publish(new OrderPaid());\n  }\n}\n',
    'src/main/java/shop/OrderStore.java': 'package shop;\n\npublic class OrderStore {\n  public String findOne(Long id) {\n    return "";\n  }\n}\n', 'src/main/java/shop/OrderPaid.java': 'package shop;\n\npublic class OrderPaid {\n}\n',
    'src/main/java/shop/Mail.java': 'package shop;\n\npublic class Mail {\n  @EventListener\n  public void on(OrderPaid e) {\n  }\n}\n',
  }));
  const files = filesOf(r, 'Order').map((f) => path.basename(f));
  for (const f of ['OrderController.java', 'OrderStore.java', 'OrderPaid.java', 'Mail.java']) assert.ok(files.includes(f), f);
});

test('Python: code behind __init__.py and import *, and a page with its script', () => {
  const r = writeFeatures(make({
    'manage.py': 'import django', 'shop/urls.py': "from django.urls import path\nfrom shop import views\nurlpatterns = [path('orders/', views.orders, name='orders')]", 'shop/__init__.py': '', 'shop/work/__init__.py': 'from .count import *\nfrom .tell import tell', 'shop/work/count.py': 'def count_all():\n    return 1', 'shop/work/tell.py': 'def tell():\n    return 2',
    'shop/views.py': "from django.shortcuts import render\nfrom shop.work import count_all\n\n\ndef orders(request):\n    return render(request, 'orders.html', {'n': count_all()})", 'templates/orders.html': "<script src=\"{% static 'js/orders.js' %}\"></script>", 'static/js/orders.js': 'run();',
  }));
  const files = filesOf(r, 'Orders'); for (const f of ['shop/views.py', 'shop/work/count.py', 'templates/orders.html', 'static/js/orders.js']) assert.ok(files.includes(f), f);
  assert.ok(!files.includes('shop/work/tell.py'));
});

test('the first proposal is about things, not about what is done with them', () => {
  const w = (id, name) => ({ id, kind: 'address', name, file: `f${id}.ts` });
  assert.deepEqual(draft([w(1, 'GET /api/v1/shops/:id/orders'), w(2, 'POST /api/v1/shops/:id/team'), w(3, 'GET /api/v1/shops/:id/photos'), w(4, 'GET /api/v1/shops/:id/domains'), w(5, 'POST /api/v1/shops/:id/orders/create'), w(6, 'GET /api/v1/shops')]).map((g) => [g.name, g.ways]), [['Orders', [1, 5]], ['Team', [2]], ['Photos', [3]], ['Domains', [4]], ['Shops', [6]]]);
});

test('a list of names is checked: every way in once, no way that does not exist, and a feature can start at a function', () => {
  const d = make(SHOP), r = writeFeatures(d), id = (n) => r.ways.find((w) => w.name === n).id, file = path.join(folderOf(d), 'mine.json');
  const give = (x) => { fs.writeFileSync(file, JSON.stringify(x)); return () => takeList(d, file); };
  const buy = { name: 'Buy something', who: 'Customers', ways: [id('/orders'), id('POST /api/orders')] };
  assert.throws(give({ features: [buy] }), /1 ways are in no feature: \d+ POST \/api\/team/);
  assert.throws(give({ features: [buy, { name: 'x y z', ways: [99] }] }), /there is no way 99/);
  assert.throws(give({ features: [buy], none: [{ way: id('POST /api/team') }] }), /without a reason/);
  assert.throws(give({ features: [buy, { name: 'Invite', ways: [id('POST /api/team')], from: ['src/rules.ts#nothing'] }] }), /there is no nothing in src\/rules\.ts/);
  give({ features: [buy, { name: 'Invite', ways: [id('POST /api/team')], from: ['src/invite.ts#invite'] }] })();
  const two = writeFeatures(d); assert.deepEqual(two.check.wrong, []); assert.equal(two.named, true);
  assert.deepEqual(filesOf(two, 'Invite').sort(), ['src/app/api/team/route.ts', 'src/invite.ts']);
});

test('the second check catches a lost file, a file with two places and a proof that does not hold', () => {
  const d = make(SHOP); writeFeatures(d); const saved = path.join(folderOf(d), 'features.json');
  const spoil = (change) => { const r = JSON.parse(fs.readFileSync(saved, 'utf8')); change(r); const f = path.join(folderOf(d), 'spoiled.json'); fs.writeFileSync(f, JSON.stringify(r)); return checkFeatures(d, f).wrong.join('; '); };
  assert.equal(spoil(() => {}), '');
  assert.match(spoil((r) => { r.whole = r.whole.filter((f) => f !== 'README.md'); }), /README\.md has no place/);
  assert.match(spoil((r) => { r.whole.push('src/rules.ts'); }), /src\/rules\.ts has 2 places/);
  assert.match(spoil((r) => { const x = r.features[0].files.find((y) => y.by?.word); x.by.line = 999; }), /has no line 999/);
});

test('the step stands after the links, asks for plain names first, then shows the owner the list and waits for a yes', () => {
  const d = make(SHOP), env = { ...process.env }; delete env.ZI_STEPS;
  const run = (script, ...a) => spawnSync(process.execPath, [path.join(SCRIPTS, script), d, ...a], { encoding: 'utf8', env });
  run('discover.js', '--start', 'existing', '--said', 'yes'); run('kinds_reading.js', '--no', '--said', 'no'); run('discover.js', '--yes', 'kinds', '--said', 'yes');
  assert.match(run('discover.js', '--yes', 'features', '--said', 'yes').stderr, /no plain names yet/);
  run('links_reading.js', '--no', '--said', 'no');
  const first = run('discover.js', '--yes', 'links', '--said', 'yes'); assert.match(first.stdout, /STEP: GROUP BY FEATURE[\s\S]*give them plain names yourself/, first.stderr); assert.doesNotMatch(first.stdout, /ASK THE OWNER now/);
  const ways = JSON.parse(fs.readFileSync(path.join(folderOf(d), 'features.json'), 'utf8')).ways, file = path.join(folderOf(d), 'work', 'features-mine.json');
  fs.writeFileSync(file, JSON.stringify({ features: [{ name: 'Buy something', who: 'Customers', ways: ways.map((w) => w.id) }] })); assert.equal(run('features.js', 'list', file).status, 0);
  const two = run('discover.js').stdout; assert.match(two, /\[Customers\] Buy something: \d+ files? of its own/); assert.match(two, /STOP here/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(folderOf(d), 'dashboard.json'), 'utf8')).features[0].name, 'Buy something');
  assert.match(run('discover.js', '--yes', 'features', '--said', 'yes').stdout, /ASK THE OWNER now/);
});
