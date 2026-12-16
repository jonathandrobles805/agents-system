// Barrel files: named imports are followed through re-exports to the file that
// defines the name (ECMA-262 ResolveExport), and impact does not pass through a
// barrel to every one of its importers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { buildMap, serialize } from '../lib/map/build.js';
import { impact } from '../lib/impact.js';
import { PKG, tempDir, writeFiles } from './helpers.js';

function repo(files) {
  const root = tempDir('barrels-');
  writeFiles(root, {
    'factory/sections.json': { version: 1, sections: { all: { paths: ['**'] } } },
    'factory/cards/all.json': { section: 'all', owner_agent: 'a', purpose: 'p', skills: [], verify: ['t'] },
    ...files,
  });
  return root;
}
const imports = (m, from) => m.edges.filter((e) => e.from === from && e.type === 'imports');
const edge = (m, from, to) => imports(m, from).find((e) => e.to === to);

const CHAIN = {
  'src/leaf.ts': 'export const x = 1;\nexport function y() {}\n',
  'src/other.ts': 'export const z = 1;\nexport default 5;\n',
  'src/inner.ts': "export { x as renamed } from './leaf';\n",
  'src/index.ts': "export * from './inner';\nexport * from './other';\nexport { y } from './leaf';\nexport * as ns from './other';\nexport const own = 1;\n",
};

test('barrels: named imports point at the defining file through export * and export { } from', () => {
  const m = buildMap(repo({ ...CHAIN, 'src/use.ts': "import { renamed, z, y } from './index';\n" }));
  assert.deepEqual(edge(m, 'src/use.ts', 'src/leaf.ts'), {
    from: 'src/use.ts', to: 'src/leaf.ts', type: 'imports', at: 'src/use.ts:1',
    names: ['renamed', 'y'], res: 'exact', via: ['src/index.ts', 'src/inner.ts'], producer: 'core', confidence: 1,
  });
  assert.deepEqual(edge(m, 'src/use.ts', 'src/other.ts').names, ['z']);
  assert.equal(edge(m, 'src/use.ts', 'src/index.ts').weak, true, 'the barrel edge is kept, weak');
});

test('barrels: a name the barrel declares itself is an exact link to the barrel', () => {
  const m = buildMap(repo({ ...CHAIN, 'src/use.ts': "import { own } from './index';\n" }));
  const e = edge(m, 'src/use.ts', 'src/index.ts');
  assert.equal(e.res, 'exact');
  assert.equal(e.weak, undefined);
});

test('barrels: export * as ns gives a namespace link to the module', () => {
  const m = buildMap(repo({ ...CHAIN, 'src/use.ts': "import { ns } from './index';\n" }));
  assert.equal(edge(m, 'src/use.ts', 'src/other.ts').res, 'namespace');
});

test('barrels: default never comes through export *, it falls back to the barrel with the reason', () => {
  const m = buildMap(repo({ ...CHAIN, 'src/use.ts': "import d from './index';\n" }));
  const e = edge(m, 'src/use.ts', 'src/index.ts');
  assert.equal(e.res, 'syntactic-fallback');
  assert.equal(e.reason, 'default-not-exported');
  assert.equal(edge(m, 'src/use.ts', 'src/other.ts'), undefined);
});

test('barrels: the same name from two star exports is ambiguous and links both', () => {
  const m = buildMap(repo({
    'src/a.ts': 'export const dup = 1;\n',
    'src/b.ts': 'export const dup = 2;\n',
    'src/index.ts': "export * from './a';\nexport * from './b';\n",
    'src/use.ts': "import { dup } from './index';\n",
  }));
  assert.equal(edge(m, 'src/use.ts', 'src/a.ts').res, 'ambiguous');
  assert.equal(edge(m, 'src/use.ts', 'src/b.ts').res, 'ambiguous');
});

test('barrels: a star cycle terminates; a name found nowhere falls back to the barrel', () => {
  const m = buildMap(repo({
    'src/a.ts': "export * from './b';\nexport const fromA = 1;\n",
    'src/b.ts': "export * from './a';\n",
    'src/use.ts': "import { fromA, missing } from './b';\n",
  }));
  assert.deepEqual(edge(m, 'src/use.ts', 'src/a.ts').names, ['fromA']);
  const e = edge(m, 'src/use.ts', 'src/b.ts');
  assert.deepEqual([e.res, e.reason, e.names], ['syntactic-fallback', 'name-not-found', ['missing']]);
});

test('barrels: import * as ns reads ns.X; a namespace that escapes stays a whole-module link', () => {
  const m = buildMap(repo({
    ...CHAIN,
    'src/use.ts': "import * as all from './index';\nall.z();\n",
    'src/esc.ts': "import * as all from './index';\nsend(all);\n",
  }));
  assert.deepEqual(edge(m, 'src/use.ts', 'src/other.ts').names, ['z']);
  const e = edge(m, 'src/esc.ts', 'src/index.ts');
  assert.ok(e && !e.weak && !e.res, JSON.stringify(e));
});

test('barrels: a chain deeper than the step limit falls back to the barrel', () => {
  const files = { 'src/c40.ts': 'export const deep = 1;\n', 'src/use.ts': "import { deep } from './c0';\n" };
  for (let i = 0; i < 40; i++) files[`src/c${i}.ts`] = `export * from './c${i + 1}';\n`;
  const e = edge(buildMap(repo(files)), 'src/use.ts', 'src/c0.ts');
  assert.deepEqual([e.res, e.reason], ['syntactic-fallback', 'chain-too-deep']);
});

test('barrels: the map is identical when the file list comes in another order', () => {
  const root = repo({ ...CHAIN, 'src/inner.web.ts': "export { x as renamed } from './leaf';\n", 'src/use.ts': "import { renamed, z, d } from './index';\n" });
  // Shuffle listFiles' output (a fixed, non-sorted order) in a child process.
  const hook = `export async function load(url, ctx, next) {
    const r = await next(url, ctx);
    if (!url.endsWith('/lib/repo.js')) return r;
    const src = String(r.source).replace('export function listFiles(', 'function listFiles0(');
    return { ...r, source: src + '\\nexport function listFiles(...a) { return listFiles0(...a).map((f, i) => [((i * 7919) % 101) + f, f]).sort().map(([, f]) => f); }' };
  }`;
  const run = (args) => spawnSync(process.execPath, [...args, '--input-type=module', '-e',
    `import { buildMap, serialize } from ${JSON.stringify(PKG + '/lib/map/build.js')}; process.stdout.write(serialize(buildMap(${JSON.stringify(root)})));`], { encoding: 'utf8' });
  const shuffled = run(['--import', `data:text/javascript,${encodeURIComponent(`import { register } from 'node:module'; register(${JSON.stringify('data:text/javascript,' + encodeURIComponent(hook))});`)}`]);
  assert.equal(shuffled.status, 0, shuffled.stderr);
  assert.equal(shuffled.stdout, serialize(buildMap(root)));
});

const IMPACT = {
  ...CHAIN,
  'src/use.ts': "import { renamed } from './index';\n",
  'src/top.ts': "import { u } from './use';\n",
  'src/other-user.ts': "import { z } from './index';\n",
  'src/other-top.ts': "import { o } from './other-user';\n",
  'src/fallback.ts': "import d from './index';\n",
};

test('impact: a leaf behind a barrel reaches the real users; barrel-only importers are a weak tail', () => {
  const root = repo(IMPACT);
  const r = impact(root, ['src/leaf.ts'], { map: buildMap(root) });
  const c = (f) => r.candidates.find((x) => x.file === f);
  assert.ok(c('src/use.ts') && !c('src/use.ts').weak, 'the user of x is a direct candidate');
  assert.ok(c('src/top.ts') && !c('src/top.ts').weak, 'and its importer at depth 2');
  assert.ok(c('src/other-user.ts').weak, 'imports another name from the barrel: weak');
  assert.equal(c('src/other-top.ts'), undefined, 'never passes through a barrel to depth 2');
  assert.ok(c('src/fallback.ts') && !c('src/fallback.ts').weak, 'an unresolved name is never dropped');
  assert.ok(c('src/fallback.ts').score < c('src/top.ts').score, 'but ranks low');
  const firstWeak = r.candidates.findIndex((x) => x.weak);
  assert.ok(r.candidates.slice(firstWeak).every((x) => x.weak), 'weak candidates come last');
});

test('impact: a barrel as the start lists its importers but does not go through them', () => {
  const root = repo(IMPACT);
  const r = impact(root, ['src/index.ts'], { map: buildMap(root) });
  const c = (f) => r.candidates.find((x) => x.file === f);
  assert.ok(c('src/other-user.ts') && !c('src/other-user.ts').weak);
  assert.equal(c('src/other-top.ts'), undefined);
});

test('impact: candidates are sorted on full-precision scores', () => {
  const root = repo({
    'src/t.ts': 'export const t = 1;\n',
    'src/a.ts': '', 'src/z.ts': '',
    'factory/map/cochange.json': { pairs: [{ a: 'src/t.ts', b: 'src/a.ts', together: 5, ratio: 0.83 }, { a: 'src/t.ts', b: 'src/z.ts', together: 5, ratio: 0.835 }] },
  });
  const r = impact(root, ['src/t.ts'], { map: buildMap(root) });
  assert.deepEqual(r.candidates.map((c) => c.file), ['src/z.ts', 'src/a.ts']);
});

test('barrels: a named import stays followed when the same file also uses the barrel as a whole', () => {
  const m = buildMap(repo({ ...CHAIN, 'src/use.ts': "import { z } from './index';\nimport * as all from './index';\nsend(all);\n" }));
  assert.deepEqual([edge(m, 'src/use.ts', 'src/other.ts')?.names, edge(m, 'src/use.ts', 'src/other.ts')?.at], [['z'], 'src/use.ts:1']);
});

test('barrels: a name not found stays visible when another name of the same import resolves', () => {
  const m = buildMap(repo({ 'src/x.ts': "export * from './y';\nexport const own = 1;\n", 'src/y.ts': "export * from './x';\n", 'src/use.ts': "import { own, missing } from './x';\n" }));
  const e = edge(m, 'src/use.ts', 'src/x.ts');
  assert.deepEqual([e.res, e.unfollowed, e.reason], ['exact', ['missing'], 'name-not-found']);
});

test('barrels: import text inside a string is not an import', () => {
  const m = buildMap(repo({ ...CHAIN, 'src/rule.test.ts': "const code = `\n  import { ${fn} } from './index'\n`;\nconst s = \"import { z } from './index'\";\n" }));
  assert.deepEqual(imports(m, 'src/rule.test.ts'), []);
});
