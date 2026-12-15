import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, serialize } from '../lib/map/build.js';
import { buildCochange } from '../lib/map/cochange.js';
import { cleanup, commitAll, makeFixture, runCli, writeFiles } from './helpers.js';

const has = (map, from, to, type) => map.edges.some((e) => e.from === from && e.to === to && e.type === type);
const edge = (map, from, to, type) => map.edges.find((e) => e.from === from && e.to === to && e.type === type);

test('map: imports (relative, index, alias)', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(has(m, 'src/api/index.js', 'src/api/history.js', 'imports'));
  assert.ok(has(m, 'src/api/history.js', 'src/security/permissions.js', 'imports'));
  assert.ok(has(m, 'src/services/history-service.js', 'src/events/index.js', 'imports'), 'folder import resolves to index.js');
  assert.ok(has(m, 'src/ui/history.js', 'src/lib/format.js', 'imports'), '@/ alias resolves to src/');
  assert.ok(!m.edges.some((e) => e.type === 'imports' && e.to === 'express'), 'packages are not files');
  assert.equal(edge(m, 'src/api/index.js', 'src/api/history.js', 'imports').at, 'src/api/index.js:2');
  assert.equal(m.nodes['src/ui/history.js'].section, 'ui');
  assert.equal(m.nodes['src/ui/history.test.js'].section, 'quality');
});

test('map: routes with mount prefix, callers, commented calls ignored', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.equal(m.nodes['route:/api/history']?.kind, 'route');
  assert.deepEqual(m.nodes['route:/api/history'].methods, ['GET']);
  assert.ok(m.nodes['route:/api/history/:param'], 'parameter route normalized');
  assert.ok(has(m, 'src/api/history.js', 'route:/api/history', 'defines'));
  assert.ok(has(m, 'src/api/history.js', 'route:/api/history/:param', 'defines'));
  assert.ok(!m.nodes['route:/history'], 'the prefix is applied, not the bare path');
  assert.equal(edge(m, 'src/ui/history.js', 'route:/api/history', 'calls').at, 'src/ui/history.js:3');
  assert.ok(has(m, 'src/ui/widget.js', 'route:/api/history/:param', 'calls'), 'template literal with ${BASE} prefix');
  assert.ok(!m.edges.some((e) => e.from === 'src/ui/old.js'), 'commented-out calls create no link');
  assert.ok(!m.edges.some((e) => e.from === 'src/api/history.js' && e.type === 'calls'), 'a route file does not call itself');
});

test('map: env vars from code and .env.example only, never .env', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(has(m, 'src/services/history-service.js', 'env:HISTORY_TTL', 'reads'));
  assert.ok(has(m, '.env.example', 'env:HISTORY_TTL', 'declares'));
  assert.ok(has(m, '.env.example', 'env:DATABASE_URL', 'declares'));
  assert.ok(!m.edges.some((e) => e.from === '.env'), 'the real .env is never read');
  assert.ok(!m.nodes['env:SECRET_KEY']);
});

test('map: tables, events, consumers, declared links', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(has(m, 'prisma/schema.prisma', 'table:history', 'declares'));
  assert.ok(has(m, 'src/services/history-service.js', 'table:history', 'uses-table'));
  assert.ok(has(m, 'src/services/history-service.js', 'event:history.updated', 'emits'));
  assert.ok(has(m, 'src/events/listeners.js', 'event:history.updated', 'listens'));
  assert.equal(m.nodes['consumer:mobile-app'].kind, 'consumer');
  assert.ok(has(m, 'consumer:mobile-app', 'route:/api/history', 'calls'));
  assert.ok(has(m, 'docs/api.md', 'src/api/history.js', 'declared'));
});

test('map: same code gives byte-identical output', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  assert.equal(serialize(buildMap(root)), serialize(buildMap(root)));
});

test('map: CLI build, check passes, check fails after a code change', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const b = runCli(root, ['map', 'build']);
  assert.equal(b.code, 0, b.out);
  const ok = runCli(root, ['map', 'check']);
  assert.equal(ok.code, 0, ok.out);
  writeFiles(root, { 'src/ui/history.js': "export const f = () => fetch('/api/history/5');\n" });
  const stale = runCli(root, ['map', 'check']);
  assert.equal(stale.code, 1, stale.out);
  assert.match(stale.out, /out of date/);
});

test('cochange: files changed together are found', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  for (let i = 0; i < 3; i++) {
    writeFiles(root, {
      'src/ui/history.js': `export const v${i} = ${i};\n`,
      'src/ui/widget.js': `export const w${i} = ${i};\n`,
    });
    commitAll(root, `together ${i}`);
  }
  const map = buildMap(root);
  const c = buildCochange(root, map.nodes);
  const pair = c.pairs.find((p) => p.a === 'src/ui/history.js' && p.b === 'src/ui/widget.js');
  assert.ok(pair, JSON.stringify(c.pairs.slice(0, 5)));
  assert.ok(pair.together >= 3);
  assert.equal(runCli(root, ['map', 'cochange']).code, 1, 'cochange needs a built map');
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const cli = runCli(root, ['map', 'cochange']);
  assert.equal(cli.code, 0, cli.out);
});
