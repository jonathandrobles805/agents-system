// Framework convention links (gap 5): file routes, dotted RPC names, SDK
// callers and OpenAPI contracts, each as a pack on the shared route engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap } from '../lib/map/build.js';
import { PACKS } from '../lib/map/packs/index.js';
import { formatImpact, impact } from '../lib/impact.js';
import { baseSections, cleanup, makeFixture } from './helpers.js';

const pack = (id) => PACKS.find((p) => p.id === id);
const sections = (...extra) => {
  const s = baseSections();
  s.sections.api.paths.push(...extra);
  return s;
};
const defines = (m, id) => m.edges.filter((e) => e.type === 'defines' && e.to === id);
const calls = (m, from) => m.edges.filter((e) => e.type === 'calls' && e.from === from).map((e) => e.to).sort();
const unres = (m, from) => m.unresolved.filter((u) => u.from === from);

test('nextjs: app and pages routers become routes; groups, slots and private folders leave the URL', (t) => {
  const root = makeFixture({
    sections: sections('web/**'),
    files: {
      'web/package.json': '{ "name": "web", "dependencies": { "next": "15" } }\n',
      'web/app/api/posts/route.ts': 'export async function GET() {}\nexport const POST = async () => {};\n',
      'web/app/api/posts/[postId]/route.ts': 'const h = () => {};\nexport { h as PATCH, h as DELETE };\n',
      'web/app/api/broken/route.ts': 'export default function x() {}\n',
      'web/app/(marketing)/pricing/page.tsx': 'export default function P() {}\n',
      'web/app/(docs)/docs/[[...slug]]/page.tsx': 'export default function D() {}\n',
      'web/app/@modal/(.)photo/page.tsx': 'export default function M() {}\n',
      'web/app/_lib/page.tsx': 'export default function L() {}\n',
      'web/src/ignored/page.tsx': 'export default function I() {}\n',
      'web/pages/api/auth/[...nextauth].ts': 'export default function handler() {}\n',
      'web/pages/blog/index.tsx': 'export default function B() {}\n',
      'web/pages/_app.tsx': 'export default function A() {}\n',
      'web/next.config.mjs': 'export default { basePath: process.env.BASE };\n',
      'src/ui/posts.js': "export const edit = (id) => fetch(`/api/posts/${id}`, { method: 'PATCH' });\nexport const go = () => '/pricing';\n",
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('nextjs')] });
  const routes = Object.keys(m.nodes).filter((id) => id.startsWith('route:') && !id.startsWith('route:/api/history')).sort();
  assert.deepEqual(routes, ['route:/api/auth/:param*', 'route:/api/posts', 'route:/api/posts/:param', 'route:/blog', 'route:/docs', 'route:/docs/:param*', 'route:/pricing']);
  assert.deepEqual(m.nodes['route:/api/posts'].methods, ['GET', 'POST']);
  assert.deepEqual(m.nodes['route:/api/posts/:param'].methods, ['DELETE', 'PATCH']);
  assert.deepEqual(m.nodes['route:/api/auth/:param*'].methods, ['ALL']);
  const def = defines(m, 'route:/api/posts')[0];
  assert.deepEqual([def.from, def.at, def.producer, def.confidence], ['web/app/api/posts/route.ts', 'web/app/api/posts/route.ts:1', 'pack:nextjs@1', 0.9]);
  // Core links callers to pack routes.
  assert.deepEqual(calls(m, 'src/ui/posts.js'), ['route:/api/posts/:param', 'route:/pricing']);
  // What the pack cannot read is reported, not dropped.
  assert.deepEqual(unres(m, 'web/app/api/broken/route.ts').map((u) => u.kind), ['unknown-name']);
  assert.match(unres(m, 'web/next.config.mjs')[0].detail, /basePath/);
  assert.deepEqual(m.packs[0].evidence, ['web/package.json:dependencies.next']);
});

const medusaFiles = {
  'shop/package.json': '{ "name": "shop", "dependencies": { "@medusajs/framework": "2" } }\n',
  'shop/src/api/admin/sellers/route.ts': 'export const GET = async () => {};\nexport async function POST() {}\n',
  'shop/src/api/admin/sellers/[id]/route.ts': 'export const GET = async () => {};\n',
  'shop/src/api/admin/sellers/[id]/approve/route.ts': 'export const POST = async () => {};\n',
  'shop/src/messaging/api/store/messages/route.ts': 'export const GET = async () => {};\n',
  'shop/src/api/admin/notifications/test/route.ts': 'export const POST = async () => {};\n',
  'shop/src/workflows/route.ts': 'export const GET = async () => {};\n',
  'shop/src/api/middlewares.ts': 'export default {};\n',
  'src/ui/sellers.js': [
    'export const list = () => sdk.client.fetch("admin/sellers");',
    'export const one = (id) => sdk.client.fetch(`/admin/sellers/${id}`, { method: "GET" });',
    'export const gone = () => sdk.client.fetch("/admin/nonexistent");',
    'export const any = (p) => sdk.client.fetch(p);',
    '',
  ].join('\n'),
};

test('medusa: src/api/**/route.ts exports become routes; SDK callers link, dangle or stay unknown', (t) => {
  const root = makeFixture({ sections: sections('shop/**'), files: medusaFiles });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('medusa')] });
  const routes = Object.keys(m.nodes).filter((id) => id.startsWith('route:') && !id.startsWith('route:/api')).sort();
  // A folder named test/ is part of the URL, not a test.
  assert.deepEqual(routes, ['route:/admin/notifications/test', 'route:/admin/sellers', 'route:/admin/sellers/:param', 'route:/admin/sellers/:param/approve', 'route:/store/messages']);
  assert.deepEqual(m.nodes['route:/admin/sellers'].methods, ['GET', 'POST']);
  assert.equal(defines(m, 'route:/admin/sellers')[0].producer, 'pack:medusa@1');
  assert.deepEqual(calls(m, 'src/ui/sellers.js'), ['route:/admin/sellers', 'route:/admin/sellers/:param']);
  const u = unres(m, 'src/ui/sellers.js');
  assert.deepEqual(u.map((x) => [x.kind, x.at]), [['unresolved-call', 'src/ui/sellers.js:3'], ['unresolved-call', 'src/ui/sellers.js:4']]);
  assert.match(u[0].detail, /dangling: no route for \/admin\/nonexistent/);
});

test('medusa: planted faults on a copy (rename a param, delete a handler, decoy route.ts)', (t) => {
  const root = makeFixture({ sections: sections('shop/**'), files: medusaFiles });
  t.after(() => cleanup(root));
  const api = join(root, 'shop/src/api/admin/sellers');
  renameSync(join(api, '[id]'), join(api, '[sellerId]'));
  rmSync(join(api, 'route.ts'));
  const m = buildMap(root, { packs: [pack('medusa')] });
  assert.equal(defines(m, 'route:/admin/sellers/:param')[0].from, 'shop/src/api/admin/sellers/[sellerId]/route.ts');
  assert.ok(!m.nodes['route:/admin/sellers'], 'the deleted handler leaves no route');
  assert.ok(unres(m, 'src/ui/sellers.js').some((x) => x.at === 'src/ui/sellers.js:1' && /dangling/.test(x.detail)), 'its caller is dangling, not gone');
  assert.ok(!m.edges.some((e) => e.from === 'shop/src/workflows/route.ts'), 'a route.ts outside an api folder is no route');
});

const rpcFiles = {
  'server/web.ts': "import mount from 'koa-mount';\nimport api from './api';\napp.use(mount('/api', api));\n",
  'server/api/index.ts': "import documents from './documents';\nimport users from './users';\nrouter.use('/', documents.routes());\nrouter.use('/', users.routes());\nexport default router;\n",
  'server/api/documents.ts': [
    'router.post(',
    '  "documents.list",',
    '  async (ctx) => {});',
    'router.post("documents.info", async (ctx) => {});',
    'router.post("documents.create", async (ctx) => {});',
    'router.get("robots.txt", async (ctx) => {});',
    'export default router;',
    '',
  ].join('\n'),
  'server/api/users.ts': 'router.post("users.create", async () => {});\nrouter.post("users.info", async () => {});\nrouter.post("users.list", async () => {});\nexport default router;\n',
  'server/api/cron.ts': 'router.register("cron.:period", ["get", "post"], h);\nrouter.register("files.redirect", ["get"], h);\nrouter.get(`${id}.logout`, h);\nexport default router;\n',
  'plugins/slack/api.ts': 'router.post("hooks.slack", async () => {});\nrouter.post("hooks.create", async () => {});\nrouter.post("users.create", async () => {});\nexport default router;\n',
  'src/ui/store.ts': [
    'export const list = () => client.post("/documents.list", {});',
    'export const create = (x) => client.post(`/${x}.create`, {});',
    'export const info = () => client.post<Res>(',
    '  "/users.info");',
    'export const nope = () => client.post("/documents.nothing");',
    'export const cron = () => client.post("/cron.daily");',
    'export const dyn = (path) => client.post(path);',
    'export const map = (k) => cache.get(k);',
    '',
  ].join('\n'),
};

test('rpc-dotted: router.post("a.b") under a mount, client.post("/a.b") callers, and the ambiguity gate', (t) => {
  const root = makeFixture({ sections: sections('server/**', 'plugins/**'), files: rpcFiles });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('rpc-dotted')] });
  const def = defines(m, 'route:/api/documents.list')[0];
  assert.deepEqual([def.at, def.method, def.producer], ['server/api/documents.ts:2', 'POST', 'pack:rpc-dotted@1']);
  assert.ok(!m.nodes['route:/api/robots.txt'], 'a file name is no RPC name');
  // A router nothing mounts keeps its own path, and says so.
  assert.ok(m.nodes['route:/hooks.slack']);
  assert.match(unres(m, 'plugins/slack/api.ts')[0].detail, /no mount/);
  // Callers link by the RPC name.
  const e = m.edges.find((x) => x.from === 'src/ui/store.ts' && x.to === 'route:/api/documents.list');
  assert.deepEqual([e.at, e.confidence, e.producer], ['src/ui/store.ts:1', 0.8, 'pack:rpc-dotted@1']);
  assert.deepEqual(calls(m, 'src/ui/store.ts'), ['route:/api/cron.:period', 'route:/api/documents.list', 'route:/api/users.info']);
  // router.register(name, methods): methods from the list; a name built at runtime is unknown.
  assert.deepEqual(m.nodes['route:/api/cron.:period'].methods, ['GET', 'POST']);
  assert.deepEqual(m.nodes['route:/api/files.redirect'].methods, ['GET']);
  assert.match(unres(m, 'server/api/cron.ts')[0].detail, /built at runtime/);
  // `/${x}.create` fits 4 routes, more than 3: no links, one unknown record.
  const amb = unres(m, 'src/ui/store.ts').find((u) => u.kind === 'ambiguous-call');
  assert.deepEqual([amb.at, amb.candidates], ['src/ui/store.ts:2', 4]);
  assert.match(amb.detail, /could reach 4 routes \(\/\*\.create\): unknown, check/);
  assert.ok(unres(m, 'src/ui/store.ts').some((u) => u.at === 'src/ui/store.ts:5' && /dangling/.test(u.detail)));
  // A client that calls RPC names elsewhere, given a computed path, is recorded; other .get() calls are not.
  assert.deepEqual(unres(m, 'src/ui/store.ts').filter((u) => /runtime/.test(u.detail)).map((u) => u.at), ['src/ui/store.ts:7']);
  // Impact on a handler says the ambiguous caller might reach it.
  const text = formatImpact(impact(root, ['server/api/documents.ts'], { map: m }));
  assert.match(text, /COVERAGE: PARTIAL/);
  assert.match(text, /src\/ui\/store\.ts:2 {2}ambiguous-call could reach 4 routes/);
});

const spec = {
  openapi: '3.0.0',
  servers: [{ url: 'https://example.com/api' }],
  paths: { '/history': { get: {} }, '/history/{id}': { get: {}, delete: {} }, '/orders': { post: {} } },
};

test('openapi: each operation is a contract node; the spec depends on the handler route and typed callers link', (t) => {
  const root = makeFixture({
    files: {
      'package.json': '{ "name": "fixture-platform", "private": true, "dependencies": { "openapi-fetch": "0.17" } }\n',
      'docs/openapi.json': spec,
      'docs/broken.yaml': 'openapi: 3.0.0\npaths: &anchor\n',
      'src/ui/typed.ts': 'export const one = (id) => api.GET("/history/{id}", { params: { path: { id } } });\nexport const bad = () => api.GET("/missing");\n',
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('openapi')] });
  const c = 'contract:openapi:docs/openapi.json#DELETE /history/{id}';
  assert.deepEqual(m.nodes[c], { kind: 'contract', method: 'DELETE', route: 'route:/api/history/:param' });
  assert.ok(m.edges.some((e) => e.from === 'docs/openapi.json' && e.to === c && e.type === 'declares' && e.confidence === 1));
  // The spec calls the route the express handler defines, so changing the handler lists the spec.
  assert.ok(m.edges.some((e) => e.from === 'docs/openapi.json' && e.to === 'route:/api/history/:param' && e.type === 'calls' && e.producer === 'pack:openapi@1'));
  assert.ok(impact(root, ['src/api/history.js'], { map: m }).candidates.some((x) => x.file === 'docs/openapi.json'));
  const typed = m.edges.find((e) => e.from === 'src/ui/typed.ts' && e.type === 'calls');
  assert.deepEqual([typed.to, typed.confidence], ['route:/api/history/:param', 1]);
  assert.match(unres(m, 'src/ui/typed.ts')[0].detail, /dangling/);
  assert.deepEqual(unres(m, 'docs/broken.yaml').map((u) => u.kind), ['unknown-name']);
});

test('openapi: a YAML spec is read with the YAML subset reader', (t) => {
  const root = makeFixture({
    files: { 'docs/api.yaml': 'openapi: 3.0.0\nservers:\n  - url: /api\npaths:\n  /history:\n    get:\n      summary: list\n' },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('openapi')] });
  const e = m.edges.find((x) => x.from === 'docs/api.yaml' && x.type === 'calls');
  assert.deepEqual([e.to, e.at], ['route:/api/history', 'docs/api.yaml:5']);
});

// Tester B, D2/D8/D9: the ambiguity gate, app scoping and template paths.
const nextApp = (dir) => ({ [`${dir}/package.json`]: `{ "name": "${dir}", "dependencies": { "next": "15" } }\n` });

test('core callers: an ending that fits more than 3 routes is an ambiguous-call, and impact says partial', (t) => {
  const pages = Object.fromEntries(['a', 'b', 'c', 'd'].map((x) => [`web/app/${x}/[x]/edit/page.tsx`, 'export default function P() {}\n']));
  const root = makeFixture({
    sections: sections('web/**'),
    files: { ...nextApp('web'), ...pages, 'web/src/amb.ts': 'export const g = (id) => [\n  fetch(`${BASE}/a/${id}/edit`),\n  fetch(BASE + `/${id}/edit`),\n];\n' },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('nextjs')] });
  assert.deepEqual(calls(m, 'web/src/amb.ts'), ['route:/a/:param/edit']);
  const amb = unres(m, 'web/src/amb.ts');
  assert.deepEqual(amb.map((u) => [u.kind, u.at, u.candidates, u.producer]), [['ambiguous-call', 'web/src/amb.ts:3', 4, 'core']]);
  assert.match(amb[0].detail, /could reach 4 routes \(\/:param\/edit\): unknown, check/);
  assert.match(formatImpact(impact(root, ['web/app/b/[x]/edit/page.tsx'], { map: m })), /COVERAGE: PARTIAL/);
});

test('nextjs: each app has its own routes; a relative URL links only to routes of its own app', (t) => {
  const root = makeFixture({
    sections: sections('apps/**', 'examples/**', 'packages/**'),
    files: {
      ...nextApp('apps/web'),
      ...nextApp('examples/base'),
      'packages/ui/package.json': '{ "name": "ui" }\n',
      'apps/web/pages/settings.tsx': 'export default function S() {}\n',
      'apps/web/pages/api/trpc/apps/[trpc].ts': 'export default function h() {}\n',
      'examples/base/src/pages/booking.tsx': 'export default function B() {}\n',
      'examples/base/src/pages/settings.tsx': 'export default function S() {}\n',
      'apps/web/lib/nav.ts': "export const a = '/booking';\nexport const b = '/settings';\nexport const c = `${WEBAPP_URL}/apps/installed`;\n",
      'examples/base/src/nav.ts': "export const a = '/booking';\n",
      'packages/ui/hooks.ts': "export const a = http.get('/booking');\nexport const b = http.get('/settings');\n",
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('nextjs')] });
  assert.deepEqual(calls(m, 'apps/web/lib/nav.ts'), ['route:/settings'], 'not the other app\'s /booking, never into /api/trpc');
  assert.deepEqual(calls(m, 'examples/base/src/nav.ts'), ['route:/booking']);
  assert.deepEqual(calls(m, 'packages/ui/hooks.ts'), ['route:/booking'], 'a shared package may call any app');
  // Tester B D8: a path two apps serve is not linked to either one.
  assert.deepEqual(unres(m, 'packages/ui/hooks.ts').map((u) => [u.kind, u.at, u.candidates]), [['ambiguous-call', 'packages/ui/hooks.ts:2', 2]]);
});

// Tester B N10: `api.get(`/items/${id}`)` on `axios.create({ baseURL: '/api' })` went unlinked and unreported.
test('core callers: an HTTP client\'s base URL is put before its calls; a computed base is reported, never dropped', (t) => {
  const root = makeFixture({
    sections: sections('web/**'),
    files: {
      ...nextApp('web'),
      'web/app/api/items/[id]/route.ts': "export async function GET() { return new Response('x'); }\n",
      'web/app/api/tags/route.ts': "export async function GET() { return new Response('x'); }\n",
      'web/src/client.ts': [
        "import axios from 'axios';",
        "const API = '/api';",
        "const api = axios.create({ baseURL: '/api' });",
        'const k = ky.create({ prefixUrl: API });',
        'const far = axios.create({ baseURL: process.env.API_URL });',
        'export const get = (id) => api.get(`/items/${id}`);',
        "export const tags = () => k('tags');",
        "export const other = () => far.post('/tags');",
      ].join('\n'),
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('nextjs')] });
  assert.deepEqual(m.edges.filter((e) => e.type === 'calls' && e.from === 'web/src/client.ts').map((e) => `${e.at} ${e.to}`).sort(), ['web/src/client.ts:6 route:/api/items/:param', 'web/src/client.ts:7 route:/api/tags']);
  const u = unres(m, 'web/src/client.ts');
  assert.deepEqual(u.map((x) => [x.kind, x.at]), [['ambiguous-call', 'web/src/client.ts:8']]);
  assert.match(u[0].detail, /base URL process\.env\.API_URL is computed/);
  assert.equal(impact(root, ['web/app/api/tags/route.ts'], { map: m }).status, 'partial');
});

test('nextjs: [...x] and [[...x]] catch every deeper path', (t) => {
  const root = makeFixture({
    sections: sections('web/**'),
    files: {
      ...nextApp('web'),
      'web/app/docs/[[...slug]]/page.tsx': 'export default function D() {}\n',
      'web/pages/api/auth/[...nextauth].ts': 'export default function h() {}\n',
      'web/src/client.ts': "export const x = [fetch('/docs'), fetch('/docs/a/b'), fetch('/api/auth/callback/github')];\n",
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('nextjs')] });
  assert.deepEqual(calls(m, 'web/src/client.ts'), ['route:/api/auth/:param*', 'route:/docs', 'route:/docs/:param*']);
});

test('medusa: nested and conditional query templates; a template fitting more than 3 routes is ambiguous', (t) => {
  const edit = Object.fromEntries(['a', 'b', 'c', 'd'].map((x) => [`shop/src/api/store/${x}/[id]/edit/route.ts`, 'export const POST = async () => {};\n']));
  const root = makeFixture({
    sections: sections('shop/**'),
    files: {
      ...edit,
      'shop/package.json': medusaFiles['shop/package.json'],
      'shop/src/api/admin/companies/route.ts': 'export const GET = async () => {};\n',
      'src/ui/calls.ts': [
        'export const a = (q) => sdk.client.fetch(`/admin/companies${q ? `?${q}` : ""}`);',
        'export const b = (k, id) => sdk.client.fetch(`/store/${k}/${id}/edit`, { method: "POST" });',
        '',
      ].join('\n'),
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [pack('medusa')] });
  assert.deepEqual(calls(m, 'src/ui/calls.ts'), ['route:/admin/companies']);
  assert.deepEqual(unres(m, 'src/ui/calls.ts').map((u) => [u.kind, u.at, u.candidates]), [['ambiguous-call', 'src/ui/calls.ts:2', 4]]);
});
