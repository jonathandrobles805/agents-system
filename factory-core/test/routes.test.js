// Regression tests for the scanner defects found by the independent tester
// (routes, mounts, callers, env, SQL, Prisma, skipped files).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

import { dirname, join } from 'node:path';
import { buildMap } from '../lib/map/build.js';
import { findEnv, findSqlTables, findTableUses, findPrismaModels, findRouting } from '../lib/map/extract.js';
import { lineIndex, stripComments } from '../lib/map/source.js';
import { tempDir } from './helpers.js';

function repo(files) {
  const root = tempDir('v3scan-');
  const all = {
    'factory/sections.json': JSON.stringify({ version: 1, sections: { app: { paths: ['**'] } } }),
    ...files,
  };
  for (const [f, body] of Object.entries(all)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), body);
  }
  return buildMap(root);
}
const defs = (m) => m.edges.filter((e) => e.type === 'defines' && e.to.startsWith('route:')).map((e) => `${e.method} ${e.to}`).sort();
const calls = (m) => m.edges.filter((e) => e.type === 'calls' && e.to.startsWith('route:')).map((e) => `${e.at} -> ${e.to}`).sort();
const routes = (m) => Object.keys(m.nodes).filter((n) => n.startsWith('route:')).sort();

test('blocker 1: templates with no literal segment call nothing', () => {
  const m = repo({
    'src/server.js': "const app = express();\napp.get('/health', a);\napp.get('/metrics', b);\napp.get('/users/:id', c);\napp.get('/', d);\n",
    'src/x.js': "const p = `/${owner}`;\nconst u = `https://github.com/${o}/${r}`;\nconst k = `${a}/${b}`;\nfetch(`${base}/${id}`);\n",
  });
  assert.deepEqual(calls(m), []);
});

test('blocker 1: ${CONST}/${id} resolves the imported constant instead of matching the root route', () => {
  const m = repo({
    'src/server.js': "const app = express();\napp.get('/', a);\napp.get('/api/products/:id', b);\n",
    'src/c.js': "export const PRODUCTS_URL = '/api/products';\n",
    'src/s.js': "import { PRODUCTS_URL } from './c';\nconst url = `${PRODUCTS_URL}/${productId}`;\n",
  });
  assert.deepEqual(calls(m), ['src/s.js:2 -> route:/api/products/:param']);
});

test('blocker 1: an unresolvable head is matched only against route endings, and needs a literal', () => {
  const m = repo({
    'src/app.js': "const app = express();\napp.use('/sync', require('./sync'));\n",
    'src/sync.js': "const app = express();\napp.post('/upload-user-file', a);\napp.post('/download-user-file', b);\nexport { app as handlers };\n",
    'src/client.js': "await fetchJSON(getServer().SYNC_SERVER + '/upload-user-file', {});\nfetch(`${server}/${id}`);\n",
  });
  assert.ok(routes(m).includes('route:/sync/upload-user-file'));
  assert.deepEqual(calls(m), ['src/client.js:1 -> route:/sync/upload-user-file']);
});

test('blocker 1: a URL parameter only fits a route parameter; the most specific route wins', () => {
  const m = repo({
    'src/r.js': "const router = express.Router();\nrouter.get('/api/orders/mine', a);\nrouter.get('/api/orders/:id', b);\nrouter.get('/api/:kind/list', c);\n",
    'src/c.js': "fetch('/api/orders/mine');\nfetch(`/api/orders/${id}`);\n",
  });
  assert.deepEqual(calls(m), ['src/c.js:1 -> route:/api/orders/mine', 'src/c.js:2 -> route:/api/orders/:param']);
});

test('blocker 1: RTK Query slice with an imported base URL constant (proshop shape)', () => {
  const m = repo({
    'backend/server.js': "import orderRoutes from './routes/orderRoutes.js';\nconst app = express();\napp.use('/api/orders', orderRoutes);\n",
    'backend/routes/orderRoutes.js': "const router = express.Router();\nrouter.route('/').post(a).get(b);\nrouter.route('/:id/pay').put(c);\nexport default router;\n",
    'frontend/src/constants.js': "export const ORDERS_URL = '/api/orders';\n",
    'frontend/src/slices/ordersApiSlice.js': "import { ORDERS_URL } from '../constants';\nconst a = { url: ORDERS_URL };\nconst b = { url: `${ORDERS_URL}/${orderId}/pay` };\n",
  });
  assert.deepEqual(calls(m).filter((c) => c.startsWith('frontend/src/slices')), [
    'frontend/src/slices/ordersApiSlice.js:2 -> route:/api/orders',
    'frontend/src/slices/ordersApiSlice.js:3 -> route:/api/orders/:param/pay',
  ]);
});

test('defect 4: every method in a .route() chain is recorded, across lines', () => {
  const m = repo({
    'src/r.js': "const router = require('express').Router();\nrouter.route('/').get(a).post(b);\nrouter\n  .route('/:id')\n  .get(protect, c)\n  .put(d)\n  .delete(e);\nmodule.exports = router;\n",
  });
  assert.deepEqual(defs(m), ['DELETE route:/:param', 'GET route:/', 'GET route:/:param', 'POST route:/', 'PUT route:/:param']);
});

test('defect 5: Router().use("/api", api) and nested mounts carry the prefix (realworld shape)', () => {
  const m = repo({
    'src/main.ts': "import express from 'express';\nimport routes from './routes';\nconst app = express();\napp.use(routes);\n",
    'src/routes.ts': "import { Router } from 'express';\nimport tags from './tag';\nimport articles from './article';\nconst api = Router()\n  .use(tags)\n  .use(articles);\nexport default Router().use('/api', api);\n",
    'src/tag.ts': "import { Router } from 'express';\nconst router = Router();\nrouter.get('/tags', h);\nexport default router;\n",
    'src/article.ts': "import { Router } from 'express';\nconst router = Router();\nrouter.get(\n  '/articles/:slug',\n  h,\n);\nexport default router;\n",
  });
  assert.deepEqual(routes(m), ['route:/api/articles/:param', 'route:/api/tags']);
});

test('defect 5: import * as X mounts with X.member, and two-level prefix chains', () => {
  const m = repo({
    'src/server.ts': "import express from 'express';\nimport * as secretApp from './app-secrets';\nimport v1 from './v1';\nconst app = express();\napp.use('/secret', secretApp.handlers);\napp.use('/v1', v1);\n",
    'src/app-secrets.ts': "import express from 'express';\nconst app = express();\nexport { app as handlers };\napp.get('/:name', h);\n",
    'src/v1.ts': "import { Router } from 'express';\nimport users from './users';\nconst r = Router();\nr.use('/users', users);\nexport default r;\n",
    'src/users.ts': "import { Router } from 'express';\nconst router = Router();\nrouter.get('/me', h);\nexport default router;\n",
    'src/secrets.test.ts': "import { handlers as app } from './app-secrets';\nrequest(app).get(`/${name}`);\n",
  });
  assert.deepEqual(routes(m), ['route:/secret/:param', 'route:/v1/users/me']);
});

test('defect 6: mount strings and own route strings are not calls; map.get is not a route', () => {
  const m = repo({
    'src/server.js': "const app = express();\nconst productRoutes = require('./products');\napp.use('/api/products', productRoutes);\nconst cache = new Map();\ncache.get('/db.sqlite');\nheaders.get('/x');\n",
    'src/products.js': "const router = express.Router();\nrouter.get('/:id', a);\nrouter.get('/top', b);\nmodule.exports = router;\n",
  });
  assert.deepEqual(routes(m), ['route:/api/products/:param', 'route:/api/products/top']);
  assert.deepEqual(calls(m), []);
});

test('defect 6: an axios instance named api is a client, not a router', () => {
  const r = findRouting(stripComments("const api = axios.create({});\napi.get('/users');\nconst router = Router();\nrouter.get('/users', h);\n"), lineIndex('x\nx\nx\nx\n'));
  assert.deepEqual(r.defs.map((d) => d.recv), ['router']);
});

test('defect 9: destructured env vars are read', () => {
  const code = "const { PAYPAL_CLIENT_ID, PAYPAL_APP_SECRET: secret, PORT = 5000, ...rest } = process.env;\nconst { VITE_API } = import.meta.env;\n";
  assert.deepEqual(findEnv(code, lineIndex(code)).map((e) => `${e.name}:${e.line}`), ['PAYPAL_CLIENT_ID:1', 'PAYPAL_APP_SECRET:1', 'PORT:1', 'VITE_API:2']);
});

test('defect 10: SQL comments and keywords are not tables', () => {
  const sql = "-- this table is the cascade target\nCREATE TABLE IF NOT EXISTS users (id INT);\n/* drop table is legacy */\nALTER TABLE orders ADD CONSTRAINT fk FOREIGN KEY (u) REFERENCES users ON DELETE CASCADE;\n";
  assert.deepEqual(findSqlTables(sql, lineIndex(sql)).map((t) => `${t.table}:${t.line}`), ['users:2', 'orders:4']);
  const code = "db.query('SELECT id FROM users -- from the cache\\n WHERE x = 1');";
  assert.deepEqual(findTableUses(code, lineIndex(code)).map((t) => t.table), ['users']);
});

test('defect 11: Prisma model links point at the model line', () => {
  const schema = 'generator client {\n  provider = "prisma-client-js"\n}\n\nmodel User {\n  id Int @id\n}\n\n\nmodel Post {\n  id Int @id\n}\n';
  assert.deepEqual(findPrismaModels(schema, lineIndex(schema)).map((t) => `${t.table}:${t.line}`), ['user:5', 'post:10']);
});

test('defect 16: vendored, minified and huge files stay in the map unread, with a reason; generated code is scanned', () => {
  // Contract change (gap 2 and 4): `skipped: "<reason>"` became `read: "unread"`
  // plus a `reason` from a fixed list, and generated code is scanned and tagged.
  const big = 'x'.repeat(6000);
  const m = repo({
    '.yarn/releases/yarn.cjs': "app.get('/vendored', h);\n",
    'src/lib.min.js': "app.get('/minified', h);\n",
    'src/gen.js': "// @generated by a tool\nconst app = express();\napp.get('/generated', h);\n",
    'src/one-line.js': `var a='${big}';app.get('/oneline',h);`,
    'src/huge.js': "app.get('/huge', h);\n" + '//'.padEnd(1100000, 'y') + '\n',
    'src/ok.js': "const app = express();\napp.get('/ok', h);\n",
  });
  assert.deepEqual(routes(m), ['route:/generated', 'route:/ok']);
  const why = (f) => `${m.nodes[f].read}:${m.nodes[f].reason}`;
  assert.equal(why('.yarn/releases/yarn.cjs'), 'unread:vendored-proven');
  assert.equal(why('src/lib.min.js'), 'unread:minified');
  assert.equal(m.nodes['src/gen.js'].read, 'syntactic');
  assert.deepEqual(m.nodes['src/gen.js'].tags, ['generated']);
  assert.equal(why('src/one-line.js'), 'unread:minified');
  assert.equal(why('src/huge.js'), 'unread:too-large');
});

test('mock servers in test files do not create app routes', () => {
  const m = repo({
    'src/server.js': "const app = express();\napp.get('/health', h);\n",
    'src/fetch.test.ts': "const app = express();\napp.get('/accounts', h);\n",
    'src/ui.js': "navigate('/accounts');\nfetch('/health');\n",
  });
  assert.deepEqual(routes(m), ['route:/health']);
  assert.deepEqual(calls(m), ['src/ui.js:2 -> route:/health']);
});

test('suffix match prefers the route the base name points at', () => {
  const m = repo({
    'src/app.js': "const app = express();\napp.use('/akahu', require('./akahu'));\napp.use('/pluggyai', require('./pluggy'));\n",
    'src/akahu.js': "const app = express();\napp.post('/accounts', h);\nexport { app as handlers };\n",
    'src/pluggy.js': "const app = express();\napp.post('/accounts', h);\nexport { app as handlers };\n",
    'src/client.js': "post(serverConfig.AKAHU_SERVER + '/accounts', {});\n",
  });
  assert.deepEqual(calls(m), ['src/client.js:1 -> route:/akahu/accounts']);
});

test('a catch-all route is recorded but never linked to callers', () => {
  const m = repo({
    'src/server.js': "const app = express();\napp.get('/api/config/paypal', h);\napp.get('*', spa);\n",
    'src/ui.js': "fetch('/api/config/paypal');\nnavigate('/cart');\n",
  });
  assert.deepEqual(routes(m), ['route:/*', 'route:/api/config/paypal']);
  assert.deepEqual(calls(m), ['src/ui.js:1 -> route:/api/config/paypal']);
});

test('quoted SQL values and table functions are not tables', () => {
  const code = `db.exec("INSERT INTO t (v) VALUES ('from elsewhere')");\ndb.query("SELECT a FROM json_each(x) JOIN accounts a ON 1");\ndb.query("SELECT name FROM sqlite_master WHERE type='table'");\n`;
  assert.deepEqual(findTableUses(code, lineIndex(code)).map((t) => t.table), ['t', 'accounts']);
});

test('test HTTP clients define no routes and decorator routes call nothing: supertest, Playwright, NestJS', () => {
  const m = repo({
    'src/server.js': "const app = express();\napp.get('/v2/me', h);\n",
    'src/me.controller.ts': "@Controller('/v2/me')\nclass C { @Get('/v2/me') me() {} }\n",
    'src/app.e2e-spec.ts': "request(app.getHttpServer()).get('/v2/me').expect(200);\n",
    'src/fixtures/users.ts': "await page.context().request.post('/api/users', {});\nawait supertest(app).post('/login');\nawait request(server).delete('/v2/me');\n",
  });
  assert.deepEqual(routes(m), ['route:/v2/me']);
  assert.deepEqual(defs(m), ['GET route:/v2/me']);
  // The test clients do call the route; the decorators do not.
  assert.deepEqual(calls(m), ['src/app.e2e-spec.ts:1 -> route:/v2/me', 'src/fixtures/users.ts:3 -> route:/v2/me']);
});

// Tester B, re-test 2: cal.com `${WEBAPP_URL}/login` was ending-matched to /auth/login.
test('a base named as an origin is followed by the whole path: never an ending match', () => {
  const m = repo({
    'src/server.js': "const app = express();\napp.get('/apps/:slug', a);\napp.get('/settings/admin/apps/:category', b);\napp.get('/auth/login', c);\n",
    'src/mail.js': 'export const a = `${WEBAPP_URL}/apps/installed`;\nexport const b = `${iframeUrl.pathname}/apps/installed`;\nexport const c = `${WEBAPP_URL}/login`;\n',
  });
  assert.deepEqual(calls(m), ['src/mail.js:1 -> route:/apps/:param', 'src/mail.js:2 -> route:/apps/:param', 'src/mail.js:2 -> route:/settings/admin/apps/:param']);
});
