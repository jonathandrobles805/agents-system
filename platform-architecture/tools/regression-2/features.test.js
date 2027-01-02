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
  assert.match(run('discover.js', '--yes', 'features', '--said', 'yes').stdout, /STEP: DRAW IT[\s\S]*give them plain words yourself/); // step 4: diagrams.test.js goes on from there
});

test('the trail does not stop at a page without a name, a list of screens, a contract or a lazy start', () => {
  const r = writeFeatures(make({
    'package.json': '{"name":"x","dependencies":{"next":"1"}}',
    'src/app/pets/page.tsx': "import { Pets } from './Pets';\n\nexport default function () {\n  return <Pets />;\n}", 'src/app/pets/Pets.tsx': "import { AddPet } from './AddPet';\n\nexport function Pets() {\n  return <AddPet />;\n}", 'src/app/pets/AddPet.tsx': 'export function AddPet() { return <b>add</b>; }',
    'pages/api/tags.ts': "import readTags from '../../lib/readTags';\n\nexport default async function tags(req: any, res: any) {\n  res.json(await readTags());\n}", 'lib/readTags.ts': 'export default async function readTags() { return []; }',
  }));
  assert.ok(filesOf(r, 'Pets').includes('src/app/pets/AddPet.tsx')); assert.ok(filesOf(r, 'Tags').includes('lib/readTags.ts')); assert.deepEqual(r.check.wrong, []);
  const v = writeFeatures(make({
    'package.json': '{"name":"x","dependencies":{"vue":"3"}}', 'src/router.js': "import Home from './parts/Home.vue';\nconst Keys = () => import('./parts/Keys.vue');\nexport const routes = [\n  { path: '/home', component: Home },\n  { path: 'keys', component: Keys },\n  { path: 'late', component: () => import('./parts/Late.vue') },\n];",
    'src/parts/Home.vue': '<template><p>home</p></template>', 'src/parts/Keys.vue': '<template><p>keys</p></template>', 'src/parts/Late.vue': '<template><p>late</p></template>',
  }));
  assert.deepEqual(v.ways.filter((w) => w.kind === 'screen').map((w) => path.basename(w.file)).sort(), ['Home.vue', 'Keys.vue', 'Late.vue']);
});

const JAVA = {
  'pom.xml': '<project/>', 'src/main/java/shop/OrderController.java': 'package shop;\n\nimport org.springframework.web.bind.annotation.*;\n\n@Controller\npublic class OrderController {\n  private final OrderStore orderStore;\n\n  @GetMapping("/orders")\n  public String list() {\n    orderStore.findAllOrders();\n    return "orders/orderList";\n  }\n}\n',
  'src/main/java/shop/OrderStore.java': 'package shop;\n\npublic interface OrderStore {\n  String findAllOrders();\n}\n', 'src/main/java/shop/OrderStoreInDb.java': 'package shop;\n\npublic class OrderStoreInDb implements OrderStore {\n  public String findAllOrders() {\n    return Sorter.sortIt();\n  }\n}\n',
  'src/main/java/shop/Sorter.java': 'package shop;\n\npublic class Sorter {\n  public static String sortIt() {\n    return "";\n  }\n}\n', 'src/main/resources/templates/orders/orderList.html': '<p>orders</p>',
};
test('Java: the class that does the work of a contract, and the page with its name as a text', () => {
  const files = filesOf(writeFeatures(make(JAVA)), 'Order').map((f) => path.basename(f));
  for (const f of ['OrderStore.java', 'OrderStoreInDb.java', 'Sorter.java', 'orderList.html']) assert.ok(files.includes(f), f);
});

test('a class that is only built on a contract does not bring its sisters', () => {
  const r = writeFeatures(make({ 'composer.json': '{}', 'src/main/java/shop/A.java': 'package shop;\n', ...JAVA,
    'src/main/java/shop/PayController.java': 'package shop;\n\nimport org.springframework.web.bind.annotation.*;\n\n@RestController\npublic class PayController implements Checked {\n  @GetMapping("/pay")\n  public String pay() {\n    return "";\n  }\n}\n',
    'src/main/java/shop/Checked.java': 'package shop;\n\npublic interface Checked {\n  String pay();\n}\n', 'src/main/java/shop/OtherChecked.java': 'package shop;\n\npublic class OtherChecked implements Checked {\n  public String pay() {\n    return "";\n  }\n}\n' }));
  assert.ok(!filesOf(r, 'Pay').includes('src/main/java/shop/OtherChecked.java'));
});

test('C#: a type after a label, and references that stand in Directory.Build', () => {
  const files = filesOf(writeFeatures(make({
    'Directory.Build.targets': '<Project><ItemGroup><ProjectReference Include="..\\Rules\\*.csproj" /></ItemGroup></Project>', 'Web/Web.csproj': '<Project/>', 'Rules/Rules.csproj': '<Project/>',
    'Web/OrdersController.cs': 'using Shop.Rules;\n\nnamespace Shop.Web\n{\n    [ApiController]\n    [Route("api/orders")]\n    public class OrdersController : ControllerBase\n    {\n        [HttpPost]\n        public IActionResult Create([FromBody] NewOrder order)\n        {\n            return Ok(new OrderRules());\n        }\n    }\n}\n',
    'Web/NewOrder.cs': 'namespace Shop.Web\n{\n    public class NewOrder\n    {\n    }\n}\n', 'Rules/OrderRules.cs': 'namespace Shop.Rules\n{\n    public class OrderRules\n    {\n    }\n}\n',
  })), 'Orders');
  assert.ok(files.includes('Web/NewOrder.cs')); assert.ok(files.includes('Rules/OrderRules.cs'));
});

test('styles: by a class of the page, not by an ordinary word', () => {
  const r = writeFeatures(make({ ...SHOP, 'src/app/orders/page.tsx': SHOP['src/app/orders/page.tsx'].replace('<div ', '<div className="order-card" '), 'src/app/cards.css': '.order-card { color: red; }', 'src/app/words.css': '.onClick { color: red; }\n.method { color: red; }' }));
  const by = r.features.find((f) => f.name === 'Orders').files.find((x) => x.file === 'src/app/cards.css'); assert.equal(by?.by.part, 'style');
  assert.ok(!filesOf(r, 'Orders').includes('src/app/words.css')); assert.deepEqual(r.check.wrong, []);
});

test('often changed together comes from the git history, stays apart, and one big clean-up teaches nothing', () => {
  const d = make({ ...SHOP, 'src/mail.ts': 'export const mail = 1;', 'src/other.ts': 'export const other = 1;' });
  const save = (files, n) => { for (const f of files) fs.appendFileSync(path.join(d, f), `\n// ${n}`); execFileSync('git', ['add', '-A'], { cwd: d }); execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@b.c', 'commit', '-qm', `n${n}`], { cwd: d }); };
  save(['src/lonely.ts'], 0); for (let i = 1; i < 40; i += 1) save(i < 7 ? ['src/app/orders/page.tsx', 'src/mail.ts'] : ['src/other.ts', 'src/lonely.ts'], i);
  const r = writeFeatures(d), f = r.features.find((x) => x.name === 'Orders');
  assert.deepEqual(f.together.map((x) => [x.file, x.times, x.of]), [['src/mail.ts', 7, 7]]); assert.ok(!f.files.some((x) => x.file === 'src/mail.ts')); assert.ok('src/mail.ts' in r.not_sure); assert.deepEqual(r.check.wrong, []);
  const saved = path.join(folderOf(d), 'features.json'), t = JSON.parse(fs.readFileSync(saved, 'utf8')); t.features.find((x) => x.name === 'Orders').together[0].ids = ['abcdef1']; fs.writeFileSync(saved, JSON.stringify(t));
  assert.match(checkFeatures(d, saved).wrong.join(), /no saved change abcdef1/);
  assert.match(writeFeatures(make(SHOP)).history.why, /history|saved changes/);
});
