// Regression tests for Tester A's v3 findings N1, N2, N3, N5, N6, N8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createResolver, stripJsonc } from '../lib/map/packages.js';
import { stripComments } from '../lib/map/source.js';
import { validateSections } from '../lib/sections.js';
import { tempDir } from './helpers.js';

const HOOK = new URL('../hooks/scope-guard.js', import.meta.url).pathname;
const CLI = new URL('../bin/factory.js', import.meta.url).pathname;

function repo(files) {
  const root = tempDir('v4-');
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), typeof body === 'string' ? body : JSON.stringify(body));
  }
  spawnSync('git', ['init', '-q'], { cwd: root });
  return root;
}

test('N2: a package.json with "/*" inside strings still resolves (strict JSON first)', () => {
  const pj = { name: '@x/components', scripts: { clean: 'rm src/icons/*/*.tsx' }, exports: { './*': './src/*.tsx' } };
  const root = repo({ 'packages/c/package.json': pj, 'packages/c/src/View.tsx': '', 'app/a.ts': '' });
  const resolve = createResolver(root, ['packages/c/package.json', 'packages/c/src/View.tsx', 'app/a.ts']);
  assert.deepEqual(resolve('app/a.ts', '@x/components/View'), ['packages/c/src/View.tsx']);
});

test('N2: JSONC stripping leaves strings alone', () => {
  const t = '{ "a": "x/*/y.tsx", // note\n "b": "http://h", /* c */ "c": 1, }';
  assert.deepEqual(JSON.parse(stripJsonc(t)), { a: 'x/*/y.tsx', b: 'http://h', c: 1 });
});

test('N3: auth.service.ts is not a platform variant of auth', () => {
  const files = ['src/auth.ts', 'src/auth.service.ts', 'src/auth.controller.ts', 'src/store.ts', 'src/store.web.ts', 'src/main.ts'];
  const resolve = createResolver(tempDir('v4-'), files);
  assert.deepEqual(resolve('src/main.ts', './auth'), ['src/auth.ts']);
  assert.deepEqual(resolve('src/main.ts', './store').sort(), ['src/store.ts', 'src/store.web.ts']);
});

test('N1: hook blocks every write on an unknown or misspelled argument', () => {
  const root = repo({ 'factory/sections.json': { version: 1, sections: { ui: { paths: ['src/ui/**'] }, api: { paths: ['src/api/**'] }, meta: { paths: ['factory/**'] } } }, 'src/ui/a.js': '' });
  const input = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'src/ui/a.js' }, cwd: root });
  for (const args of [['--sectoin', 'ui'], ['-s', 'ui'], ['--section'], ['--section=']]) {
    const r = spawnSync('node', [HOOK, ...args], { input, encoding: 'utf8' });
    assert.equal(r.status, 2, `args ${args.join(' ')}`);
  }
  for (const args of [['--section', 'ui'], ['--section=ui']]) {
    const r = spawnSync('node', [HOOK, ...args], { input, encoding: 'utf8' });
    assert.equal(r.status, 0, `args ${args.join(' ')}: ${r.stderr}`);
  }
});

test('N5: --repo works before the command', () => {
  const root = repo({ 'factory/sections.json': { version: 1, sections: { all: { paths: ['**'] } } } });
  const r = spawnSync('node', [CLI, '--repo', root, 'sections'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
});

test('N8: unknown top-level keys in sections.json are errors', () => {
  const errs = validateSections({ version: 1, sections: { a: { paths: ['**'] } }, ignroe: [] });
  assert.ok(errs.some((e) => e.includes('ignroe')));
});

test('hook: --section given twice blocks', () => {
  const root = repo({ 'factory/sections.json': { version: 1, sections: { ui: { paths: ['src/ui/**'] }, meta: { paths: ['factory/**'] } } }, 'src/ui/a.js': '' });
  const input = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'src/ui/a.js' }, cwd: root });
  const r = spawnSync('node', [HOOK, '--section', 'ui', '--section=ui'], { input, encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('impact: ./path with --repo resolves against the repository', () => {
  const root = repo({ 'factory/sections.json': { version: 1, sections: { all: { paths: ['**'] } } }, 'factory/cards/all.json': { section: 'all', owner_agent: 'a', purpose: 'p', skills: [], verify: ['t'] }, 'src/a.mts': "import './b.mts';", 'src/b.mts': '' });
  assert.equal(spawnSync('node', [CLI, 'map', 'build', '--repo', root], { encoding: 'utf8' }).status, 0);
  const r = spawnSync('node', [CLI, 'impact', './src/b.mts', '--repo', root, '--json'], { encoding: 'utf8', cwd: tmpdir() });
  assert.equal(r.status, 0, r.stdout);
  const out = JSON.parse(r.stdout);
  assert.ok(out.candidates.some((c) => c.file === 'src/a.mts'), '.mts import is scanned and linked');
});

// Found by the cross-process pack on Rabby.
test("import from './' and '..' resolves to the folder's index file", () => {
  const files = ['src/a/index.ts', 'src/a/b.ts', 'src/a/c/d.ts'];
  const resolve = createResolver(tempDir('rel-'), files);
  assert.deepEqual(resolve('src/a/b.ts', './'), ['src/a/index.ts']);
  assert.deepEqual(resolve('src/a/c/d.ts', '..'), ['src/a/index.ts']);
  assert.deepEqual(resolve('src/a/c/d.ts', '../'), ['src/a/index.ts']);
});

test('// inside a regex literal is not a comment', () => {
  const src = "const re = /https?:\\/\\//;\nfoo(); // real comment\n";
  const out = stripComments(src);
  assert.match(out, /foo\(\);/);
  assert.doesNotMatch(out, /real comment/);
  assert.equal(out.length, src.length);
  const src2 = "const u = s.replace(/\\/\\//g, '/'); call('x');";
  assert.match(stripComments(src2), /call\('x'\)/);
});

