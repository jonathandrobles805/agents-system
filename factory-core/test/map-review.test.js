// Map and ranker rules from an independent review of a real setup: router base
// paths, analytics events, tRPC procedures, junk tables and keys, data files,
// symlinked folders, and the ranker's holdout and must_review size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { buildAll, buildMap } from '../lib/map/build.js';
import { languageOf } from '../lib/map/coverage.js';
import { findKeys } from '../lib/map/keys.js';
import { findSqlTables } from '../lib/map/extract.js';
import { lineIndex } from '../lib/map/source.js';
import { PACKS } from '../lib/map/packs/index.js';
import { holdoutStart } from '../lib/rank/model.js';
import { baseSections, cleanup, commitAll, git, makeFixture, runCli } from './helpers.js';

const pack = (id) => PACKS.find((p) => p.id === id);
const sections = (...extra) => {
  const s = baseSections();
  s.sections.api.paths.push(...extra);
  return s;
};
const fixture = (t, files) => {
  const root = makeFixture({ sections: sections('web/**', 'server/**', 'db/**'), files });
  t.after(() => cleanup(root));
  return root;
};
const defs = (m, from) => m.edges.filter((e) => e.type === 'defines' && e.from === from).map((e) => `${e.method || ''} ${e.to}`.trim()).sort();
const links = (m, to) => m.edges.filter((e) => e.to === to).map((e) => `${e.type} ${e.from}`).sort();
// Node ids of one kind; the base fixture's own nodes (history) are left out.
const ids = (m, kind) => Object.keys(m.nodes).filter((id) => m.nodes[id].kind === kind && !id.includes('history')).sort();
const NEXT = { 'web/package.json': '{ "name": "web", "dependencies": { "next": "15", "hono": "4" } }\n' };

test('routes: Hono basePath() and .route(prefix, sub) prefix the routes they serve', (t) => {
  const root = fixture(t, {
    'server/app.ts': [
      "import { Hono } from 'hono';",
      "import { users } from './users';",
      "const api = new Hono<Env>().basePath('/api');",
      "api.route('/users', users);",
      "api.get('/health', (c) => c.text('ok'));",
    ].join('\n'),
    'server/users.ts': "import { Hono } from 'hono';\nexport const users = new Hono();\nusers.get('/:id', (c) => c.json({}));\n",
  });
  const m = buildMap(root, { packs: [] });
  assert.deepEqual(defs(m, 'server/app.ts'), ['GET route:/api/health']);
  assert.deepEqual(defs(m, 'server/users.ts'), ['GET route:/api/users/:param']);
});

test('routes: a router in a Next.js catch-all handler answers under its folder, unless a rewrite brings its own paths there; OpenAPI paths join the handler', (t) => {
  const root = fixture(t, {
    ...NEXT,
    'web/next.config.ts': "export default { async rewrites() { return [{ source: '/v1/:path*', destination: '/api/v1/:path*' }]; } };\n",
    'web/app/api/jobs/[...r]/route.ts': "const app = new Hono();\napp.post('/run', h);\nexport const POST = handle(app);\n",
    'web/app/api/event/[...r]/route.ts': "const app = new Hono().basePath('/api/event');\napp.get('/ping', h);\nexport const GET = handle(app);\n",
    'web/src/app/api/v1/[...route]/route.ts': "const app = new Hono().basePath('/v1');\napp.get('/polls', h);\nexport const GET = handle(app);\n",
    'docs/openapi.json': { openapi: '3.0.0', servers: [{ url: 'https://api.example.com' }], paths: { '/v1/polls': { get: {} } } },
  });
  const m = buildMap(root, { packs: [pack('nextjs'), pack('openapi')] });
  assert.ok(defs(m, 'web/app/api/jobs/[...r]/route.ts').includes('POST route:/api/jobs/run'));
  assert.ok(defs(m, 'web/app/api/event/[...r]/route.ts').includes('GET route:/api/event/ping'));
  assert.deepEqual(links(m, 'route:/v1/polls'), ['calls docs/openapi.json', 'defines web/src/app/api/v1/[...route]/route.ts']);
});

test('routes: a UI page and an API route with the same path stay separate nodes', (t) => {
  const root = fixture(t, {
    ...NEXT,
    'web/app/polls/page.tsx': 'export default function P() {}\n',
    'server/app.js': "const app = express();\napp.get('/polls', h);\n",
  });
  const m = buildMap(root, { packs: [pack('nextjs')] });
  assert.deepEqual(m.nodes['page:/polls'], { kind: 'page', methods: ['GET'] });
  assert.deepEqual(links(m, 'route:/polls'), ['defines server/app.js']);
  assert.deepEqual(links(m, 'page:/polls'), ['defines web/app/polls/page.tsx']);
});

test('analytics: capture and track calls are events named by their literal or constant; anything else is unknown-name', (t) => {
  const root = fixture(t, {
    'web/package.json': '{ "name": "web", "dependencies": { "posthog-js": "1", "@segment/analytics-node": "2", "mixpanel": "0.18", "@amplitude/analytics-browser": "2" } }\n',
    'web/events.ts': "export const SIGNED_UP = 'user:signed_up';\n",
    'web/a.ts': [
      "import { SIGNED_UP } from './events';",
      "import { track } from '@amplitude/analytics-browser';",
      "const OPENED = 'poll:opened';",
      "posthog.capture('poll:created', { id });",
      'analytics.track({ userId, event: SIGNED_UP });',
      'mixpanel.track(OPENED);',
      "track('plan:upgraded');",
      'posthog?.capture(Events.LegacyThing);',
      'posthog.capture(name);',
    ].join('\n'),
  });
  const m = buildMap(root, { packs: [pack('analytics')] });
  assert.deepEqual(ids(m, 'event'), ['event:Events.LegacyThing', 'event:plan:upgraded', 'event:poll:created', 'event:poll:opened', 'event:user:signed_up']);
  assert.deepEqual(links(m, 'event:user:signed_up'), ['emits web/a.ts']);
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'web/a.ts').map((u) => [u.kind, u.at]), [['unknown-name', 'web/a.ts:9']]);
});

test('rpc-dotted: tRPC procedures get their router path and link to callers', (t) => {
  const root = fixture(t, {
    'web/package.json': '{ "name": "web", "dependencies": { "@trpc/server": "11" } }\n',
    'web/trpc/root.ts': "import { router } from './trpc';\nimport { polls } from './polls';\nexport const appRouter = mergeRouters(router({ polls }));\n",
    'web/trpc/polls.ts': [
      "import { invites } from './invites';",
      'export const polls = router({',
      '  invites,',
      '  get: publicProcedure.input(z.string()).query(() => 1),',
      '});',
    ].join('\n'),
    'web/trpc/invites.ts': 'export const invites = createTRPCRouter({\n  list: protectedProcedure.query(() => []),\n});\n',
    'web/ui.tsx': 'const a = api.polls.get.useQuery(id);\nconst b = utils.polls.invites.list.invalidate();\nconst c = trpc.polls.gone.useQuery();\n',
  });
  const m = buildMap(root, { packs: [pack('rpc-dotted')] });
  assert.deepEqual(ids(m, 'rpc'), ['rpc:trpc:polls.get', 'rpc:trpc:polls.invites.list']);
  assert.deepEqual(links(m, 'rpc:trpc:polls.invites.list'), ['calls web/ui.tsx', 'defines web/trpc/invites.ts']);
  assert.deepEqual(m.edges.find((e) => e.to === 'rpc:trpc:polls.get' && e.type === 'defines').at, 'web/trpc/polls.ts:4');
  assert.match(m.unresolved.find((u) => u.from === 'web/ui.tsx').detail, /polls\.gone/);
});

test('tables: SQL words outside table position, function arguments, CTEs and temporary tables are not tables', () => {
  const sql = [
    '-- FROM comments',
    "INSERT INTO audit VALUES ('from strings');",
    'CREATE TEMPORARY TABLE "scratch" AS SELECT extract(dow FROM "fall") FROM (SELECT 1) AS x;',
    'WITH recent AS (SELECT * FROM polls) SELECT * FROM recent JOIN scratch ON true;',
    'UPDATE users SET ok = true WHERE ok IS DISTINCT FROM true;',
    'CREATE TRIGGER t BEFORE DELETE OR UPDATE OF "space_id" ON "members" FOR EACH ROW EXECUTE FUNCTION f();',
  ].join('\n');
  assert.deepEqual([...new Set(findSqlTables(sql, lineIndex(sql)).map((x) => x.table))].sort(), ['audit', 'polls', 'users']);
});

test('tables: Prisma @@map merges a model with its table', (t) => {
  const root = fixture(t, {
    'db/schema.prisma': 'model SpaceMember {\n  id String @id @map("member_id")\n  prefs Json @default("{}")\n  @@map("space_members")\n}\nmodel Vote {\n  id String @id\n}\n',
    'db/migration.sql': 'CREATE TABLE "space_members" (id text);\n',
    'server/q.ts': 'export const all = () => prisma.spaceMember.findMany();\n',
  });
  const m = buildMap(root, { packs: [] });
  assert.deepEqual(ids(m, 'table'), ['table:space_members', 'table:vote']);
  assert.deepEqual(links(m, 'table:space_members'), ['declares db/schema.prisma', 'uses-table db/migration.sql', 'uses-table server/q.ts']);
});

test('keys: a key made only of a command word or a locale tag is no handler name', () => {
  const code = [
    'redis.call("INCR", key); request("GET", "/x"); send("account-create");',
    'const flags = { "en-GB": 1, "zh-Hant": 2, "es-419": 3, "api-keys": 4 };',
  ].join('\n');
  const { defines, calls } = findKeys(code, lineIndex(code));
  assert.deepEqual(calls.map((c) => c.key), ['account-create']);
  assert.deepEqual(defines.map((d) => d.key), ['api-keys']);
});

test('coverage: JSON, YAML and TOML are read as data; .md and .mdx are not code', (t) => {
  const root = fixture(t, { 'web/tsconfig.json': '{}\n', 'web/ci.yaml': 'a: 1\n', 'web/pyproject.toml': 'a = 1\n', 'docs/a.mdx': '# A\n' });
  const { map } = buildAll(root, { packs: [] });
  for (const f of ['web/tsconfig.json', 'web/ci.yaml', 'web/pyproject.toml']) assert.deepEqual([map.nodes[f].read, map.nodes[f].extractor, map.nodes[f].reason], ['syntactic', 'data', undefined], f);
  assert.deepEqual([languageOf('docs/a.mdx').code, languageOf('docs/a.md').code], [false, false]);
});

test('coverage: a symlinked folder is skipped as symlink-dir and never fails check', (t) => {
  const root = fixture(t, { 'skills/a/SKILL.md': '# a\n' });
  mkdirSync(join(root, 'tools'));
  symlinkSync('../skills/a', join(root, 'tools/a'));
  git(root, 'add', '.');
  commitAll(root, 'link');
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const { map } = buildAll(root);
  assert.deepEqual([map.nodes['tools/a'].read, map.nodes['tools/a'].reason], ['unread', 'symlink-dir']);
  const check = runCli(root, ['map', 'check']);
  assert.doesNotMatch(check.out, /tools\/a/);
});

test('rank: the holdout is 90 days or 200 commits, whichever is more, leaving enough to train on', () => {
  const days = (n, perDay) => Array.from({ length: n }, (_, i) => Math.floor(i / perDay) * 86400);
  assert.equal(holdoutStart(days(1000, 1)), 800, 'one a day: 200 commits is more than 90 days');
  assert.equal(holdoutStart(days(2000, 10)), 1100, 'ten a day: 90 days is more than 200 commits');
  assert.equal(holdoutStart(days(150, 1)), 120, 'a short history keeps commits to train on');
});
