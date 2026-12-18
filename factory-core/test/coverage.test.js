// Gap 2: a file the map can't read is reported as unknown, never as "no dependents".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildAll, buildMap } from '../lib/map/build.js';
import { READ_STATES, READ_REASONS, PARTIAL_FLAGS, languageOf } from '../lib/map/coverage.js';
import { impact, formatImpact } from '../lib/impact.js';
import { CLI, cleanup, commitAll, git, makeFixture, runCli, writeFiles } from './helpers.js';

test('coverage: fixed lists of states, reasons and partial flags', () => {
  assert.deepEqual(READ_STATES, ['precise', 'syntactic', 'alias', 'data', 'text-only', 'unread']);
  for (const r of ['no-extractor-for-language', 'too-large', 'binary', 'unreadable', 'invalid-utf8', 'extractor-error', 'ignored-by-pattern', 'vendored-proven', 'minified']) {
    assert.ok(READ_REASONS.includes(r), r);
  }
  assert.ok(PARTIAL_FLAGS.includes('dynamic-import'));
  assert.ok(PARTIAL_FLAGS.includes('unresolved-import'));
  assert.deepEqual(languageOf('pkg/api/api.go'), { lang: 'go', code: true, extractor: null });
  assert.deepEqual(languageOf('src/a.tsx'), { lang: 'typescript', code: true, extractor: 'core' });
  // A code file named like a doc file is still code (Version.tsx is not VERSION).
  assert.deepEqual(languageOf('app/Sidebar/Version.tsx'), { lang: 'typescript', code: true, extractor: 'core' });
  assert.deepEqual(languageOf('pkg/version.go'), { lang: 'go', code: true, extractor: null });
  assert.equal(languageOf('VERSION').lang, 'text');
  assert.equal(languageOf('LICENSE.md').code, false);
  assert.equal(languageOf('README.md').code, false);
  assert.equal(languageOf('weird.xyz').code, true, 'an unknown extension counts as code (fail safe)');
  // Names that are also Object.prototype keys (Grafana has icons/constructor.svg).
  assert.deepEqual(languageOf('icons/constructor.svg'), { lang: 'svg', code: false, extractor: null });
  assert.deepEqual(languageOf('a.constructor'), { lang: 'unknown', code: true, extractor: null });
});

test('coverage: every tracked file gets exactly one state and a reason when below syntactic', (t) => {
  const root = makeFixture({
    files: {
      'src/services/api.rb': 'module Api\n# calls /api/history\nend\n',
      'src/lib/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2]).toString('latin1'),
      'src/lib/huge.js': "export const a = 1;\n" + '//'.padEnd(1100000, 'y') + '\n',
      'src/lib/dyn.js': "export const load = (name) => import(name);\nimport { x } from './missing';\n",
      'src/lib/strings.js': "export const fixture = 'import { a } from \"./not-real\"';\nexport const f2 = \"const x = require('./nope'); import(name)\";\n",
    },
  });
  writeFileSync(join(root, 'src/lib/bad.js'), Buffer.from([0x65, 0x78, 0xff, 0xfe, 0x0a]));
  commitAll(root, 'more');
  t.after(() => cleanup(root));
  const { map, coverage } = buildAll(root);
  const files = git(root, 'ls-files', '-co', '--exclude-standard').split('\n').filter((f) => f && !f.startsWith('factory/'));
  for (const f of files) {
    assert.ok(map.nodes[f], `${f} has a node`);
    assert.ok(READ_STATES.includes(map.nodes[f].read), `${f}: ${map.nodes[f].read}`);
    if (map.nodes[f].read === 'text-only' || map.nodes[f].read === 'unread') assert.ok(READ_REASONS.includes(map.nodes[f].reason), f);
  }
  assert.equal(map.nodes['src/api/history.js'].read, 'syntactic');
  assert.equal(map.nodes['src/api/history.js'].extractor, 'core');
  assert.deepEqual(
    { read: map.nodes['src/services/api.rb'].read, reason: map.nodes['src/services/api.rb'].reason, lang: map.nodes['src/services/api.rb'].lang },
    { read: 'text-only', reason: 'no-extractor-for-language', lang: 'ruby' },
  );
  assert.equal(map.nodes['src/lib/logo.png'].reason, 'binary');
  assert.equal(map.nodes['src/lib/huge.js'].reason, 'too-large');
  assert.equal(map.nodes['src/lib/bad.js'].reason, 'invalid-utf8');
  assert.equal(map.nodes['.env'].reason, 'secret-never-read');
  assert.equal(map.nodes['README.md'].read, 'text-only');
  assert.deepEqual(map.nodes['src/lib/dyn.js'].partial, ['dynamic-import', 'unresolved-import']);
  assert.equal(map.nodes['src/lib/dyn.js'].read, 'syntactic');
  assert.ok(map.unresolved.some((u) => u.from === 'src/lib/dyn.js' && u.kind === 'dynamic-import' && u.at === 'src/lib/dyn.js:1'));
  assert.ok(map.unresolved.some((u) => u.from === 'src/lib/dyn.js' && u.kind === 'unresolved-import' && u.detail === './missing'));
  assert.equal(map.nodes['src/lib/strings.js'].partial, undefined, 'import-looking text inside a string is not an import');
  // Ignored files are listed, not dropped.
  assert.ok(coverage.ignored.some((g) => g.pattern === 'factory/**' && g.files.includes('factory/sections.json')));
  assert.equal(coverage.by_section.backend['text-only'] >= 1, true);
  assert.equal(coverage.by_language.ruby['text-only'], 1);
});

test('coverage: an extractor that throws marks the file extractor-error, and check fails', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  const env = { ...process.env, FACTORY_FAULT: 'extract:src/ui/widget.js' };
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', env });
  assert.equal(run('map', 'build').status, 0);
  const map = JSON.parse(readFileSync(join(root, 'factory/map/map.json'), 'utf8'));
  assert.equal(map.nodes['src/ui/widget.js'].read, 'unread');
  assert.equal(map.nodes['src/ui/widget.js'].reason, 'extractor-error');
  const check = run('map', 'check');
  assert.equal(check.status, 1, check.stdout);
  assert.match(check.stdout, /src\/ui\/: 1 file\(s\): widget\.js \(extractor-error/);
});

test('coverage: build writes coverage.json, deterministic, never lists its own outputs', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const first = readFileSync(join(root, 'factory/map/coverage.json'), 'utf8');
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  assert.equal(readFileSync(join(root, 'factory/map/coverage.json'), 'utf8'), first);
  assert.doesNotMatch(first, /factory\/map\/(map|coverage|cochange)\.json/);
  assert.doesNotMatch(first, /T\d\d:\d\d/, 'no timestamps');
  assert.equal(runCli(root, ['map', 'check']).code, 0);
});

// ---------- impact status ----------

const goFixture = () =>
  makeFixture({
    files: {
      'src/api/legacy.rb': 'module Api\n\n# Serves /api/history; reads the history table.\ndef history; end\nend\n',
    },
  });

test('impact: complete when every code file in scope was read (exit 0)', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/history.js']);
  assert.equal(r.status, 'complete');
  assert.deepEqual(r.unknown.files, []);
  const cli = runCli(root, ['impact', 'src/api/history.js']);
  assert.equal(cli.code, 0, cli.out);
  assert.match(cli.out, /Coverage: complete/);
});

test('impact: a target that was not read is unknown (exit 4), never "no dependents"', (t) => {
  const root = goFixture();
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/legacy.rb']);
  assert.equal(r.status, 'unknown');
  assert.deepEqual(r.unknown.targets, [{ target: 'src/api/legacy.rb', read: 'text-only', reason: 'no-extractor-for-language', lang: 'ruby' }]);
  const text = formatImpact(r);
  assert.match(text, /UNKNOWN: src\/api\/legacy\.rb was not read \(no-extractor-for-language: ruby\)/);
  assert.doesNotMatch(text, /^\s*nothing found\s*$/m, 'never a bare "nothing found"');
  assert.match(text, /nothing found among read files/);
  const cli = runCli(root, ['impact', 'src/api/legacy.rb']);
  assert.equal(cli.code, 4, cli.out);
  assert.equal(runCli(root, ['impact', 'src/api/legacy.rb', '--allow-partial']).code, 0);
  const json = JSON.parse(runCli(root, ['impact', 'src/api/legacy.rb', '--json']).out);
  assert.equal(json.status, 'unknown');
});

test('impact: unread code nearby makes the answer partial (exit 3), with text mentions kept apart', (t) => {
  const root = goFixture();
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['route:/api/history']);
  assert.equal(r.status, 'partial');
  assert.ok(r.unknown.files.some((f) => f.file === 'src/api/legacy.rb' && f.reason === 'no-extractor-for-language' && f.section === 'api'));
  assert.ok(r.unknown.mentions.some((m) => m.file === 'src/api/legacy.rb' && m.hit === '/api/history' && m.at === 'src/api/legacy.rb:3' && m.read === 'text-only'));
  assert.ok(!r.candidates.some((c) => c.file === 'src/api/legacy.rb'), 'mentions never become candidates');
  assert.equal(r.unknown.by_reason['no-extractor-for-language'], 1);
  assert.match(formatImpact(r), /COVERAGE: PARTIAL/);
  assert.match(formatImpact(r), /Text mentions \(search-based, not links\)/);
  assert.equal(runCli(root, ['impact', 'route:/api/history']).code, 3);
  assert.equal(runCli(root, ['impact', 'route:/api/history', '--allow-partial']).code, 0);
});

test('impact: allow-listed unread code does not make an answer partial', (t) => {
  const root = goFixture();
  t.after(() => cleanup(root));
  writeFiles(root, { 'factory/map/settings.json': { coverage: { allow: [{ paths: ['**/*.rb'], reason: 'Ruby side is checked by rubocop in CI' }] } } });
  runCli(root, ['map', 'build']);
  assert.equal(impact(root, ['route:/api/history']).status, 'complete');
});

test('impact: dynamic imports in scope are unresolved callers (partial)', (t) => {
  const root = makeFixture({ files: { 'src/ui/lazy.js': "export const open = (n) => import(`./pages/${n}`);\n" } });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/ui/history.js']);
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.unknown.unresolved_callers, [{ file: 'src/ui/lazy.js', at: 'src/ui/lazy.js:1', kind: 'dynamic-import', detail: 'src/ui/pages/*' }]);
});

test('impact: an ignored file answers unknown instead of failing', (t) => {
  const root = makeFixture({ files: { 'src/ui/skipme.js': 'export const a = 1;\n' } });
  t.after(() => cleanup(root));
  const s = JSON.parse(readFileSync(join(root, 'factory/sections.json'), 'utf8'));
  s.ignore.push('src/ui/skipme.js');
  writeFiles(root, { 'factory/sections.json': s });
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/ui/skipme.js']);
  assert.equal(r.status, 'unknown');
  assert.equal(r.unknown.targets[0].reason, 'ignored-by-pattern');
  assert.equal(runCli(root, ['impact', 'src/ui/skipme.js']).code, 4);
  assert.throws(() => impact(root, ['src/nope.js']), /not in the map/);
  assert.equal(runCli(root, ['impact', 'src/nope.js']).code, 1);
});

// ---------- map check / CI ----------

test('check: unread code in a section without a written reason fails; an allow entry with a reason passes', (t) => {
  const root = goFixture();
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const bad = runCli(root, ['map', 'check']);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /api: 1 code file\(s\) not read and no reason written \(no-extractor-for-language: ruby 1\)/);
  assert.match(bad.out, /src\/api\/: 1 file\(s\): legacy\.rb/);

  writeFiles(root, { 'factory/map/settings.json': { coverage: { allow: [{ paths: ['src/api/*.rb'] }] } } });
  runCli(root, ['map', 'build']);
  const noReason = runCli(root, ['map', 'check']);
  assert.equal(noReason.code, 1);
  assert.match(noReason.out, /coverage\.allow\[0\] needs a "reason"/);

  writeFiles(root, { 'factory/map/settings.json': { coverage: { allow: [{ paths: ['src/api/*.rb'], reason: 'checked by rubocop' }] } } });
  runCli(root, ['map', 'build']);
  const ok = runCli(root, ['map', 'check']);
  assert.equal(ok.code, 0, ok.out);
});

test('check: unread code rising past the committed baseline fails (ratchet)', (t) => {
  const root = makeFixture({ files: { 'factory/map/settings.json': { coverage: { allow: [] } } } });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  commitAll(root, 'baseline');
  const base = git(root, 'rev-parse', 'HEAD');
  // Proven vendoring has a reason, so only the ratchet catches the rise.
  writeFiles(root, { 'src/lib/vendor/modules.txt': '', 'src/lib/go.mod': 'module x', 'src/lib/vendor/github.com/a/a.go': 'package a\n' });
  const stale = runCli(root, ['map', 'check']);
  assert.equal(stale.code, 1, stale.out);
  assert.match(stale.out, /backend: unread code rose from 0 to 1 file\(s\) since the baseline/);
  // Rebuilding and committing moves the committed baseline, but CI compares with the base branch.
  runCli(root, ['map', 'build']);
  commitAll(root, 'vendor go');
  assert.equal(runCli(root, ['map', 'check']).code, 0);
  const ci = runCli(root, ['check', '--base', base]);
  assert.equal(ci.code, 1, ci.out);
  assert.match(ci.out, /rose from 0 to 1/);
});
