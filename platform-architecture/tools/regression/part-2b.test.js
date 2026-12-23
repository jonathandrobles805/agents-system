// Part 2, the inventory: what exists, and what nobody has explained. Run: node --test tools/regression/part-2b.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { drawPage } from '../../zi-platform/scripts/picture.js';
import { takeInventory } from '../../zi-platform/scripts/inventory.js';

const inventory = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part2b-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return takeInventory(dir, buildMap(dir));
};
const names = (inv, id) => inv.sections.find((s) => s.id === id).items.map((i) => i.name).sort();
const status = (inv, id) => inv.sections.find((s) => s.id === id).status;

test('what nobody has explained is shown: an unknown package, an unknown file type', () => {
  const inv = inventory({ 'package.json': '{}', 'a.ts': "import 'react';import 'quantum-teapot';import fs from 'fs';", 'b.ts': "import x from 'quantum-teapot/deep';", 'model.zzz': 'x' });
  assert.deepEqual(inv.unexplained.map((u) => [u.what, u.name, u.files]), [['package', 'quantum-teapot', 2], ['file type', '.zzz', 1]]);
});

test('every section says found, not found or could not read; signs without a result are "could not read"', () => {
  const inv = inventory({ 'package.json': '{}', 'a.ts': "import { Pool } from 'pg';" });
  assert.equal(status(inv, 'tables'), 'could not read');
  assert.equal(status(inv, 'payments'), 'not found');
  assert.equal(status(inventory({ 'x.js': '' }), 'tables'), 'not found');
  assert.ok(inv.sections.every((s) => ['found', 'not found', 'could not read'].includes(s.status)));
});

test('tables: migrations are replayed, and not counted beside a schema', () => {
  const sql = { 'db/migrations/1.sql': 'CREATE TABLE users (id int);\nCREATE TABLE "public"."old" (id int);\nCREATE TABLE tmp (id int);', 'db/migrations/2.sql': 'DROP TABLE old;\nALTER TABLE tmp RENAME TO orders;\n-- CREATE TABLE ghost (id int);' };
  assert.deepEqual(names(inventory(sql), 'tables'), ['orders', 'users']);
  assert.deepEqual(names(inventory({ ...sql, 'prisma/schema.prisma': 'model User {\n id Int\n}' }), 'tables'), ['User']);
  assert.deepEqual(names(inventory({ 's.ts': "import { pgTable } from 'drizzle-orm/pg-core';\nexport const a = pgTable('accounts', {});" }), 'tables'), ['accounts']);
});

test('tables: Python models through inheritance, without abstract ones; Java entities', () => {
  const py = { 'core/models.py': 'from django.db import models\nclass Base(models.Model):\n    x = 1\n    class Meta:\n        abstract = True\n', 'shop/models.py': 'from core.models import Base\nclass Order(Base):\n    pass\nclass Vip(\n    Order,\n):\n    pass\nclass Tool:\n    pass\n', 'shop/tests/m.py': 'from core.models import Base\nclass Fake(Base):\n    pass\n' };
  assert.deepEqual(names(inventory(py), 'tables'), ['Order', 'Vip']);
  assert.deepEqual(names(inventory({ 'A.java': '@Entity\n@Table(name = "x")\npublic class Account {}' }), 'tables'), ['Account']);
});

test('APIs: Express, Hono, Next.js, tRPC, GraphQL, Django, Flask, NestJS, Spring', () => {
  const inv = inventory({
    'package.json': '{"dependencies":{"next":"1"}}',
    'e.ts': "import express from 'express';\nconst api = express();\napi.get('/a', h);\n// api.get('/no', h);\nmap.get('/not-this');", 'h.ts': "import { Hono } from 'hono';\nexport const r = new Hono().post('/b', h);",
    'app/api/c/[id]/route.ts': 'export async function GET() {}\nexport const POST = 1;', 't.ts': "import { router, procedure } from '@trpc/server';\nexport const x = router({ list: procedure.input(z).query(() => 1), add: authed\n .mutation(() => 1) });",
    's.graphql': 'type Query {\n  me(id: ID!): User\n  """doc"""\n  shop: Shop!\n}\ntype User {\n  id: ID\n}', 'urls.py': "from django.urls import path\nurlpatterns = [path('d/', v)]", 'f.py': "@bp.route('/e')\ndef e(): pass",
    'n.ts': "import { Controller } from '@nestjs/common';\n@Controller('cats')\nexport class C { @Get(':id') one() {} }", 'S.java': '@RequestMapping("/api")\nclass S {\n  @GetMapping("/f") void f() {}\n  @PostMapping(path = "/g") void g() {}\n}',
  });
  assert.deepEqual(names(inv, 'apis'), ['ANY /d/', 'ANY /e', 'GET /a', 'GET /api/c/[id]', 'GET /api/f', 'GET /cats/:id', 'POST /api/c/[id]', 'POST /api/g', 'POST /b', 'mutation add', 'query list', 'query me', 'query shop']);
});

test('outside addresses, settings, stored data and special powers are found; comments, tests and local ones are not', () => {
  const inv = inventory({
    'a.ts': "const u = 'https://api.stripe.com/v1';\n// https://comment.example.org\nconst l = 'http://localhost:3000';\nprocess.env.API_KEY; import.meta.env.VITE_URL;\nlocalStorage.setItem('a','b');\nchrome.storage.local.get();\nnew WebSocket('wss://live.acme.io');\ncrypto.subtle.encrypt();", 'a.test.ts': "'https://only-in-test.com'", 'b.py': "import os\nos.environ['DB_URL']\nos.getenv('MODE')",
    'manifest.json': '{"manifest_version":3,"permissions":["storage","tabs"],"host_permissions":["https://*/*"]}',
  });
  assert.deepEqual(names(inv, 'addresses'), ['api.stripe.com', 'live.acme.io']);
  assert.deepEqual(names(inv, 'settings'), ['API_KEY', 'DB_URL', 'MODE', 'VITE_URL']);
  assert.ok(names(inv, 'stored_on_device').includes('localStorage'));
  assert.ok(names(inv, 'permissions').includes('storage') && names(inv, 'permissions').includes('https://*/*'));
});

test('every item has a real file and line', () => {
  const files = { 'package.json': '{"scripts":{"dev":"x"}}', 'a.ts': "\nimport 'stripe';\nimport 'ioredis';", 'Dockerfile': 'FROM node', '.github/workflows/ci.yml': 'on: push', 'a.test.ts': '' };
  for (const s of inventory(files).sections) for (const i of s.items) assert.ok(files[i.file] !== undefined && i.line >= 1 && i.line <= files[i.file].split('\n').length, `${s.id} ${i.name} ${i.file}:${i.line}`);
});

// ---------- found by comparing with real counts: Saleor, Flaskbb, Outline, Linkding, django-oscar, Bluesky ----------

test('tables: typed names, join tables, models inside an if, and a long list of decorators', () => {
  const py = { 'm.py': 'import sqlalchemy as sa\nlinks = sa.Table(\n    "user_links",\n    meta,\n)\nclass Group(db.Entity):\n    __tablename__: str = "groups"\nif not ready("x"):\n    class Late(models.Model):\n        a = 1\n', 'g/types.py': 'from other import thing\nclass Shown(Group):\n    pass\n' };
  assert.deepEqual(names(inventory(py), 'tables'), ['Group', 'Late', 'user_links']);
  assert.deepEqual(names(inventory({ 'a.ts': `import { Table } from 'sequelize-typescript';\n@Table({ x: 1 })\n${'@Fix\n'.repeat(400)}export default class Team {}` }), 'tables'), ['Team']);
});

test('APIs: names without a slash, a very large schema, the same name in two files; include() is not an API', () => {
  const big = `type Mutation {\n${Array.from({ length: 300 }, (_, i) => `  """${'x'.repeat(4000)}"""\n  do${i}: Int`).join('\n')}\n}`;
  const inv = inventory({ 'r.ts': "import Router from 'koa-router';\nconst router = new Router();\nrouter.post(\n  \"documents.list\",\n  h\n);\ncache.get('documents.x', 1);", 's.graphql': big, 'x/urls.py': "from django.urls import path, include\nurlpatterns = [path('a', v), path('b/', include('c'))]", 'y/urls.py': "from django.urls import path\nurlpatterns = [path('a', v)]" });
  assert.equal(names(inv, 'apis').filter((n) => n.startsWith('mutation do')).length, 300);
  assert.deepEqual(names(inv, 'apis').filter((n) => !n.startsWith('mutation')), ['ANY /a', 'ANY /a', 'POST documents.list']);
});

test('an address that is only a link to read is marked, and a broken one is not listed', () => {
  const list = inventory({ 'a.ts': "f('https://a...http/x'); f('https://github.com/x/y'); f('https://docs.acme.io'); f('https://api.acme.io/v1');" }).sections.find((s) => s.id === 'addresses').items;
  assert.deepEqual(list.map((i) => [i.name, i.how ?? '']), [['api.acme.io', ''], ['docs.acme.io', 'probably only a link'], ['github.com', 'probably only a link']]);
});

test('GraphQL inputs are not APIs, also with brackets in their notes; a route whose address is made in code is still listed', () => {
  const inv = inventory({ 's.graphql': 'type Mutation {\n  pay(\n    """the id (a number)"""\n    id: ID! = "(x"\n    """more: text"""\n    lines: [Line!]!\n  ): Pay\n  stop: Int @doc(category: "A")\n}', 'r.ts': "import Router from 'koa-router';\nconst router = new Router();\nrouter.get(config.id, start);\nrouter.get(['/x', '/y'], h);", 'x.test.ts': "import 'graphql';" });
  assert.deepEqual(names(inv, 'apis'), ['GET (address made in code: config.id)', 'GET /x', 'mutation pay', 'mutation stop']);
});

test('a sign that is only in a test is no sign', () => {
  assert.equal(status(inventory({ 'x.test.ts': "import 'graphql';import 'pg';" }), 'apis'), 'not found');
});

test('the page shows the inventory, with the unexplained first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-'));
  fs.writeFileSync(path.join(dir, 'a.ts'), "import 'stripe';import 'quantum-teapot';import 'pg';fetch('https://api.x.io/1')");
  const map = buildMap(dir);
  const html = drawPage(map, 'demo', { inventory: takeInventory(dir, map) });
  assert.ok(html.indexOf('quantum-teapot') > 0 && html.indexOf('quantum-teapot') < html.indexOf('stripe'));
  assert.match(html, /could not read/);
  assert.ok(html.includes('api.x.io'));
});

test('Spring: @RequestMapping on a method is an API, on a class it is only the start of the address', () => {
  const inv = inventory({ 'A.java': '@RequestMapping(path = "/users")\npublic class A {\n  @RequestMapping(path = "/login", method = POST)\n  public X a() {}\n  @RequestMapping(value = "/any")\n  X b() {}\n  @GetMapping\n  X c() {}\n}' });
  assert.deepEqual(names(inv, 'apis'), ['ANY /users/any', 'GET /users', 'POST /users/login']);
});

// ---------- found by an independent check of every cell on a real project ----------

test('a permission is only what a manifest asks for; a folder named permissions and a used browser feature are not', () => {
  const inv = inventory({ 'scripts/manifests.mjs': "const deps = { 'lib/permissions': ['lib/core'] };\nnavigator.clipboard.writeText('x');\nchrome.windows.create({});\nchrome.runtime.sendMessage({});", 'wxt.config.ts': "export default { manifest: { permissions: ['storage'], 'host_permissions': ['https://a.io/*'] } };" });
  assert.deepEqual(names(inv, 'permissions'), ['https://a.io/*', 'storage']);
  assert.deepEqual(names(inv, 'powers'), ['chrome.runtime.sendMessage', 'chrome.windows', 'navigator.clipboard']);
});

test('an address with "test" inside it is an address', () => {
  assert.deepEqual(names(inventory({ 'a.ts': "f('https://api.testnet.acme.com', 'https://localhost.run.io', 'http://my.test/x', 'http://a.local:80');" }), 'addresses'), ['api.testnet.acme.com', 'localhost.run.io']);
});

test('a package that is listed but never imported is sorted too, and one named like a part of Node', () => {
  const inv = inventory({ 'package.json': '{\n"dependencies": {"buffer": "6"},\n"devDependencies": {"typescript": "5", "stylelint": "16", "odd-thing": "1", "@playwright/test": "1"}\n}', 'a.ts': "import { Buffer } from 'buffer';" });
  assert.ok(names(inv, 'helpers').includes('buffer'));
  assert.ok(['typescript', 'stylelint'].every((n) => names(inv, 'building').includes(n)));
  assert.deepEqual(inv.unexplained.map((u) => u.name), ['odd-thing']);
  assert.match(inv.sections.find((s) => s.id === 'building').items[0].how, /not imported/);
});

test("the project's own login, payment, checking and server code is found by its names", () => {
  const inv = inventory({ 'safe/unlock.ts': 'export async function unlockSafe() {}\nconst hashPassword = 1;', 'pay/link.ts': 'export const createPaymentLink = () => 1;', 'c.ts': 'export function assertKnownOrigin() {}', 'server.ts': "import http from 'node:http';\nhttp.createServer(h).listen(1);", 'x.test.ts': 'function refundOrder() {}' });
  assert.deepEqual([names(inv, 'login'), names(inv, 'payments'), names(inv, 'checking'), names(inv, 'server')], [['safe/unlock.ts'], ['pay/link.ts'], ['c.ts'], ['createServer']]);
  assert.match(inv.sections.find((s) => s.id === 'login').items[0].how, /unlockSafe, hashPassword/);
  assert.equal(status(inv, 'apis'), 'could not read');
});

test('playwright is for tests, Storybook is for previews, git hooks are automation', () => {
  const inv = inventory({ 'a.test.ts': "import 'playwright';", 'a.stories.ts': "import '@storybook/react';", '.husky/pre-commit': 'x', '.githooks/pre-push': 'x' });
  assert.ok(names(inv, 'testing').includes('playwright'));
  assert.deepEqual(names(inv, 'previews'), ['@storybook/react']);
  assert.deepEqual(names(inv, 'hosting'), ['.githooks/pre-push', '.husky/pre-commit']);
});

test('the page never says that something does not exist', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-'));
  fs.writeFileSync(path.join(dir, 'a.ts'), '');
  const map = buildMap(dir);
  const html = drawPage(map, 'demo', { inventory: takeInventory(dir, map) });
  assert.match(html, /not proof that/i);
  assert.doesNotMatch(html, /Looked for, not found/);
});

test('a server tool that is only listed, never imported, is no sign of an API', () => {
  assert.equal(status(inventory({ 'package.json': '{"devDependencies":{"@graphql-eslint/eslint-plugin":"1"}}', 'a.ts': '' }), 'apis'), 'not found');
});

// ---------- found by a second independent check ----------

test('buffer is seen as imported; signing is not login; PayPage is payment; a hand-made server lists its addresses', () => {
  const inv = inventory({
    'package.json': '{"dependencies":{"buffer":"6"},"devDependencies":{"knip":"4"}}', 'a.ts': "import { Buffer } from 'buffer';",
    's.ts': 'function authorizeSigning() {}\nfunction signLoginMessage() {}', 'in.ts': 'function signInUser() {}\nfunction signin() {}', 'PayPage.tsx': 'export function PayPage() {}\nfunction payload() {}',
    'server.ts': "import http from 'http';\nhttp.createServer((req) => {\n  if (req.url === '/health') return;\n  if (req.method === 'POST' && url.pathname === '/jobs') return;\n  switch (pathname) { case '/x': }\n});", 'nav.ts': "if (location.pathname === '/home') go();",
  });
  assert.doesNotMatch(inv.sections.find((s) => s.id === 'helpers').items.find((i) => i.name === 'buffer').how ?? '', /not imported/);
  assert.deepEqual(names(inv, 'login'), ['in.ts']);
  assert.deepEqual(names(inv, 'payments'), ['PayPage.tsx']);
  assert.deepEqual(names(inv, 'apis'), ['ANY /health', 'ANY /jobs', 'ANY /x']);
  assert.deepEqual(inv.unexplained, []);
});

// ---------- blind test on five projects never seen, 23 December ----------

test('a language the tool cannot read never gives "not found" for tables and APIs', () => {
  const files = { 'package.json': '{}', 'a.ts': '' };
  for (let i = 0; i < 30; i += 1) files[`app/C${i}.php`] = '<?php class A {}';
  const inv = inventory(files);
  assert.deepEqual([status(inv, 'tables'), status(inv, 'apis')], ['could not read', 'could not read']);
  assert.match(inv.sections.find((s) => s.id === 'apis').why, /30 php files/);
  assert.equal(status(inventory({ 'a.ts': '', 'b.ts': '', 'one.php': '' }), 'apis'), 'not found');
});

test('tables of other TypeScript tools: @Table from any library, Kysely types, Supabase types', () => {
  assert.deepEqual(names(inventory({ 'a.ts': "import { Table } from '@acme/sql-tools';\n@Table('users')\n@Index({})\nexport class UserTable {}" }), 'tables'), ['UserTable']);
  assert.deepEqual(names(inventory({ 'k.ts': "import { Kysely } from 'kysely';\nexport interface Database {\n  person: PersonTable\n  'audit.log': Log;\n}\ninterface PersonTable { id: number }\nnew Kysely<Database>({});" }), 'tables'), ['audit.log', 'person']);
  assert.deepEqual(names(inventory({ 'db.types.ts': 'export type Database = {\n  public: {\n    Tables: {\n      orders: {\n        Row: {\n          id: number\n        }\n      }\n      items: {\n        Row: { id: number }\n      }\n    }\n    Views: {}\n  }\n}' }), 'tables'), ['items', 'orders']);
});

test('roles are found in any language, and in an unread language no empty section says "not found"', () => {
  const files = { 'package.json': '{}', 'a.ts': 'export enum UserRole { Admin }\nconst x: { isAdmin?: boolean } = {};\nif (!user.isAdmin) throw 1;', 'm.py': 'if user.is_superuser: pass' };
  for (let i = 0; i < 30; i += 1) files[`app/c${i}.rb`] = i ? 'class A; end' : 'return unless @user.is_moderator?';
  const inv = inventory(files);
  assert.deepEqual(names(inv, 'roles'), ['UserRole (the list of them)', 'isAdmin', 'is_moderator?', 'is_superuser']);
  for (const id of ['server', 'jobs', 'payments', 'login']) assert.equal(status(inv, id), 'could not read', id);
});

// ---------- six projects never seen, 23 December ----------

test('controllers of other makers, GraphQL in code, fastify.route and knex migrations are read', () => {
  const inv = inventory({
    'package.json': '{}',
    'src/a.ts': "import { Controller, Get, Post } from '@overnightjs/core';\n@Controller('v1')\nexport class A {\n  @Get(':id')\n  one() {}\n  @Post(['x', 'y'])\n  two() {}\n}",
    'src/team.ts': "import { Mutation, Query } from '@nestjs/graphql';\nexport class T {\n  @Mutation(() => Team, { description: 'a (b)' })\n  @UseGuards(Guard)\n  async createTeam() {}\n  @Query(() => [Team], { name: 'teams' })\n  list() {}\n}",
    'src/r.ts': "import fastify from 'fastify';\nserver.route({ method: 'GET', url: '/:id/tags', handler });\nserver.route({\n  method: ['PUT', 'POST'],\n  url: '/b',\n});",
    'db/migrations/1_a.ts': "export async function up(knex) { await knex.schema.createTable(TableName.Users, (t) => {}); await knex.schema.createTable('old', (t) => {}); }\nexport async function down(knex) { await knex.schema.dropTable(TableName.Users); }",
    'db/migrations/2_b.ts': "export async function up(knex) { await knex.schema.dropTableIfExists('old'); await knex.schema.renameTable('Users', 'people'); }",
  });
  assert.deepEqual(names(inv, 'apis'), ['GET /:id/tags', 'GET /v1/:id', 'mutation createTeam', 'POST /b', 'POST /v1/x', 'POST /v1/y', 'PUT /b', 'query teams'].sort());
  assert.deepEqual(names(inv, 'tables'), ['people']);
});

test('a list that misses files in an unread language says it is not complete', () => {
  const files = { 'package.json': '{}', 'app/api/a/route.ts': 'export async function GET() {}' };
  for (let i = 0; i < 6; i += 1) files[`agent/a${i}.rs`] = 'fn main() {}';
  assert.match(inventory(files).sections.find((s) => s.id === 'apis').partly, /not complete: 6 rust files/);
});

test('tRPC names come from the router, whatever the procedure is called, and a second database is listed', () => {
  const inv = inventory({
    'package.json': '{}', 'schema.prisma': 'model User {\n  id Int @id\n}',
    'ch/1.sql': 'CREATE TABLE IF NOT EXISTS traces (id String) ENGINE = MergeTree() ORDER BY id;', 'tb/views.datasource': 'SCHEMA >',
    'trpc/ai.ts': "export const aiRouter = createTRPCRouter({\n  one: withPermission('ai', 'read:(x')\n    .input(z.object({ id: z.string() }))\n    .query(async () => { return db.query('x'); }),\n  create: adminProcedure.mutation(() => 1),\n});\nexport const single = publicProcedure.query(() => 1);",
  });
  assert.deepEqual(names(inv, 'apis'), ['mutation create', 'query one', 'query single']);
  assert.deepEqual(names(inv, 'tables'), ['User', 'traces', 'views']);
});
