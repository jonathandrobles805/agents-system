// Precision audits (`eval sample`, `eval score`), the SCIP oracle
// (`eval scip-check`) and the precision rule of `eval gate`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, runCli, tempDir, writeFiles } from './helpers.js';
import { compareScip, fields, readScip } from '../lib/eval/scip.js';

const out = tempDir('audit-out-');
const readJsonl = (p) => readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const writeJsonl = (p, xs) => writeFileSync(p, xs.map((x) => JSON.stringify(x)).join('\n') + '\n');

test('eval sample/score: stratified sample, labels keyed by link identity carry across versions', () => {
  const root = makeFixture();
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const labels = join(out, 'audit.jsonl');
  const r = runCli(root, ['eval', 'sample', '--labels', labels, '--per-type', '2', '--seed', '1']);
  assert.equal(r.code, 0, r.out);
  const first = readJsonl(labels);
  const byType = {};
  for (const e of first) byType[e.type] = (byType[e.type] || 0) + 1;
  assert.ok(byType.imports === 2, JSON.stringify(byType));
  for (const n of Object.values(byType)) assert.ok(n <= 2);
  for (const e of first) {
    assert.match(e.key, /^[0-9a-f]{64}$/);
    assert.equal(e.label, null);
    assert.ok(typeof e.line === 'string');
  }
  // Same seed, same sample.
  const again = join(out, 'again.jsonl');
  runCli(root, ['eval', 'sample', '--labels', again, '--per-type', '2', '--seed', '1']);
  assert.equal(readFileSync(again, 'utf8'), readFileSync(labels, 'utf8'));

  // Unlabelled samples fail the gate.
  const score0 = join(out, 'p0.json');
  assert.equal(runCli(root, ['eval', 'score', '--labels', labels, '--out', score0]).code, 0);
  const g0 = runCli(root, ['eval', 'gate', score0]);
  assert.equal(g0.code, 1);
  assert.match(g0.out, /not labelled yet/);

  // Label everything real, except one fake import.
  const labelled = first.map((e) => ({ ...e, label: 'real', ...(e.double ? { label2: 'real' } : {}) }));
  labelled.find((e) => e.type === 'imports').label = 'fake';
  writeJsonl(labels, labelled);
  const score1 = join(out, 'p1.json');
  assert.equal(runCli(root, ['eval', 'score', '--labels', labels, '--out', score1]).code, 0);
  const s1 = JSON.parse(readFileSync(score1, 'utf8'));
  assert.equal(s1.kind, 'precision');
  assert.equal(s1.types.imports.precision, 0.5);
  assert.equal(s1.types.imports.fake, 1);
  const g1 = runCli(root, ['eval', 'gate', score1]);
  assert.equal(g1.code, 1);
  assert.match(g1.out, /"imports" precision 0.5 \(1\/2\) below 0.95/);

  // A new version: one more import. Old labels stay; only the new link is new.
  writeFiles(root, { 'src/ui/extra.js': "import { fmt } from '../lib/format';\nexport const e = fmt;\n" });
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const r2 = runCli(root, ['eval', 'sample', '--labels', labels, '--per-type', '3', '--seed', '1']);
  assert.equal(r2.code, 0, r2.out);
  const second = readJsonl(labels);
  for (const e of labelled) assert.equal(second.find((x) => x.key === e.key).label, e.label, 'labels carried over');
  assert.equal(second.filter((e) => e.type === 'imports').length, 3);
  assert.equal(second.filter((e) => e.type === 'imports' && e.label === null).length, 1);

  // Bad labels are rejected with the line number.
  writeJsonl(labels, [{ ...second[0], label: 'maybe' }]);
  const bad = runCli(root, ['eval', 'score', '--labels', labels]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /audit\.jsonl:1: label must be one of real, fake, unclear/);
});

test('eval sample --misses: unexplained replay misses go to the audit, giving the tangled rate', () => {
  const root = makeFixture();
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const results = {
    kind: 'replay',
    instances: [
      { commit: 'c1', seed: 's.js', truth: [{ file: 'a.js', cause: 'unexplained' }, { file: 'b.js', cause: 'unread' }], ranks: { tool: [null, null] } },
      { commit: 'c2', seed: 's.js', truth: [{ file: 'c.js', cause: 'unexplained' }, { file: 'd.js' }], ranks: { tool: [null, 3] } },
    ],
  };
  const rf = join(out, 'scores.json');
  writeFileSync(rf, JSON.stringify(results));
  const labels = join(out, 'misses.jsonl');
  assert.equal(runCli(root, ['eval', 'sample', '--labels', labels, '--per-type', '2', '--misses', rf]).code, 0);
  const xs = readJsonl(labels);
  const ms = xs.filter((e) => e.set === 'miss');
  assert.deepEqual(ms.map((m) => m.file).sort(), ['a.js', 'c.js']);
  writeJsonl(labels, xs.map((e) => (e.set === 'miss' ? { ...e, label: e.file === 'a.js' ? 'tangled' : 'real' } : { ...e, label: 'real' })));
  const sf = join(out, 'misses-score.json');
  assert.equal(runCli(root, ['eval', 'score', '--labels', labels, '--out', sf]).code, 0);
  const s = JSON.parse(readFileSync(sf, 'utf8'));
  assert.equal(s.misses.tangled_rate, 0.5);
  assert.equal(s.misses.wilson95.length, 2);
  assert.equal(s.misses.labelled, 2);
});

// ---------- a tiny protobuf writer, for SCIP fixtures ----------
const varint = (n) => {
  const b = [];
  do {
    let x = n % 128;
    n = Math.floor(n / 128);
    if (n) x |= 128;
    b.push(x);
  } while (n);
  return Buffer.from(b);
};
const tag = (f, w) => varint(f * 8 + w);
const bytes = (f, buf) => Buffer.concat([tag(f, 2), varint(buf.length), buf]);
const strf = (f, s) => bytes(f, Buffer.from(s, 'utf8'));
const num = (f, n) => Buffer.concat([tag(f, 0), varint(n)]);
const occ = (line, symbol, roles = 0) => Buffer.concat([bytes(1, Buffer.concat([varint(line), varint(0), varint(5)])), strf(2, symbol), roles ? num(3, roles) : Buffer.alloc(0)]);
const doc = (path, occs) => Buffer.concat([strf(1, path), ...occs.map((o) => bytes(2, o)), strf(4, 'TypeScript'), num(6, 1)]);
const index = (docs) => Buffer.concat([bytes(1, strf(2, 'meta')), ...docs.map((d) => bytes(2, d))]);

const sym = (s) => `scip-typescript npm pkg 1.0 ${s}`;
const scipFixture = () =>
  index([
    doc('src/a.ts', [occ(0, sym('src/b.ts/thing.'), 0), occ(3, 'local 1', 1), occ(4, sym('src/c.ts/other.'))]),
    doc('src/index.ts', [occ(0, sym('src/b.ts/thing.'))]), // export { thing } from './b'
    doc('src/b.ts', [occ(0, sym('src/b.ts/thing.'), 1)]),
    doc('src/c.ts', [occ(0, sym('src/c.ts/other.'), 1)]),
    doc('src/d.ts', [occ(0, sym('src/d.ts/unused.'), 1)]),
  ]);

test('scip reader: documents, occurrences, packed ranges, roles; unknown fields skipped', () => {
  const ix = readScip(scipFixture());
  assert.equal(ix.documents.length, 5);
  assert.equal(ix.documents[1].occurrences.length, 1);
  const a = ix.documents[0];
  assert.equal(a.path, 'src/a.ts');
  assert.equal(a.language, 'TypeScript');
  assert.equal(a.occurrences[2].line, 4);
  assert.equal(a.occurrences[1].roles, 1);
  assert.equal(a.occurrences[1].symbol, 'local 1');
  // Groups (wire type 3) are not part of SCIP and are rejected clearly.
  assert.throws(() => fields(Buffer.from([0x0b]), 0, 1, () => {}), /unsupported protobuf wire type 3/);
  assert.throws(() => readScip(Buffer.from([0x12, 0x05, 0x01])), /runs past/);
});

test('scip compare: barrels collapsed, disagreements listed at file:line', () => {
  const map = {
    edges: [
      { from: 'src/a.ts', to: 'src/index.ts', type: 'imports', at: 'src/a.ts:1' }, // barrel...
      { from: 'src/index.ts', to: 'src/b.ts', type: 'imports', at: 'src/index.ts:1' }, // ...to b
      { from: 'src/a.ts', to: 'src/d.ts', type: 'imports', at: 'src/a.ts:2' }, // nothing used from d
      { from: 'src/a.ts', to: 'src/b.ts', type: 'calls', at: 'src/a.ts:9' }, // not an import: ignored
    ],
  };
  const r = compareScip(map, readScip(scipFixture()));
  const ts = r.by_language.typescript;
  assert.equal(ts.scip_edges, 3); // a->b, a->c, index->b
  assert.equal(ts.scip_found, 2); // a->b through the barrel, index->b directly
  assert.equal(ts.recall, 0.6667);
  assert.equal(ts.map_edges, 3);
  assert.equal(ts.map_confirmed, 2); // a->index (the barrel leads to b), index->b; not a->d
  assert.deepEqual(r.scip_only, [{ from: 'src/a.ts', to: 'src/c.ts', at: 'src/a.ts:5' }]);
  assert.deepEqual(r.map_only.map((d) => d.at), ['src/a.ts:2']);
});

test('eval scip-check CLI on a real map', () => {
  const root = makeFixture();
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const p = join(out, 'index.scip');
  writeFileSync(
    p,
    index([
      doc('src/ui/history.js', [occ(0, sym('src/lib/format.js/fmt.'))]),
      doc('src/lib/format.js', [occ(0, sym('src/lib/format.js/fmt.'), 1)]),
    ]),
  );
  const f = join(out, 'scip.json');
  const r = runCli(root, ['eval', 'scip-check', '--scip', p, '--out', f]);
  assert.equal(r.code, 0, r.out);
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.equal(s.by_language.typescript.recall, 1);
  assert.equal(s.by_language.typescript.precision, 1);
  assert.match(r.out, /recall 1 \(1\/1 SCIP edges\)/);
  assert.equal(runCli(root, ['eval', 'gate', f]).code, 0, 'informational for the gate');
});
