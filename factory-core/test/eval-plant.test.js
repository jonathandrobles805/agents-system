// `factory eval plant`: planted links and decoys copied from the repo's idioms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI, commitAll, git, makeFixture, runCli, tempDir, writeFiles } from './helpers.js';

const root = makeFixture({
  files: {
    'src/lib/chain/a.js': 'export const a = 1;\n',
    'src/lib/chain/b.js': "import { a } from './a';\nexport const b = a;\n",
    'src/lib/chain/c.js': "import { b } from './b';\nexport const c = b;\n",
    'src/services/py/__init__.py': '',
    'src/services/py/tool.py': 'def tool():\n    return 1\n',
    'src/services/py/other.py': 'from .tool import tool\n',
    'src/services/go/go.mod': 'module example.com/svc\n\ngo 1.22\n',
    'src/services/go/api/api.go': 'package api\n\nfunc Handle() {}\n',
    'src/services/go/main.go': 'package main\n\nimport "example.com/svc/api"\n\nfunc main() { api.Handle() }\n',
  },
});
const out = tempDir('plant-out-');

test('eval plant: plants are found, comment decoys never link, Python and Go plants are never silent', async () => {
  const f1 = join(out, 'p1.json');
  const f2 = join(out, 'p2.json');
  const r = runCli(root, ['eval', 'plant', '--seed', '7', '--per-kind', '3', '--out', f1]);
  assert.equal(r.code, 0, r.out);
  assert.equal(runCli(root, ['eval', 'plant', '--seed', '7', '--per-kind', '3', '--out', f2]).code, 0);
  assert.equal(readFileSync(f1, 'utf8'), readFileSync(f2, 'utf8'), 'same seed, same plants, same bytes');
  const p = JSON.parse(readFileSync(f1, 'utf8'));
  assert.equal(git(root, 'status', '--porcelain'), '', 'the repository itself is never touched');

  const imports = p.plants.filter((x) => x.kind === 'import');
  assert.equal(imports.length, 3);
  for (const x of imports) {
    assert.equal(x.outcome, 'found', JSON.stringify(x));
    assert.match(x.file, /factory-plant-import-\d+\.js$/, 'a fresh file name');
    assert.ok(x.idiom_from, 'copied from a real file');
  }
  assert.equal(p.plants.find((x) => x.kind === 'env').outcome, 'found');
  assert.equal(p.plants.find((x) => x.kind === 'event').outcome, 'found');
  for (const d of p.decoys.filter((x) => x.variant !== 'string')) assert.equal(d.linked, false, JSON.stringify(d));
  assert.ok(p.decoys.some((d) => d.variant === 'string'));

  // Python and Go: found with the tree-sitter add-on, flagged unknown without it.
  const expected = await import('web-tree-sitter').then(() => 'found', () => 'unknown');
  const other = p.plants.filter((x) => x.lang !== 'js');
  assert.deepEqual([...new Set(other.map((x) => x.kind))].sort(), ['go-import', 'python-import']);
  for (const x of other) assert.equal(x.outcome, expected, JSON.stringify(x));
  const go = p.plants.find((x) => x.kind === 'go-import');
  assert.equal(go.target, 'src/services/go/api/api.go');
  assert.equal(go.line, 'import _ "example.com/svc/api"');

  const g = runCli(root, ['eval', 'gate', f1]);
  assert.equal(g.code, 1, g.out);
  // Unread plants are flagged unknown, so the gate's only failures are string decoys the scanners still link.
  assert.doesNotMatch(g.out, /silent miss/);
  assert.match(g.out, /decoy \S+ \(string\) linked/);
});

test('eval plant: an impact that flags unread files as unknown passes the gate', () => {
  // Stand-in for the coverage contract: non-JS targets answer "unknown", exit 4;
  // decoys in strings are dropped, as a fixed scanner would.
  const stub = join(out, 'stub.mjs');
  writeFileSync(
    stub,
    `import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
if (args[0] === 'impact' && /\\.(py|go)$/.test(args[1])) {
  console.log(JSON.stringify({ status: 'unknown', candidates: [], unknown: { files: [args[1]] } }));
  process.exitCode = 4;
} else {
  const r = spawnSync(process.execPath, [${JSON.stringify(CLI)}, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (args[0] === 'impact') {
    const j = JSON.parse(r.stdout);
    j.status = 'complete';
    j.candidates = j.candidates.filter((c) => !/factory-decoy/.test(c.file));
    for (const s of Object.keys(j.impacted)) j.impacted[s] = j.impacted[s].filter((c) => !/factory-decoy/.test(c.file));
    console.log(JSON.stringify(j));
  } else process.stdout.write(r.stdout);
  process.exitCode = r.status;
}
`,
  );
  const f = join(out, 'p-stub.json');
  const r = runCli(root, ['eval', 'plant', '--seed', '7', '--per-kind', '3', '--factory', stub, '--out', f]);
  assert.equal(r.code, 0, r.out);
  const p = JSON.parse(readFileSync(f, 'utf8'));
  for (const x of p.plants.filter((y) => y.lang !== 'js')) assert.equal(x.outcome, 'unknown');
  assert.equal(p.summary.decoys_linked, 0);
  const g = runCli(root, ['eval', 'gate', f]);
  assert.equal(g.code, 0, g.out);
  assert.match(g.out, /Gate passed/);
  // One linked decoy is enough to fail.
  p.decoys[0].linked = true;
  writeFileSync(f, JSON.stringify(p));
  const g2 = runCli(root, ['eval', 'gate', f]);
  assert.equal(g2.code, 1);
  assert.match(g2.out, /decoy import-000 .* linked/);
});

test('eval plant: a kind with no idiom in the repo is reported as skipped', () => {
  const plain = makeFixture({ files: { 'src/lib/solo.js': 'export const x = 1;\n' } });
  writeFiles(plain, { 'src/lib/solo2.js': 'export const y = 2;\n' });
  commitAll(plain, 'more');
  const f = join(out, 'p-plain.json');
  const r = runCli(plain, ['eval', 'plant', '--out', f]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /go-import: skipped/);
  assert.ok(!JSON.parse(readFileSync(f, 'utf8')).plants.some((x) => x.kind === 'go-import'));
});
