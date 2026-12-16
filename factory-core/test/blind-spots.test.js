// Regressions from independent tester A (and tester C's help defect): every
// way a real dependent could be missed while the answer still said "complete".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap } from '../lib/map/build.js';
import { createClassifier } from '../lib/map/classify.js';
import { formatImpact, impact } from '../lib/impact.js';
import { cleanup, commitAll, git, makeFixture, runCli, tempDir, writeFiles } from './helpers.js';

test('map: import()/require() of a path with an unknown piece is a dynamic-import; a literal, or one folded from same-file constants, links', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/dyn.js': [
        "const m = 'history';",
        "export const a = () => import('../api/' + m + '.js');",
        "export const b = (n) => require('../api/' + n);",
        'export const c = () => import(`../api/history.js`);',
        'export const d = (n) => import( n );',
        "export const e = () => import('../api/history.js');",
        '',
      ].join('\n'),
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  const lines = m.unresolved.filter((u) => u.from === 'src/ui/dyn.js' && u.kind === 'dynamic-import').map((u) => u.at);
  assert.deepEqual(lines, ['src/ui/dyn.js:3', 'src/ui/dyn.js:5']);
  assert.deepEqual(m.edges.filter((e) => e.from === 'src/ui/dyn.js').map((e) => e.at), ['src/ui/dyn.js:2', 'src/ui/dyn.js:4', 'src/ui/dyn.js:6']);
  runCli(root, ['map', 'build']);
  assert.equal(runCli(root, ['impact', 'src/api/history.js']).code, 3);
});

// 47 lines of long help sentences: hand-written, not minified.
const longStrings = () =>
  "import { listHistory } from '../services/history-service';\nexport const use = listHistory;\n" +
  Array.from({ length: 45 }, (_, i) => `export const msg${i} = "A long translated help sentence for the settings page that explains things in detail, paragraph ${i}. More words. More words.";\n`).join('');

test('classify: long hand-written lines are scanned; minified needs low whitespace too', () => {
  const c = createClassifier({ files: ['a.js', 'b.js', 'har.js'], attrs: new Map(), workspaces: [] });
  const text = longStrings();
  assert.ok(text.length / text.split('\n').length > 110);
  assert.equal(c('a.js', { head: text.slice(0, 4096), text }).decision, 'scan');
  // A recorded script: short code lines and a few huge request bodies (k6 testdata/example.js).
  const har = Array.from({ length: 30 }, (_, i) => `\tres = http.post(url, "${'{"k":"v"},'.repeat(800)}");\n\tsleep(${i});\n\tcheck(res);\n`).join('');
  assert.equal(c('har.js', { head: har.slice(0, 4096), text: har }).decision, 'scan');
  const minified = Array.from({ length: 40 }, (_, i) => `var a${i}=function(b,c){return b+c+${i}};`.repeat(4)).join('\n');
  assert.equal(c('b.js', { head: minified.slice(0, 4096), text: minified }).reason, 'minified');
});

test('impact: a hand-written file of long strings is read and listed as an importer', (t) => {
  const root = makeFixture({ files: { 'src/ui/strings.js': longStrings() } });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/services/history-service.js']);
  assert.ok(r.candidates.some((c) => c.file === 'src/ui/strings.js'));
});

test('impact: explained skips in scope are counted in the banner; one that could hide a dependent is partial', (t) => {
  const root = makeFixture({
    files: {
      '.gitattributes': 'src/ui/off.js -factory-scan\nsrc/ui/third.js linguist-vendored\n',
      'src/ui/third.js': "import { fmt } from '../lib/format';\n",
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const vendored = runCli(root, ['impact', 'src/api/history.js']);
  assert.equal(vendored.code, 0, vendored.out);
  assert.match(vendored.out, /Coverage: complete for the code that was read; 1 code file\(s\) in scope skipped with a reason \(vendored-proven 1\)/);
  assert.doesNotMatch(vendored.out, /every code file in scope was read/);

  writeFiles(root, { 'src/ui/off.js': "import { fmt } from '../lib/format';\n" });
  commitAll(root, 'off');
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/history.js']);
  assert.equal(r.status, 'partial');
  assert.ok(r.unknown.files.some((f) => f.file === 'src/ui/off.js' && f.reason === 'disabled-by-attribute'));
  assert.equal(runCli(root, ['impact', 'src/api/history.js']).code, 3);
});

test('impact: an unread file outside the scope or allow-listed that names the target by path makes the answer partial', (t) => {
  const root = makeFixture({
    files: {
      'src/events/run.rb': "system('node src/api/history.js')\n",
      'src/lib/client.rb': "require_relative '../api/history'\n",
      'factory/map/settings.json': { coverage: { allow: [{ paths: ['src/lib/*.rb'], reason: 'checked by rubocop' }] } },
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/history.js']);
  assert.ok(!r.coverage.scope.includes('backend'), 'the files are outside the scope');
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.unknown.mentions.map((m) => m.at), ['src/events/run.rb:1', 'src/lib/client.rb:1']);
  assert.match(formatImpact(r), /2 other file\(s\) name a target's path but have no link to it/);
});

test('map check --base with a ref that does not resolve fails', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  commitAll(root, 'map');
  for (const args of [['map', 'check', '--base', 'nosuchref'], ['check', '--base', 'nosuchref']]) {
    const r = runCli(root, args);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /git ref "nosuchref" was not found/);
  }
  assert.equal(runCli(root, ['map', 'check', '--base', 'HEAD']).code, 0);
});

test('map: symlinks are never followed; each one gets a not-a-regular-file node', (t) => {
  const outside = tempDir('outside-');
  writeFileSync(join(outside, 'x.js'), 'const s = process.env.OUTSIDE_SECRET_NAME;\n');
  const root = makeFixture({ files: { '.env': 'process.env.FROM_DOTENV\n' } });
  t.after(() => cleanup(root));
  mkdirSync(join(root, 'src/ui/links'));
  symlinkSync('../../../.env', join(root, 'src/ui/links/cfg.js'));
  symlinkSync(join(outside, 'x.js'), join(root, 'src/ui/links/out.js'));
  symlinkSync('./nowhere.js', join(root, 'src/ui/links/dangling.js'));
  git(root, 'add', '-f', '.');
  commitAll(root, 'links');
  const m = buildMap(root);
  assert.deepEqual(m.nodes['src/ui/links/cfg.js'], { kind: 'file', section: 'ui', lang: 'javascript', read: 'unread', reason: 'not-a-regular-file', link: '.env' });
  assert.equal(m.nodes['src/ui/links/out.js'].reason, 'not-a-regular-file');
  assert.equal(m.nodes['src/ui/links/out.js'].link, undefined, 'a target outside the repo is not recorded');
  assert.equal(m.nodes['src/ui/links/dangling.js'].reason, 'not-a-regular-file');
  assert.equal(m.nodes['src/ui/links/dangling.js'].link, 'src/ui/links/nowhere.js');
  assert.ok(!m.nodes['env:FROM_DOTENV'] && !m.nodes['env:OUTSIDE_SECRET_NAME']);
});

test('map skips --reason with an unknown reason fails and lists the valid ones', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = runCli(root, ['map', 'skips', '--reason', 'bogus']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /unknown reason "bogus"\. Valid reasons: .*vendored-proven, minified/);
});

test('CLI: --help shows only the usage, and each command (and eval subcommand) has its own help', (t) => {
  const root = makeFixture({ map: false });
  t.after(() => cleanup(root));
  const top = runCli(root, ['--help']);
  assert.equal(top.code, 0);
  assert.match(top.out, /factory impact <target\.\.\.>/);
  assert.doesNotMatch(top.out, /process\.exit|Returns the command|---- arguments/);
  const imp = runCli(root, ['impact', '--help']);
  assert.equal(imp.code, 0);
  assert.match(imp.out, /^ {2}factory impact <target\.\.\.>/m);
  assert.doesNotMatch(imp.out, /factory init/);
  assert.match(imp.out, /Flags: --depth N, --json, --allow-partial, --repo PATH/);
  const ev = runCli(root, ['eval', '--help']);
  assert.equal(ev.code, 0, ev.out);
  assert.match(ev.out, /replay +--corpus/);
  assert.match(ev.out, /gate +<results/);
  const replay = runCli(root, ['eval', 'replay', '--help']);
  assert.equal(replay.code, 0, replay.out);
  assert.match(replay.out, /replay +--corpus corpus\.json/);
  assert.match(replay.out, /--run-log/);
  assert.doesNotMatch(replay.out, /select|gate/);
});

test("map: an import the resolver knows is generated keeps its reason (SvelteKit ./$types)", (t) => {
  const root = makeFixture({ files: { 'src/routes/+page.ts': "import type { PageLoad } from './$types';\nexport const load = 1;\n" } });
  t.after(() => cleanup(root));
  const u = buildMap(root).unresolved.find((x) => x.from === 'src/routes/+page.ts' && x.kind === 'unresolved-import');
  assert.ok(u, 'the import is still reported, so the answer stays partial');
  assert.match(u.reason || '', /generated by SvelteKit/);
});

test('map: a require made by createRequire links like require (a trailing comma too); a computed path through it is a dynamic-import', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/cr.js': [
        "import { createRequire } from 'node:module';",
        'const req = createRequire(import.meta.url);',
        'export const C = req(',
        "  '../lib/format.js',",
        ');',
        "export const D = (n) => req('../lib/' + n);",
        '',
      ].join('\n'),
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(m.edges.some((e) => e.from === 'src/ui/cr.js' && e.to === 'src/lib/format.js' && e.at === 'src/ui/cr.js:3'));
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/cr.js').map((u) => `${u.kind} ${u.at}`), ['dynamic-import src/ui/cr.js:6']);
});

test('map: a triple-slash reference path links like an import; one that names no file is unresolved', (t) => {
  const root = makeFixture({
    files: {
      'src/lib/types.d.ts': 'declare const T: number;\n',
      'src/ui/ref.ts': '/// <reference path="../lib/types.d.ts" />\n/// <reference path="gone.d.ts" />\n/// <reference types="node" />\nexport const R = 1;\n',
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(m.edges.some((e) => e.from === 'src/ui/ref.ts' && e.to === 'src/lib/types.d.ts' && e.at === 'src/ui/ref.ts:1'));
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/ref.ts').map((u) => `${u.kind} ${u.at} ${u.detail}`), ['unresolved-import src/ui/ref.ts:2 ./gone.d.ts']);
});

test('map: a subpath of a workspace package that names no file is unresolved, not third-party', (t) => {
  const root = makeFixture({
    files: {
      'packages/lib/package.json': { name: '@x/lib', exports: { './*': './src/*.js' } },
      'packages/lib/src/other.js': 'export const other = 1;\n',
      'src/ui/bad.js': "import { other } from '@x/lib/nonexistent';\nimport { o } from '@x/lib/other';\nimport React from 'react';\n",
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(m.edges.some((e) => e.from === 'src/ui/bad.js' && e.to === 'packages/lib/src/other.js'));
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/bad.js').map((u) => `${u.at} ${u.detail}`), ['src/ui/bad.js:1 @x/lib/nonexistent']);
});

test('impact: an unread file that builds a target path from quoted pieces on one line names it by path', (t) => {
  const root = makeFixture({
    files: {
      'src/events/job.rb': "ROOT = File.expand_path('..', __dir__)\nsrc = File.read(File.join(ROOT, 'src', 'api', 'history.js'))\nother = File.join('api', 'other')\n",
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/history.js']);
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.unknown.mentions.map((m) => m.at), ['src/events/job.rb:2']);
});

test('map: a symlink to a regular file in the repo is an alias of it; importers reach the target', (t) => {
  const root = makeFixture({ files: { 'src/ui/use.js': "import { fmt } from './links/conf.js';\nexport const u = fmt;\n" } });
  t.after(() => cleanup(root));
  mkdirSync(join(root, 'src/ui/links'));
  symlinkSync('../../lib/format.js', join(root, 'src/ui/links/conf.js'));
  symlinkSync('../../lib', join(root, 'src/ui/links/dir.js'));
  commitAll(root, 'links');
  const m = buildMap(root);
  assert.deepEqual(m.nodes['src/ui/links/conf.js'], { kind: 'file', section: 'ui', lang: 'javascript', read: 'alias', link: 'src/lib/format.js' });
  assert.equal(m.nodes['src/ui/links/dir.js'].reason, 'not-a-regular-file', 'a link to a folder stays unread');
  assert.ok(m.edges.some((e) => e.from === 'src/ui/links/conf.js' && e.to === 'src/lib/format.js' && e.type === 'imports'));
  assert.ok(m.edges.some((e) => e.from === 'src/ui/use.js' && e.to === 'src/lib/format.js' && e.res === 'exact'));
  runCli(root, ['map', 'build']);
  assert.ok(impact(root, ['src/lib/format.js']).candidates.some((c) => c.file === 'src/ui/use.js'));
  rmSync(join(root, 'src/ui/links/dir.js'));
  commitAll(root, 'no dir link');
  runCli(root, ['map', 'build']);
  const check = runCli(root, ['map', 'check']);
  assert.equal(check.code, 0, check.out);
});

test('map build prints how many files are aliases (in-repo symlinks)', (t) => {
  const root = makeFixture({ files: { 'src/a.js': 'export const a = 1;\n' } });
  t.after(() => cleanup(root));
  symlinkSync('a.js', join(root, 'src/b.js'));
  assert.match(runCli(root, ['map', 'build']).out, /1 alias \(symlinks\)/);
});

// Tester A, round 3 (R1, R2, R5): ways bundlers load code that are not import statements.
test('map: new URL(literal, import.meta.url) links (a module worker too); a computed one is a dynamic-import', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/w.js': [
        "export const w = new Worker(new URL('../lib/format.js', import.meta.url), { type: 'module' });",
        "export const u = new URL(\n  './history.js',\n  import.meta.url,\n);",
        'export const d = (n) => new URL(`./${n}.js`, import.meta.url);',
        "export const e = new URL('widget.js', import.meta.url);",
        '',
      ].join('\n'),
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.deepEqual(m.edges.filter((e) => e.from === 'src/ui/w.js').map((e) => `${e.to} ${e.at}`).sort(), ['src/lib/format.js src/ui/w.js:1', 'src/ui/history.js src/ui/w.js:2', 'src/ui/widget.js src/ui/w.js:7']);
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/w.js').map((u) => `${u.kind} ${u.at}`), ['dynamic-import src/ui/w.js:6']);
});

test('map: import.meta.glob links every file it matches (array, negation, braces, eager); one that matches nothing is unresolved', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/g.js': [
        "export const a = import.meta.glob('../lib/*.js');",
        "export const b = import.meta.glob(['../services/*.js', '../events/*.{js,ts}', '!../events/listeners.js'], { eager: true });",
        "export const c = import.meta.glob('./none/*.js');",
        'export const d = import.meta.glob(dir);',
        '',
      ].join('\n'),
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.deepEqual(m.edges.filter((e) => e.from === 'src/ui/g.js').map((e) => `${e.to} ${e.at}`).sort(), [
    'src/events/index.js src/ui/g.js:2',
    'src/lib/db.js src/ui/g.js:1',
    'src/lib/format.js src/ui/g.js:1',
    'src/services/history-service.js src/ui/g.js:2',
  ]);
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/g.js').map((u) => `${u.kind} ${u.at}`), ['unresolved-import src/ui/g.js:3', 'dynamic-import src/ui/g.js:4']);
});

test('map: <script src> in a Vue or Svelte file links like an import', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/V.vue': "<template><p>don't</p></template>\n<script src=\"../lib/format.js\"></script>\n",
      'src/ui/S.svelte': "<script lang=\"ts\" src='./history.js'></script>\n<p>x</p>\n",
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.ok(m.edges.some((e) => e.from === 'src/ui/V.vue' && e.to === 'src/lib/format.js' && e.at === 'src/ui/V.vue:2'));
  assert.ok(m.edges.some((e) => e.from === 'src/ui/S.svelte' && e.to === 'src/ui/history.js' && e.at === 'src/ui/S.svelte:1'));
});

// The safety net: a read file that names a target by path with no link in the map.
test('impact: a read file whose string names the target by path, with no link, makes the answer partial', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/loader.js': "import path from 'node:path';\nexport const p = path.join(__dirname, '../api/history.js');\n",
      'src/lib/lazy.js': "export const h = () => load('@/api/history');\n",
      'src/services/run.js': "import { execSync } from 'node:child_process';\nexecSync(`node ${ROOT}/src/api/history.js --once`);\n",
      'src/events/pieces.js': "export const f = join(ROOT, 'src', 'api', 'history.js');\n",
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/history.js']);
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.unknown.mentions.map((m) => `${m.at} ${m.reason}`), [
    'src/events/pieces.js:1 names the target but has no link',
    'src/lib/lazy.js:1 names the target but has no link',
    'src/services/run.js:2 names the target but has no link',
    'src/ui/loader.js:2 names the target but has no link',
  ]);
  assert.match(formatImpact(r), /4 other file\(s\) name a target's path but have no link to it/);
});

test('impact: a target named only in a comment, a test name, a doc, a route URL or by a linked file stays complete', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/note.js': "// moved from 'src/api/history.js'\nexport const n = 1; # x\n/* see '../api/history.js' */\n",
      'src/ui/note.test.js': "test('src/api/history.js lists rows', () => {});\n",
      'docs/notes.md': "Load 'src/api/history.js' by hand.\n",
      'src/api/other.js': "const h = require('./history');\nexport const x = ['src/api/history.js', h];\n",
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/history.js']);
  assert.deepEqual(r.unknown.mentions, []);
  assert.equal(r.status, 'complete');
});

// Tester A, re-test 3 (S1): a loader whose path is built from pieces.
test('map: a loader path built with path.join/resolve, __dirname, same-file constants or require.resolve links; an unknown piece is a dynamic-import; a data read is no loader', (t) => {
  const root = makeFixture({
    files: {
      'src/ui/w.js': "const path = require('path'); const { Worker } = require('worker_threads');\nconst API_DIR = 'api';\nnew Worker(path.join(__dirname, '..', API_DIR, 'history.js'));\nnew Worker(path.join(__dirname, dir, 'x.js'));\n",
      'src/ui/s.js': "const { spawn, fork } = require('child_process');\nconst p = '../api/' +\n  'history.js';\nspawn('node', ['--inspect', require.resolve(p)]);\nfork(arg);\nfork(path.join('node_modules', 'x', 'bin.js'));\nfork(path.join('src', 'api', 'history.js'));\nconst path = require('path');\n",
      'src/ui/e.mjs': "import path from 'node:path';\nimport { fileURLToPath } from 'node:url';\nimport { execSync } from 'node:child_process';\nconst __dirname = path.dirname(fileURLToPath(import.meta.url));\nexecSync(`node ${path.resolve(__dirname, '../services/history-service.js')} --once`);\nconst m = 'history';\nexport const a = () => import('../api/' + m + '.js');\n",
      'src/ui/r.js': "const fs = require('fs'); const path = require('path');\nexport const t = fs.readFileSync(path.join(__dirname, '../api/history.js'), 'utf8');\n",
    },
  });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  const out = (f) => m.edges.filter((e) => e.from === f && e.type === 'imports').map((e) => `${e.to} ${e.at}`).sort();
  const sites = (f) => m.unresolved.filter((u) => u.from === f).map((u) => `${u.kind} ${u.at}`);
  assert.deepEqual(out('src/ui/w.js'), ['src/api/history.js src/ui/w.js:3']);
  assert.deepEqual(sites('src/ui/w.js'), ['dynamic-import src/ui/w.js:4']);
  assert.deepEqual(out('src/ui/s.js'), ['src/api/history.js src/ui/s.js:4']);
  // From the working folder: unknown when it names one of our files, else outside.
  assert.deepEqual(sites('src/ui/s.js'), ['dynamic-import src/ui/s.js:5', 'dynamic-import src/ui/s.js:7']);
  assert.deepEqual(out('src/ui/e.mjs'), ['src/api/history.js src/ui/e.mjs:7', 'src/services/history-service.js src/ui/e.mjs:5']);
  assert.deepEqual(sites('src/ui/e.mjs'), []);
  assert.deepEqual(out('src/ui/r.js'), []);
  assert.deepEqual(sites('src/ui/r.js'), []);
});

// Tester A, re-test 3 (S2): config and entry files run code by path.
test('impact: package.json scripts, main and bin link what they run; a Procfile, compose or CI file naming the target with no link makes the answer partial', (t) => {
  const root = makeFixture({
    files: {
      'package.json': { name: 'fixture-platform', private: true, main: 'src/lib/db.js', bin: { fx: './src/lib/format.js' }, scripts: { start: 'NODE_ENV=production node --inspect src/api/history.js', test: 'jest src/events' } },
      Procfile: 'web: node src/services/history-service.js\n',
      'docker-compose.yml': 'services:\n  app:\n    command: node src/security/permissions.js\n',
      '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - run: node src/events/listeners.js\n',
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const map = JSON.parse(readFileSync(join(root, 'factory/map/map.json'), 'utf8'));
  assert.deepEqual(map.edges.filter((e) => e.from === 'package.json').map((e) => `${e.to} ${e.type}`).sort(), ['src/api/history.js runs', 'src/lib/db.js runs', 'src/lib/format.js runs']);
  const r = impact(root, ['src/api/history.js']);
  assert.ok(Object.values(r.impacted).flat().some((f) => f.file === 'package.json'), 'the script that runs it is a dependent');
  assert.deepEqual(r.unknown.mentions.filter((x) => x.reason).map((x) => x.at), []);
  const other = (t) => impact(root, [t]).unknown.mentions.filter((x) => x.reason).map((x) => x.at);
  assert.deepEqual(other('src/services/history-service.js'), ['Procfile:1']);
  assert.deepEqual(other('src/security/permissions.js'), ['docker-compose.yml:3']);
  assert.deepEqual(other('src/events/listeners.js'), ['.github/workflows/ci.yml:4']);
  assert.deepEqual(other('src/events/index.js'), [], '"jest src/events" names a folder, not the file');
});

// Found on cal.com: a committed 4 MB one-line tsconfig.build.tsbuildinfo made one answer take ~100 s.
test('impact: a build cache named like a config, and any line with thousands of strings, is not a slow or false mention', (t) => {
  const many = Array.from({ length: 4000 }, (_, i) => `"some words ${i} src/api/target.ts"`).join(', ');
  const root = makeFixture({ files: {
    'src/api/target.ts': 'export const x = 1;\n',
    'tsconfig.build.tsbuildinfo': `{"program":{"fileNames":[${Array.from({ length: 60000 }, () => '"./src/api/target.ts"').join(',')}]}}\n`,
    'tsconfig.json': `{ "files": [${many}] }\n`,
  } });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const start = Date.now();
  const r = runCli(root, ['impact', 'src/api/target.ts', '--json']);
  assert.ok(Date.now() - start < 10000, `took ${Date.now() - start} ms`);
  const files = JSON.parse(r.out).unknown.mentions.map((m) => m.at.split(':')[0]);
  assert.ok(!files.includes('tsconfig.build.tsbuildinfo'), 'a build cache is not a mention');
  assert.ok(files.includes('tsconfig.json'), 'the real config still is');
});

// Found on cal.com: vi.mock("@calcom/prisma") in 50 tests had no link.
test('map: jest.mock / vi.mock / requireActual / importActual link the test to the module it mocks', (t) => {
  const root = makeFixture({ files: {
    'src/api/db.js': 'export const db = 1;\n',
    'src/api/db.test.js': "vi.mock('./db.js', () => ({ db: 2 }));\nconst real = await vi.importActual('./db.js');\n",
    'src/ui/x.test.js': "jest.mock('../api/db');\nconst r = jest.requireActual('../api/db');\njest.doMock('../api/nope');\n",
  } });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  const mocks = m.edges.filter((e) => e.type === 'mocks' && e.to === 'src/api/db.js').map((e) => e.at).sort();
  assert.deepEqual(mocks, ['src/api/db.test.js:1', 'src/api/db.test.js:2', 'src/ui/x.test.js:1', 'src/ui/x.test.js:2']);
  assert.ok(m.unresolved.some((u) => u.at === 'src/ui/x.test.js:3' && u.kind === 'unresolved-import'), 'a mock of a missing file is reported');
});

// Tester A, re-test 4 (V1): a loader outside the scope that could reach the target.
test('impact: a dynamic load anywhere whose static part could reach the target makes the answer partial and is listed; one with no static part only counts in scope', (t) => {
  const root = makeFixture({ files: {
    'src/api/index.js': 'export const x = 1;\n',
    'tools/loader.js': "export const load = (n) => require(`../src/${n}/index.js`);\nexport const l = (x) => import('./locales/' + x);\nexport const any = (x) => import(x);\n",
    'tools/api.js': "export const page = (n) => import(`../src/api/${n}`);\nexport const own = (n) => require(__dirname + '/' + n);\n",
  } });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.deepEqual(m.unresolved.filter((u) => u.from.startsWith('tools/')).map((u) => `${u.at} ${u.detail || ''}`), [
    'tools/api.js:1 src/api/*', 'tools/api.js:2 ', 'tools/loader.js:1 src/*/index.js', 'tools/loader.js:2 tools/locales/*', 'tools/loader.js:3 ',
  ]);
  runCli(root, ['map', 'build']);
  const callers = (f) => impact(root, [f]).unknown.unresolved_callers.map((u) => u.at);
  const r = impact(root, ['src/api/index.js']);
  assert.equal(r.status, 'partial');
  assert.deepEqual(callers('src/api/index.js'), ['tools/api.js:1', 'tools/loader.js:1']);
  assert.match(formatImpact(r), /2 dynamic load\(s\) elsewhere could reach a target/);
  assert.deepEqual(callers('src/api/history.js'), ['tools/api.js:1']);
  assert.equal(impact(root, ['src/ui/history.js']).status, 'complete', 'import(x) and other folders do not reach it');
});

// Tester A, re-test 4 (V5): Vite starts every app from index.html.
test("map: an HTML file's <script src> and <link rel=modulepreload href> link like an import ('/x' from the HTML's folder)", (t) => {
  const root = makeFixture({ files: {
    'src/api/index.js': 'export const x = 1;\n',
    'index.html': '<!doctype html><html><body>\n<script type="module" src="/src/api/index.js?v=2"></script>\n</body></html>\n',
    'web/index.html': "<link rel='modulepreload' href='../src/lib/format.js'>\n<script src=\"https://cdn.example.com/x.js\"></script>\n",
  } });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/index.js']);
  assert.ok(Object.values(r.impacted).flat().some((f) => f.file === 'index.html' && f.at === 'index.html:2'));
  assert.equal(r.status, 'complete');
  assert.ok(Object.values(impact(root, ['src/lib/format.js']).impacted).flat().some((f) => f.file === 'web/index.html'));
  writeFiles(root, { 'index.html': "<script type=\"module\">\nimport '/src/api/index.js';\n</script>\n" });
  commitAll(root);
  runCli(root, ['map', 'build']);
  assert.deepEqual(impact(root, ['src/api/index.js']).unknown.mentions.map((x) => x.at), ['index.html:2'], 'the net searches HTML too');
});

// Tester A, re-test 4 (V6): Jest's <rootDir> and editor placeholders start a path.
test('impact: a path that starts with <rootDir>, ${workspaceFolder} or $PROJECT_DIR$ names the target by path from the config folder', (t) => {
  const root = makeFixture({ files: {
    'jest.config.js': "module.exports = { setupFiles: ['<rootDir>/src/api/history.js'], testEnvironment: '<rootDir>/src/lib/format.js' };\n",
    '.idea/runConfigurations/dev.xml': '<option name="file" value="$PROJECT_DIR$/src/services/history-service.js" />\n',
    '.vscode/launch.json': '{ "configurations": [{ "program": "${workspaceFolder}/src/events/listeners.js" }] }\n',
  } });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const net = (f) => impact(root, [f]).unknown.mentions.filter((x) => x.reason).map((x) => x.at);
  assert.deepEqual(net('src/api/history.js'), ['jest.config.js:1']);
  assert.deepEqual(net('src/lib/format.js'), ['jest.config.js:1']);
  assert.deepEqual(net('src/services/history-service.js'), ['.idea/runConfigurations/dev.xml:1']);
  assert.deepEqual(net('src/events/listeners.js'), ['.vscode/launch.json:1']);
});

// Tester A, re-test 4 (V4): serverless and SAM name a handler as path/file.export.
test('map: a serverless or SAM handler (path/file.export) links the file it runs, JS or Python', (t) => {
  const root = makeFixture({ files: {
    'serverless.yml': 'service: x\nfunctions:\n  user:\n    handler: src/api/history.handler\n  gone:\n    handler: src/api/nope.handler\n',
    'aws/template.yaml': 'Resources:\n  Fn:\n    Properties:\n      CodeUri: hello/\n      Handler: app.lambda_handler\n',
    'aws/hello/app.py': 'def lambda_handler(e, c):\n    return 1\n',
  } });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.deepEqual(m.edges.filter((e) => e.type === 'runs' && !e.from.endsWith('package.json')).map((e) => `${e.from} ${e.to} ${e.at}`).sort(), [
    'aws/template.yaml aws/hello/app.py aws/template.yaml:5', 'serverless.yml src/api/history.js serverless.yml:4',
  ]);
  assert.ok(m.unresolved.some((u) => u.at === 'serverless.yml:6' && u.kind === 'unresolved-import'), 'a handler that names no file is reported');
});

// Tester A, re-test 5 (W9, W11, W2): aliases Jest and Babel resolve, and a
// tsconfig with only baseUrl, are resolved like tsconfig paths, each scoped to
// its config's folder.
test('map: Jest moduleNameMapper, Babel module-resolver (alias, root) and a tsconfig baseUrl alone resolve imports in their folder', (t) => {
  const root = makeFixture({ files: {
    'web/jest.config.js': "module.exports = { moduleNameMapper: { '^@api/(.*)$': '<rootDir>/../src/api/$1', '\\\\.css$': 'identity-obj-proxy' } };\n",
    'web/u.test.js': "import { x } from '@api/history';\nimport './a.css';\n",
    'app/.babelrc': '{"plugins":[["module-resolver",{"root":["../src/lib"],"alias":{"@svc":"../src/services"}}]]}\n',
    'app/u.js': "import { a } from '@svc/history-service';\nimport { b } from 'format';\nimport { c } from '@svc/nope';\n",
    'ts/tsconfig.json': '{"compilerOptions":{"baseUrl":"../src"}}\n',
    'ts/a.ts': "import { getUser } from 'api/history';\nimport React from 'react';\n",
    'other.test.js': "import { x } from '@api/history';\n",
    'web/app.js': "import { x } from '@api/history';\n",
  } });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  const to = (f) => m.edges.filter((e) => e.from === f).map((e) => `${e.to} ${e.at}`).sort();
  assert.deepEqual(to('web/u.test.js'), ['src/api/history.js web/u.test.js:1']);
  assert.deepEqual(to('app/u.js'), ['src/lib/format.js app/u.js:2', 'src/services/history-service.js app/u.js:1']);
  assert.deepEqual(to('ts/a.ts'), ['src/api/history.js ts/a.ts:1']);
  assert.deepEqual([...to('other.test.js'), ...to('web/app.js')], [], 'the mapper applies to test files in the config folder only');
  assert.deepEqual(m.unresolved.filter((u) => u.from.startsWith('app/')).map((u) => u.at), ['app/u.js:3']);
});

// Tester A, re-test 5 (W3, JS side).
test('map: a bare import whose first part is a first-party top folder (src/ or the package root) and no dependency is unresolved', (t) => {
  const root = makeFixture({ files: {
    'package.json': '{ "name": "fixture-platform", "private": true, "dependencies": { "events": "3" } }\n',
    'src/ui/b.js': "import { db } from 'lib/db';\nimport { e } from 'events/x';\nimport fs from 'fs';\nimport React from 'react';\n",
    'docs/x.md': '# x\n',
    'src/ui/c.js': "import d from 'docs/x.md';\n",
  } });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/b.js' || u.from === 'src/ui/c.js').map((u) => `${u.kind} ${u.at} ${u.detail}`), [
    'unresolved-import src/ui/b.js:1 lib/db', 'unresolved-import src/ui/c.js:1 docs/x.md',
  ]);
});

// Tester A, re-test 5 (W1).
test("map: webpack's require.context(dir, recursive, regex) links every file it matches; a computed folder is a dynamic-import", (t) => {
  const root = makeFixture({ files: {
    'src/ui/ctx.js': "const a = require.context('../api', true, /history\\.js$/);\nconst b = require.context('../lib', false);\nconst c = require.context(dir);\n",
  } });
  t.after(() => cleanup(root));
  const m = buildMap(root);
  assert.deepEqual(m.edges.filter((e) => e.from === 'src/ui/ctx.js').map((e) => `${e.to} ${e.at}`).sort(), [
    'src/api/history.js src/ui/ctx.js:1', 'src/lib/db.js src/ui/ctx.js:2', 'src/lib/format.js src/ui/ctx.js:2',
  ]);
  assert.deepEqual(m.unresolved.filter((u) => u.from === 'src/ui/ctx.js').map((u) => `${u.kind} ${u.at}`), ['dynamic-import src/ui/ctx.js:3']);
});

// Found by the intake facts builder on Medusa: in a repo of more than 2,000 files the
// text search ran over untracked files too, and read the 60 MB factory/map/map.json.
test("mentions: the factory's own generated map files are never searched", async () => {
  const { findMentions } = await import('../lib/mentions.js');
  const files = { 'src/a.js': "const t = 'needle';\n" };
  for (let i = 0; i < 2001; i++) files[`pad/f${i}.js`] = 'export {};\n';
  const root = makeFixture({ files });
  try {
    mkdirSync(join(root, 'factory/map'), { recursive: true });
    writeFileSync(join(root, 'factory/map/map.json'), `{"x":"needle"}\n`);
    writeFileSync(join(root, 'factory/map/coverage.json'), `{"x":"needle"}\n`);
    const hits = findMentions(root, ['needle'], [...Object.keys(files), 'factory/map/map.json', 'factory/map/coverage.json']);
    assert.deepEqual(hits.map((h) => h.file), ['src/a.js']);
  } finally { cleanup(root); }
});
