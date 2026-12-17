import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap, serialize } from '../lib/map/build.js';
import { facts } from '../lib/intake/facts.js';
import xproc from '../lib/map/packs/xproc/pack.js';
import { cleanup, makeFixture, runCli } from './helpers.js';

const FILES = {
  'src/services/types.ts': [
    'export interface Payment {',
    '  amount?: number | null;',
    "  currency: 'EUR';",
    '}',
    'export const MAX_ROWS = 50;',
    '',
  ].join('\n'),
  'src/services/fees.py': 'class Fees:\n    fee: Optional[Decimal] = None\n',
  'src/services/wallet.go': 'package wallet\n\ntype Wallet struct {\n\tBalance *big.Int\n}\n',
  'src/api/schema.graphql': 'type Order {\n  total: Money!\n  note: String\n}\n',
  // Declared twice: a name the facts must list, not pick.
  'src/lib/a.js': 'export function shared() {}\n',
  'src/lib/b.js': 'export function shared() {}\n',
  // A method whose parameters go on over several lines.
  'src/services/history-store.ts': 'export class HistoryStore {\n  async findRows(\n    limit: number,\n  ): Promise<number[]> {\n    return [];\n  }\n}\n',
  // Neither an import nor a local variable declares a name.
  'src/ui/uses.ts': "import type { Payment } from '../services/types';\nexport function f() {\n  const shared = 1;\n}\n",
  // A runtime message channel of a browser extension (the xproc pack): a node, not a file.
  'manifest.json': { manifest_version: 3 },
  'src/ui/ping.ts': "chrome.runtime.sendMessage({ type: 'getReady' });\n",
  'src/services/pong.ts': "chrome.runtime.onMessage.addListener((msg) => msg.type === 'getReady');\n",
  // A dynamic load in scope: impact on backend files is partial.
  'src/services/loader.js': 'export const load = (name) => import(name);\n',
};

function fixture(t, extra = {}) {
  const root = makeFixture({ files: { ...FILES, ...extra } });
  mkdirSync(join(root, 'factory/map'), { recursive: true });
  writeFileSync(join(root, 'factory/map/map.json'), serialize(buildMap(root, { packs: [xproc] })));
  t.after(() => cleanup(root));
  return root;
}

const SOURCE = /^verified: (factory .+|[^\s:]+:\d+)$/;
const byName = (r, name) => r.names.find((n) => n.name === name);

test('intake facts: names match map ids by exact id, path suffix and identifier; ambiguity is listed, not guessed', (t) => {
  const r = facts(fixture(t), ['route:/api/history', 'services/history-service.js', 'listHistory', 'HISTORY_TTL', 'getReady', 'shared', 'Payment', 'findRows', 'nope']);
  const ids = (n) => byName(r, n).matches.map((m) => m.id);
  assert.deepEqual(ids('route:/api/history'), ['route:/api/history']);
  assert.equal(byName(r, 'route:/api/history').matches[0].how, 'exact');
  assert.deepEqual(ids('services/history-service.js'), ['src/services/history-service.js']);
  assert.equal(byName(r, 'services/history-service.js').matches[0].how, 'path-suffix');
  assert.deepEqual(byName(r, 'listHistory').matches, [{ id: 'src/services/history-service.js', how: 'identifier', source: 'verified: src/services/history-service.js:3' }]);
  assert.deepEqual(ids('HISTORY_TTL'), ['env:HISTORY_TTL']);
  assert.deepEqual(ids('getReady'), ['channel:message:type=getReady']);
  assert.equal(byName(r, 'shared').status, 'ambiguous');
  assert.deepEqual(ids('shared'), ['src/lib/a.js', 'src/lib/b.js']);
  assert.deepEqual(ids('Payment'), ['src/services/types.ts']);
  assert.deepEqual(byName(r, 'findRows').matches, [{ id: 'src/services/history-store.ts', how: 'field', source: 'verified: src/services/history-store.ts:2' }]);
  assert.ok(!r.consumers.targets.includes('src/lib/a.js'), 'no impact is run on a guess');
  assert.equal(byName(r, 'nope').status, 'unmatched');
});

test('intake facts: consumers come from one factory impact on the matched ids, outside ones from consumers.json, and partial answers become items to confirm', (t) => {
  const c = facts(fixture(t), ['listHistory', 'route:/api/history']).consumers;
  assert.equal(c.source, 'verified: factory impact src/services/history-service.js route:/api/history');
  assert.ok(c.in_repo.some((f) => f.file === 'src/api/history.js' && /imports/.test(f.reason) && f.at), JSON.stringify(c.in_repo));
  assert.equal(c.status, 'partial');
  assert.ok(c.to_confirm.some((x) => x.item === 'src/services/loader.js'), JSON.stringify(c.to_confirm));
  assert.deepEqual(c.outside.map((o) => [o.consumer, o.source]), [['consumer:mobile-app', 'verified: factory/map/consumers.json:3']]);
});

test('intake facts: up to 50 consumers in all, every file is named and nothing is counted', (t) => {
  const root = fixture(t, {
    'src/services/index.js': "export { listHistory } from './history-service';\nexport { fmt } from '../lib/format';\n",
    'src/services/history-view.js': "import router from '../api/history';\nexport default router;\n",
    'src/api/history.test.js': "import router from './history';\ntest('x', () => router);\n",
    'src/ui/fmt.test.js': "import { fmt } from '../services';\ntest('x', () => fmt);\n",
  });
  const c = facts(root, ['listHistory']).consumers;
  const j = JSON.parse(runCli(root, ['impact', 'src/services/history-service.js', '--json']).out);
  assert.deepEqual(c.in_repo.map((f) => f.file), Object.values(j.impacted).flat().map((f) => f.file).sort());
  assert.ok(c.in_repo.some((f) => f.file === 'src/ui/fmt.test.js'));
  assert.deepEqual(c.more, []);
});

test('intake facts: past 50 consumers, must_review, impact\'s 30 top-ranked, the targets\' folder and every test that uses a target or a direct consumer are named; the rest is counted per section', (t) => {
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`src/ui/many/m${String(i).padStart(2, '0')}.js`, "import { listHistory } from '../../services/history-service';\nexport const v = listHistory;\n"]));
  // a test in the target's folder, and a test of a direct consumer, both ranked low, are still named
  const root = fixture(t, { ...many, 'src/services/routes.e2e.test.js': "import router from '../api/history';\ntest('x', () => router);\n", 'src/ui/many/m59.test.js': "import { v } from './m59';\ntest('x', () => v);\n" });
  const c = facts(root, ['listHistory']).consumers;
  const j = JSON.parse(runCli(root, ['impact', 'src/services/history-service.js', '--json']).out);
  const impacted = Object.values(j.impacted).flat().map((f) => f.file);
  const top = new Set([...j.must_review.map((m) => m.file), ...j.candidates.map((x) => x.file).filter((f) => impacted.includes(f)).slice(0, 30)]);
  const named = c.in_repo.map((f) => f.file);
  assert.ok(!top.has('src/ui/many/m59.test.js'), 'the test is below the cut');
  for (const f of ['src/services/routes.e2e.test.js', 'src/ui/many/m59.test.js']) assert.ok(named.includes(f), named.join('\n'));
  assert.ok(named.every((f) => top.has(f) || f.startsWith('src/services/') || f.endsWith('.test.js')), named.join('\n'));
  assert.ok(named.filter((f) => f.startsWith('src/ui/many/')).length < 60);
  assert.equal(named.length + c.more.reduce((n, m) => n + m.files, 0), impacted.length);
});

test('intake facts: past 30, files impact could not read are counted per reason, unresolved callers per kind and text mentions per folder', (t) => {
  const rb = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`src/services/r${i}.rb`, '# history-service\ndef r\n  1\nend\n']));
  const c = facts(fixture(t, rb), ['listHistory']).consumers;
  assert.deepEqual(c.to_confirm.filter((x) => /\.rb|not fully read|mentions/.test(x.item)), [
    { item: '35 files not fully read', why: 'dynamic-import: 1, no-extractor-for-language: 34' },
    { item: '31 text mentions with no link', why: 'src/services: 31' },
  ]);
});

test('intake facts: risk tags of the reached sections, from the cards', (t) => {
  const r = facts(fixture(t), ['canRead']);
  assert.deepEqual(r.risk_tags, [{ tag: 'auth', files: ['src/security/permissions.js'], source: 'verified: factory impact src/security/permissions.js' }]);
});

test('intake facts: contract rows give the declared type, nullable and a literal example with file:line', (t) => {
  const r = facts(fixture(t), ['amount', 'currency', 'MAX_ROWS', 'fee', 'Balance', 'total', 'note', 'listHistory']);
  const row = (n) => {
    const { name, type, nullable, example, source } = r.contract.find((x) => x.name === n);
    return { name, type, nullable, example, source };
  };
  assert.deepEqual(row('amount'), { name: 'amount', type: 'number | null', nullable: true, example: null, source: 'verified: src/services/types.ts:2' });
  assert.deepEqual(row('currency'), { name: 'currency', type: "'EUR'", nullable: false, example: "'EUR'", source: 'verified: src/services/types.ts:3' });
  assert.deepEqual(row('MAX_ROWS'), { name: 'MAX_ROWS', type: null, nullable: null, example: '50', source: 'verified: src/services/types.ts:5' });
  assert.deepEqual(row('fee'), { name: 'fee', type: 'Optional[Decimal]', nullable: true, example: 'None', source: 'verified: src/services/fees.py:2' });
  assert.deepEqual(row('Balance'), { name: 'Balance', type: '*big.Int', nullable: true, example: null, source: 'verified: src/services/wallet.go:4' });
  assert.deepEqual(row('total'), { name: 'total', type: 'Money!', nullable: false, example: null, source: 'verified: src/api/schema.graphql:2' });
  assert.equal(row('note').nullable, true);
  assert.equal(row('listHistory').type, null, 'a function with no declared type has none');
});

test('intake facts: compatibility of a proposed change follows the rule table and names the consumers it breaks', (t) => {
  const root = fixture(t);
  const compat = (change, names = []) => facts(root, names, { change }).compatibility;
  const remove = compat('remove:listHistory');
  assert.equal(remove.verdict, 'breaking');
  assert.deepEqual(remove.breaks.map((b) => b.file), ['src/api/history.js'], 'only consumers that use the name');
  assert.equal(compat('rename:listHistory:listAll', ['listHistory']).verdict, 'breaking');
  assert.equal(compat('type:amount:string').verdict, 'breaking');
  assert.equal(compat('type:amount:number | null').verdict, 'none');
  const add = compat('add:refundId');
  assert.equal(add.verdict, 'additive');
  assert.match(compat('add:MAX_ROWS').note, /already declared at src\/services\/types\.ts:5/);
  assert.equal(compat('remove:shared').breaks, null, 'an ambiguous name breaks an unknown set, never none');
});

test('intake facts: the command prints text and --json, every fact tagged so it can be pasted into goal.md', (t) => {
  const root = fixture(t);
  const j = runCli(root, ['intake', 'facts', 'listHistory', 'route:/api/history', '--change', 'remove:listHistory', '--json']);
  assert.equal(j.code, 0, j.out);
  const r = JSON.parse(j.out);
  const sources = [
    ...r.names.flatMap((n) => n.matches.map((m) => m.source)),
    r.consumers.source,
    ...r.consumers.outside.map((o) => o.source),
    ...r.risk_tags.map((x) => x.source),
    ...r.contract.map((x) => x.source),
    r.compatibility.source,
  ];
  for (const s of sources) assert.match(s, SOURCE);
  const text = runCli(root, ['intake', 'facts', 'listHistory', 'shared']);
  assert.equal(text.code, 0, text.out);
  assert.match(text.out, /\[verified: src\/services\/history-service\.js:3\]/);
  assert.match(text.out, /shared: AMBIGUOUS \(2\).*\[open: which of these is meant\?\]/s);
  assert.equal(runCli(root, ['intake', 'facts', 'x', '--change', 'drop:x']).code, 1);
});
