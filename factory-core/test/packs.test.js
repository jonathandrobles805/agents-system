// The shared pack interface: framework and language producers add links to the
// one map without touching build.js. The example pack here exists only for the
// tests; the shipped packs have their own test files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, serialize } from '../lib/map/build.js';
import { PACKS, formatPacks, listPacks, validatePack } from '../lib/map/packs/index.js';
import { impact } from '../lib/impact.js';
import { baseSections, cleanup, makeFixture, runCli, writeFiles } from './helpers.js';

// A file-based routing pack: every pages/api/<name>.js file defines route:/api/<name>.
const examplePack = {
  id: 'example-pages',
  version: 1,
  detect(ctx) {
    const pkg = ctx.read('package.json');
    if (!pkg || !JSON.parse(pkg).dependencies?.['example-framework']) return null;
    return ['package.json:dependencies.example-framework'];
  },
  produce(ctx) {
    const nodes = {};
    const edges = [];
    const coverage = {};
    const unresolved = [];
    for (const f of ctx.files) {
      const m = /^pages\/api\/(.+)\.js$/.exec(f);
      if (!m) continue;
      const code = ctx.code(f);
      if (m[1].startsWith('[')) {
        unresolved.push({ from: f, kind: 'unresolved-call', at: `${f}:1`, detail: 'catch-all page' });
        continue;
      }
      const id = `route:/api/${m[1]}`;
      nodes[id] = { kind: 'route', methods: ['GET'] };
      edges.push({ from: f, to: id, type: 'defines', at: `${f}:1`, confidence: 0.9, method: 'GET' });
      assert.ok(code.includes('export'));
    }
    // A language producer can raise a file it reads to syntactic.
    for (const f of ctx.files) if (f.endsWith('.page')) coverage[f] = { read: 'syntactic' };
    return { nodes, edges, coverage, unresolved };
  },
};

const files = {
  'package.json': '{ "name": "fixture-platform", "private": true, "dependencies": { "example-framework": "1" } }\n',
  'pages/api/orders.js': 'export default function handler() {}\n',
  'pages/api/[...all].js': 'export default function handler() {}\n',
  'src/ui/orders.js': "export const load = () => fetch('/api/orders');\n",
  'src/ui/view.page': 'a view the example pack reads\n',
};
const sections = () => {
  const s = baseSections();
  s.sections.api.paths.push('pages/**');
  return s;
};

test('packs: every shipped pack is valid', () => {
  assert.deepEqual(PACKS.map((p) => p.id), ['analytics', 'go', 'medusa', 'nextjs', 'openapi', 'python', 'rpc-dotted', 'solidity', 'xproc']);
  for (const p of PACKS) assert.deepEqual(validatePack(p), []);
});

test('packs: the pack contract is validated', () => {
  assert.deepEqual(validatePack(examplePack), []);
  assert.ok(validatePack({ id: 'Bad Id', detect() {}, produce() {} }).some((e) => /id/.test(e)));
  assert.ok(validatePack({ id: 'x' }).some((e) => /detect/.test(e)));
});

test('packs: output is merged into the one map with producer and confidence on every edge', (t) => {
  const root = makeFixture({ files, sections: sections() });
  t.after(() => cleanup(root));
  const m = buildMap(root, { packs: [examplePack] });
  for (const e of m.edges) {
    assert.equal(typeof e.producer, 'string', JSON.stringify(e));
    assert.ok(e.confidence > 0 && e.confidence <= 1, JSON.stringify(e));
    assert.ok(e.at, JSON.stringify(e));
  }
  const def = m.edges.find((e) => e.to === 'route:/api/orders' && e.type === 'defines');
  assert.equal(def.producer, 'pack:example-pages@1');
  assert.equal(def.confidence, 0.9);
  // Core caller matching sees routes a pack defines.
  const call = m.edges.find((e) => e.from === 'src/ui/orders.js' && e.to === 'route:/api/orders');
  assert.equal(call.producer, 'core');
  assert.equal(m.edges.find((e) => e.type === 'imports').producer, 'core');
  assert.equal(m.edges.find((e) => e.type === 'declared').producer, 'declared');
  // Coverage and unresolved from the pack.
  assert.equal(m.nodes['src/ui/view.page'].read, 'syntactic');
  assert.equal(m.nodes['src/ui/view.page'].extractor, 'pack:example-pages@1');
  assert.deepEqual(m.nodes['pages/api/[...all].js'].partial, ['unresolved-call']);
  assert.ok(m.unresolved.some((u) => u.producer === 'pack:example-pages@1' && u.kind === 'unresolved-call'));
  assert.deepEqual(m.packs, [{ id: 'example-pages', version: 1, status: 'ran', evidence: ['package.json:dependencies.example-framework'], counts: { nodes: 1, edges: 1, coverage: 1, unresolved: 1 } }]);
  // Impact on the page file reaches the caller through the pack's route.
  const r = impact(root, ['pages/api/orders.js'], { map: m });
  assert.ok(r.candidates.some((c) => c.file === 'src/ui/orders.js'));
});

test('packs: read the import tables and resolved paths the core already has, and cannot change them', (t) => {
  const root = makeFixture({ files: { ...files, 'src/ui/types.ts': 'export type Order = { id: string };\n', 'src/ui/view.ts': "import type { Order } from './types';\nimport { load } from './orders.js';\nexport const v: Order = load();\n" }, sections: sections() });
  t.after(() => cleanup(root));
  let seen;
  const reader = {
    id: 'reader',
    detect: () => ['always'],
    produce(ctx) {
      seen = Object.fromEntries(ctx.imports('src/ui/view.ts'));
      ctx.resolve('src/ui/view.ts', './types').push('src/ui/orders.js');
      return {};
    },
  };
  const m = buildMap(root, { packs: [reader] });
  assert.equal(m.packs[0].status, 'error', 'a pack that writes to the core view fails safe');
  assert.deepEqual(seen, { Order: { spec: './types', imported: 'Order', type: true }, load: { spec: './orders.js', imported: 'load' } });
});

test('packs: run in a fixed order, so the order they are given in does not matter', (t) => {
  const root = makeFixture({ files, sections: sections() });
  t.after(() => cleanup(root));
  const other = { id: 'aaa-other', detect: () => ['always'], produce: () => ({ edges: [{ from: 'src/ui/orders.js', to: 'pages/api/orders.js', type: 'renders', at: 'src/ui/orders.js:1', confidence: 0.5 }] }) };
  assert.equal(serialize(buildMap(root, { packs: [examplePack, other] })), serialize(buildMap(root, { packs: [other, examplePack] })));
  assert.deepEqual(buildMap(root, { packs: [examplePack, other] }).packs.map((p) => p.id), ['aaa-other', 'example-pages']);
});

test('packs: an undetected pack does not run; a disabled one is reported; a broken one fails safe', (t) => {
  const root = makeFixture({ sections: sections() });
  t.after(() => cleanup(root));
  assert.deepEqual(buildMap(root, { packs: [examplePack] }).packs, []);

  writeFiles(root, { ...files, 'factory/map/settings.json': { packs: { disable: ['example-pages'] } } });
  const off = buildMap(root, { packs: [examplePack] });
  assert.equal(off.packs[0].status, 'disabled');
  assert.ok(!off.nodes['route:/api/orders']);

  writeFiles(root, { 'factory/map/settings.json': {} });
  const broken = { id: 'broken', detect: () => ['x'], produce: () => ({ edges: [{ from: 'src/ui/orders.js', to: 'nowhere', type: 'calls' }] }) };
  const thrower = { id: 'thrower', detect: () => ['x'], produce: () => { throw new Error('boom'); } };
  const m = buildMap(root, { packs: [broken, thrower] });
  assert.equal(m.packs.find((p) => p.id === 'broken').status, 'error');
  assert.match(m.packs.find((p) => p.id === 'broken').error, /edge 0: needs "at"/);
  assert.equal(m.packs.find((p) => p.id === 'thrower').error, 'boom');
  assert.ok(!m.edges.some((e) => e.to === 'nowhere'), 'a broken pack adds nothing');
  // A pack that failed makes every answer partial.
  const r = impact(root, ['src/api/history.js'], { map: m });
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.unknown.pack_errors.map((p) => p.id), ['broken', 'thrower']);
});

test('packs: factory packs lists each detected pack with its evidence and counts', async (t) => {
  const root = makeFixture({ files, sections: sections() });
  t.after(() => cleanup(root));
  const text = formatPacks(await listPacks(root, { packs: [examplePack] }));
  assert.match(text, /example-pages@1 {2}ran/);
  assert.match(text, /evidence: package\.json:dependencies\.example-framework/);
  assert.match(text, /1 node\(s\), 1 link\(s\), 1 coverage state\(s\), 1 unresolved/);
  const cli = runCli(root, ['packs']);
  assert.equal(cli.code, 0, cli.out);
  assert.match(cli.out, new RegExp(`No pack detected \\(${PACKS.length} available\\)`));
  assert.deepEqual(JSON.parse(runCli(root, ['packs', '--json']).out), []);
});
