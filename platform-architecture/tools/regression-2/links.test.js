// Step 2: the links between screens, addresses, code and tables, in any language. Run: node --test tools/regression-2/links.test.js
import test from 'node:test';
import '../regression/zi_home.js';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeLinks } from '../../zi-platform-2/scripts/code_links.js';
import { checkLinks } from '../../zi-platform-2/scripts/links_check.js';
import { addAnswers, makeLists, mustAsk, openLists, unclear } from '../../zi-platform-2/scripts/links_reading.js';
import { views } from '../../zi-platform-2/scripts/names.js';
import { folderOf } from '../../zi-platform-2/scripts/store.js';

const SCRIPTS = path.resolve(import.meta.dirname, '../../zi-platform-2/scripts');
const make = (files) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi2-links-')));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  execFileSync('git', ['init', '-q'], { cwd: d }); execFileSync('git', ['add', '-A'], { cwd: d });
  return d;
};
const saved = (d) => path.join(folderOf(d), 'code-links.json');
const has = (list, want) => Boolean(list.find((x) => Object.entries(want).every(([k, v]) => x[k] === v)));
const is = (list, want) => assert.ok(has(list, want), `${JSON.stringify(want)} is not in ${JSON.stringify(list.filter((x) => x.file === want.file), null, 1)}`);
const no = (list, want) => assert.ok(!has(list, want), `${JSON.stringify(want)} must not be a link`);
const run = (files) => { const d = make(files), r = writeLinks(d); assert.deepEqual(r.check.wrong, []); return { d, ...r }; };

const NEXT = {
  'package.json': '{"name":"shop","dependencies":{"next":"1","drizzle-orm":"1"}}',
  'src/db/schema.ts': "import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const orders = pgTable('orders', { id: text('id') });\nexport const buyers = pgTable('buyers', { id: text('id') });",
  'src/db/index.ts': "export * from './schema';",
  'src/app/api/orders/route.ts': "import { orders } from '../../../db';\nimport { db } from '../../../client';\nexport async function GET() { return Response.json(await db.select().from(orders)); }\nexport async function POST() { await db.insert(orders).values({}); return new Response('ok'); }",
  'src/client.ts': 'export const db = {} as any;',
  'src/app/shop/page.tsx': "export default function Page() { return <button onClick={() => fetch('/api/orders', { method: 'POST' })}>Buy</button>; }",
  'src/app/menu.tsx': "export const Menu = () => <a href=\"/shop\">Shop</a>;",
  'src/report.ts': 'export const report = (db: any) => db.query(`select count(*) from orders join buyers on true`);',
};

test('a screen, its address on the server, and the table behind it (TypeScript, through an index file)', () => {
  const r = run(NEXT);
  is(r.calls, { file: 'src/app/shop/page.tsx', to: 'src/app/api/orders/route.ts', name: 'POST /api/orders', line: 1, sure: 'proven' });
  is(r.uses, { file: 'src/app/api/orders/route.ts', table: 'orders', does: 'reads and changes it', sure: 'proven' });
  is(r.uses, { file: 'src/report.ts', table: 'buyers', does: 'reads it', sure: 'proven' });
  no(r.calls, { file: 'src/app/menu.tsx' }); // a page is not an address of the server
});

test('words that only look like a link are no link', () => {
  const r = run({ ...NEXT, 'src/words.ts': "// select * from orders\nexport const a = 'Tell us where you come from orders are welcome';\nexport const b = Array.from('orders');\nexport const c = '/api/unknown';\nexport const d = (p: string) => p.startsWith('/api/orders');", 'src/server.test.ts': "app.get('/api/orders', (req, res) => res.end());" });
  no(r.uses, { file: 'src/words.ts' });
  no(r.calls, { file: 'src/words.ts', sure: 'proven' });
  no(r.calls, { file: 'src/server.test.ts' });
});

test('Ruby on Rails: a name for an address, a model for a table, the nearest class first', () => {
  const r = run({
    Gemfile: "gem 'rails'", 'config/routes.rb': "Rails.application.routes.draw do\n  resources :orders, only: [:index, :show] do\n    member do\n      post :pay\n    end\n  end\n  get '/about' => 'pages#about',\n    :as => 'about'\nend",
    'db/schema.rb': 'ActiveRecord::Schema.define do\n  create_table "orders" do |t|\n  end\nend', 'app/models/application_record.rb': 'class ApplicationRecord < ActiveRecord::Base\nend', 'app/models/order.rb': 'class Order < ApplicationRecord\n  def self.late\n    where(late: true)\n  end\nend',
    'app/models/old/order.rb': 'module Old\n  class Order\n  end\nend', 'app/controllers/orders_controller.rb': 'class OrdersController < ApplicationController\n  def index\n    @orders = Order.late\n  end\n  def show\n  end\n  def pay\n  end\nend',
    'app/controllers/pages_controller.rb': 'class PagesController < ApplicationController\n  def about\n  end\nend', 'app/controllers/application_controller.rb': 'class ApplicationController < ActionController::Base\nend',
    'app/views/orders/index.html.erb': '<%= link_to "Pay", pay_order_path(o) %>\n<%= link_to "About", about_path %>', 'app/services/feed.rb': 'class Feed\n  def go\n    save(order_url: 1)\n  end\nend',
  });
  is(r.uses, { file: 'app/controllers/orders_controller.rb', table: 'orders', does: 'reads it', sure: 'proven' });
  is(r.files, { file: 'app/controllers/orders_controller.rb', to: 'app/models/order.rb', sure: 'proven' });
  is(r.files, { file: 'app/controllers/orders_controller.rb', to: 'app/views/orders/index.html.erb' });
  is(r.calls, { file: 'app/views/orders/index.html.erb', to: 'app/controllers/orders_controller.rb', name: 'POST /orders/:id/pay' });
  is(r.calls, { file: 'app/views/orders/index.html.erb', to: 'app/controllers/pages_controller.rb', name: 'GET /about' });
  no(r.calls, { file: 'app/services/feed.rb' });
});

test('PHP with Laravel: groups of addresses, a model, a page', () => {
  const r = run({
    'composer.json': '{"autoload":{"psr-4":{"App\\\\":"app/"}}}', 'routes/web.php': "<?php\nuse App\\Http\\Controllers\\OrderController;\nuse Illuminate\\Support\\Facades\\Route;\nRoute::prefix('shop')->name('shop.')->group(function () {\n    Route::get('/orders/{id}', [OrderController::class, 'show'])->name('order');\n});",
    'app/Http/Controllers/OrderController.php': "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Models\\Order;\nclass OrderController {\n    public function show($id) {\n        $o = Order::query()->findOrFail($id);\n        return view('orders.show', ['o' => $o]);\n    }\n}",
    'app/Models/Order.php': "<?php\nnamespace App\\Models;\nuse Illuminate\\Database\\Eloquent\\Model;\nclass Order extends Model {}", 'resources/views/orders/show.blade.php': "<a href=\"{{ route('shop.order', 1) }}\">Again</a>",
    'database/migrations/2020_01_01_000000_create_orders.php': "<?php\nreturn new class {\n    public function up() { Schema::create('orders', function ($t) {}); }\n    public function down() { Schema::dropIfExists('orders'); }\n};",
  });
  is(r.addresses, { name: 'GET /shop/orders/{id}', file: 'app/Http/Controllers/OrderController.php', line: 5 });
  is(r.uses, { file: 'app/Http/Controllers/OrderController.php', table: 'orders', does: 'reads it', sure: 'proven' });
  is(r.files, { file: 'app/Http/Controllers/OrderController.php', to: 'resources/views/orders/show.blade.php' });
  is(r.calls, { file: 'resources/views/orders/show.blade.php', to: 'app/Http/Controllers/OrderController.php', sure: 'proven' });
});

test('Go: packages, a server address, SQL', () => {
  const r = run({
    'go.mod': 'module example.com/shop\n', 'main.go': 'package main\n\nimport (\n\t"net/http"\n\n\t"example.com/shop/store"\n)\n\nfunc main() {\n\thttp.HandleFunc("GET /orders", listOrders)\n\tstore.Open()\n}', 'orders.go': 'package main\n\nimport "net/http"\n\nfunc listOrders(w http.ResponseWriter, r *http.Request) {}\n',
    'store/store.go': 'package store\n\nfunc Open() {\n\tdb.Query("SELECT id FROM orders WHERE paid")\n}', 'schema.sql': 'CREATE TABLE orders (id int);', 'web/list.js': "fetch('/orders').then(show);",
  });
  is(r.files, { file: 'main.go', to: 'store/store.go', sure: 'proven' });
  is(r.files, { file: 'main.go', to: 'orders.go', sure: 'proven' });
  is(r.addresses, { name: 'GET /orders', file: 'orders.go' });
  is(r.uses, { file: 'store/store.go', table: 'orders', does: 'reads it' });
  is(r.calls, { file: 'web/list.js', to: 'orders.go', sure: 'proven' });
});

test('addresses in a contract file (gRPC) lead to the code that does the work, and a text in SQL can hold signs of a comment', () => {
  const r = run({
    'go.mod': 'module x.y/z\n', 'shop.proto': 'service ShopService {\n  rpc ListOrders(ListOrdersRequest) returns (Orders) {\n    option (google.api.http) = { get: "/api/{parent=buyers/*}/orders" };\n  }\n  rpc ListVisits(ListVisitsRequest) returns (Visits) {\n    option (google.api.http) = { get: "/api/{parent=buyers/*}/visits" };\n  }\n}',
    'api/orders.go': 'package api\n\nfunc (s *Shop) ListOrders(ctx context.Context, req *pb.ListOrdersRequest) (*pb.Orders, error) {\n\treturn s.store.ListOrders(ctx, &Find{})\n}', 'api/visits.go': 'package api\n\nfunc (s *Shop) ListVisits(ctx context.Context, req *pb.ListVisitsRequest) (*pb.Visits, error) {\n\treturn nil, nil\n}',
    'api/door.go': 'package api\n\nfunc (d *Door) ListOrders(ctx context.Context, req *Request[pb.ListOrdersRequest]) (*Response, error) {\n\treturn d.shop.ListOrders(ctx, req.Msg)\n}', 'store/orders.go': 'package store\n\nfunc (s *Store) ListOrders(ctx context.Context, f *Find) error {\n\treturn nil\n}',
    'web/orders.ts': "export const load = (id: string) => fetch(`/api/buyers/${id}/orders`);", 'schema.sql': 'CREATE TABLE orders (id int);\nCREATE TABLE buyers (id int);', 'seed.sql': "INSERT INTO orders VALUES ('it''s -- a /* text');\nINSERT INTO buyers VALUES (1);",
  });
  is(r.addresses, { name: 'ShopService.ListOrders', file: 'api/orders.go', line: 3 });
  is(r.calls, { file: 'web/orders.ts', to: 'api/orders.go', name: 'GET /api/{parent=buyers/*}/orders', sure: 'proven' });
  is(r.uses, { file: 'seed.sql', table: 'buyers', does: 'changes it' });
});

test('C#: classes by their namespace and project, tables of Entity Framework, addresses', () => {
  const r = run({
    'Api/Api.csproj': '<Project><ItemGroup><ProjectReference Include="..\\Core\\Core.csproj" /></ItemGroup></Project>', 'Core/Core.csproj': '<Project></Project>', 'Other/Other.csproj': '<Project></Project>',
    'Core/Order.cs': 'namespace Shop.Core;\n\npublic class Order\n{\n    public int Id { get; set; }\n}', 'Other/Order.cs': 'namespace Shop.Core;\n\npublic class Order { }',
    'Api/ShopContext.cs': 'using Shop.Core;\n\nnamespace Shop.Api;\n\npublic class ShopContext : DbContext\n{\n    public DbSet<Order> Orders { get; set; }\n}',
    'Api/OrderApi.cs': 'using Shop.Core;\n\nnamespace Shop.Api;\n\npublic static class OrderApi\n{\n    public static void Map(WebApplication app)\n    {\n        var api = app.MapGroup("api/orders");\n        api.MapPost("/pay", Pay);\n    }\n    public static void Pay(ShopContext context) { context.Orders.Add(new Order()); }\n}',
    'Api/Client.cs': 'namespace Shop.Api;\n\npublic class Client(HttpClient http)\n{\n    public Task Pay() => http.PostAsync("/api/orders/pay", null);\n}',
  });
  is(r.files, { file: 'Api/OrderApi.cs', to: 'Core/Order.cs', sure: 'proven' });
  no(r.files, { file: 'Api/OrderApi.cs', to: 'Other/Order.cs' });
  is(r.uses, { file: 'Api/OrderApi.cs', table: 'Orders', does: 'changes it' });
  is(r.calls, { file: 'Api/Client.cs', to: 'Api/OrderApi.cs', name: 'POST /api/orders/pay', sure: 'proven' });
});

test('Python with Django: addresses in parts, a model, its steps', () => {
  const r = run({
    'manage.py': 'import django', 'site/urls.py': "from django.urls import include, path\nurlpatterns = [path('shop/', include('shop.urls'))]", 'shop/__init__.py': '', 'shop/urls.py': "from django.urls import path\nfrom shop import views\nurlpatterns = [path('orders/<int:id>/', views.order, name='order')]",
    'shop/views.py': "from django.shortcuts import render\nfrom shop.models import Order\n\ndef order(request, id):\n    return render(request, 'order.html', {'o': Order.objects.get(id=id)})", 'shop/models.py': 'from django.db import models\n\nclass Order(models.Model):\n    paid = models.BooleanField()',
    'templates/order.html': "<a href=\"{% url 'order' 1 %}\">Again</a>", 'shop/migrations/0002_paid.py': "from django.db import migrations\nclass Migration(migrations.Migration):\n    operations = [migrations.AddField(model_name='order', name='paid')]",
  });
  is(r.addresses, { name: 'ANY /shop/orders/<int:id>', file: 'shop/views.py', line: 4 });
  is(r.uses, { file: 'shop/views.py', table: 'Order', does: 'reads it', sure: 'proven' });
  is(r.uses, { file: 'shop/migrations/0002_paid.py', table: 'Order', does: 'sets it up' });
  is(r.calls, { file: 'templates/order.html', to: 'shop/views.py', sure: 'proven' });
  is(r.files, { file: 'shop/views.py', to: 'templates/order.html' });
});

test('Rust: modules, names that are given on, the line of the name in a long list', () => {
  const r = run({ 'Cargo.toml': '[package]\nname = "shop"', 'src/main.rs': 'mod db;\nmod api;\nuse crate::db::{\n    Pool,\n    Order,\n};\nfn main() {}', 'src/db/mod.rs': 'mod order;\npub use self::order::Order;\npub struct Pool;', 'src/db/order.rs': 'pub struct Order;', 'src/api.rs': 'use super::db::Order;\n#[get("/orders")]\npub fn orders() { sqlx::query("DELETE FROM orders"); }', 'migrations/1.sql': 'CREATE TABLE orders (id int);' });
  is(r.files, { file: 'src/main.rs', to: 'src/db/order.rs', line: 5, sure: 'proven' });
  is(r.files, { file: 'src/api.rs', to: 'src/db/order.rs', sure: 'proven' });
  is(r.uses, { file: 'src/api.rs', table: 'orders', does: 'changes it' });
});

test('an address or an action that one part of a screen gives to another part', () => {
  const r = run({ ...NEXT, 'src/app/list/page.tsx': "import { Upload } from './upload';\nexport default function Page() { return <Upload target=\"/api/orders\" save={() => 1} url={`/api/orders`} />; }", 'src/app/list/upload.tsx': "'use client';\nexport function Upload({ url }: { url: string }) { return <button onClick={() => fetch(url, { method: 'POST' })}>Go</button>; }" });
  is(r.calls, { file: 'src/app/list/upload.tsx', to: 'src/app/api/orders/route.ts', sure: 'best guess', handed: true });
});

test('comments and texts are told apart, and no line moves', () => {
  for (const [f, t, inCode, notBare] of [['a.go', 'x := `a\n// no` // yes\ny', 'no', 'no'], ['a.rs', "let c = '\"'; let l: &'a str = \"in\"; // out", 'in', 'in'], ['a.rb', 'x = "a # in" # out', 'in', 'in'], ['a.cs', 'var s = @"a\\"; Foo(); // out', 'Foo', 'a\\'], ['a.php', "<?php $a = 'it'; # out", 'it', 'it']]) {
    const v = views(f, t);
    assert.equal(v.code.length, t.length); assert.equal(v.bare.split('\n').length, t.split('\n').length);
    assert.ok(v.code.includes(inCode), f); assert.ok(!v.bare.includes(`${notBare}"`), f); assert.ok(!/out|yes/.test(v.code), f);
  }
});

const TWO = { 'go.mod': 'module x.y/z\n', 'main.go': 'package main\n\nimport "x.y/z/db"\n\nfunc main() { db.Open() }', 'db/open_a.go': 'package db\n\nfunc Open() {}', 'db/open_b.go': 'package db\n\nfunc Open() {}' };

test('a name that fits two places is not a link: it is not sure, with both places', () => {
  const r = run(TWO);
  no(r.files, { file: 'main.go', to: 'db/open_a.go' }); no(r.files, { file: 'main.go', to: 'db/open_b.go' });
  assert.deepEqual(r.not_sure.map((x) => [x.file, x.line, x.name, x.options.map((o) => o.to)]), [['main.go', 5, 'db.Open', ['db/open_a.go', 'db/open_b.go']]]);
});

test('the second check catches a proof on the wrong line, a line that is not there, a file that is gone and a table that does not exist', () => {
  const { d } = run(NEXT);
  const spoil = (change) => { const r = JSON.parse(fs.readFileSync(saved(d), 'utf8')); change(r); const f = path.join(folderOf(d), 'spoiled.json'); fs.writeFileSync(f, JSON.stringify(r)); return checkLinks(d, f).wrong.join('; '); };
  assert.equal(spoil(() => {}), '');
  assert.match(spoil((r) => { r.calls[0].line = 2; }), /no such line|does not say/);
  assert.match(spoil((r) => { const u = r.uses.find((x) => x.file.endsWith('route.ts')); u.lines = [2]; u.words = { 2: 'orders' }; }), /route\.ts:2: the line does not say orders/);
  assert.match(spoil((r) => { r.calls[0].to = 'src/gone.ts'; }), /src\/gone\.ts does not exist/);
  assert.match(spoil((r) => { r.uses[0].table = 'nothing'; }), /there is no table nothing/);
});

test('the AI may look at what is not sure, only after a yes; a wrong answer is refused, and a changed line is asked again', () => {
  const { d } = run(TWO);
  assert.ok(mustAsk(d));
  assert.throws(() => makeLists(d, true, ''), /Only the owner decides/);
  const [list] = makeLists(d, true, 'yes please');
  assert.equal(mustAsk(d), false);
  const say = (a) => { fs.writeFileSync(list.answers, JSON.stringify(a)); return () => addAnswers(d, 1); };
  assert.throws(say({}), /number 1 has no answer/);
  assert.throws(say({ 1: { link: 3, why: 'it is the third one' } }), /"3" is not one of the answers/);
  assert.throws(say({ 1: { link: 2 } }), /the reason is missing/);
  say({ 1: { link: 2, why: 'the build uses this one' } })();
  assert.deepEqual(openLists(d), []);
  const r = writeLinks(d);
  is(r.files, { file: 'main.go', to: 'db/open_b.go', line: 5, sure: 'read by the AI', how: 'the build uses this one' });
  assert.deepEqual([r.not_sure, r.check.wrong], [[], []]);
  fs.writeFileSync(path.join(d, 'main.go'), TWO['main.go'].replace('{ db.Open() }', '{ go db.Open() }'));
  writeLinks(d);
  assert.equal(unclear(d).length, 1); assert.ok(mustAsk(d));
});

test('the step stands after the sorting, shows what was found, and waits for a yes; the project is not touched', () => {
  const d = make(NEXT), env = { ...process.env }; delete env.ZI_STEPS;
  const command = (...a) => spawnSync(process.execPath, [path.join(SCRIPTS, 'discover.js'), d, ...a], { encoding: 'utf8', env });
  const print = () => { const h = crypto.createHash('sha256'); for (const f of fs.readdirSync(d, { recursive: true }).sort()) if (!f.startsWith('.git') && fs.statSync(path.join(d, f)).isFile()) h.update(f).update(fs.readFileSync(path.join(d, f))); return h.digest('hex'); };
  const before = print();
  command('--start', 'existing', '--said', 'yes');
  assert.match(command('--yes', 'links', '--said', 'yes').stderr, /links are not found yet/);
  spawnSync(process.execPath, [path.join(SCRIPTS, 'kinds_reading.js'), d, '--no', '--said', 'no'], { encoding: 'utf8', env });
  const two = command('--yes', 'kinds', '--said', 'yes, go on');
  assert.equal(two.status, 0, two.stderr);
  assert.match(two.stdout, /STEP: FIND THE LINKS/); assert.match(two.stdout, /2 tables in the database/);
  assert.match(two.stdout, /src\/app\/shop\/page\.tsx \(line 1\) calls POST \/api\/orders.*the table orders/); assert.match(two.stdout, /only while the app runs/); assert.match(two.stdout, /STOP here/);
  assert.doesNotMatch(two.stdout, /ASK THE OWNER now/);
  const shown = JSON.parse(fs.readFileSync(path.join(folderOf(d), 'dashboard.json'), 'utf8'));
  assert.equal(shown.tables.length, 2); assert.ok(shown.calls.length); assert.ok(Array.isArray(shown.links_open));
  assert.match(command('--yes', 'links').stderr, /Only the owner says yes/);
  assert.doesNotMatch(command('--yes', 'links', '--said', 'yes').stdout, /STEP: FIND THE LINKS/);
  assert.equal(print(), before);
});
