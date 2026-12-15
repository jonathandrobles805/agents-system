// Regression tests for the safety and CLI defects found by the independent
// acceptance tester (hook fail-safe, secrets, unmapped files, symlinks,
// co-change ratio, card validation, CLI arguments, truncated output).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWrite, isSecretPath } from '../lib/scope.js';
import { checkCards } from '../lib/cards.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'bin', 'factory.js');
const HOOK = join(HERE, '..', 'hooks', 'scope-guard.js');

function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const card = (id, extra = {}) => ({ section: id, owner_agent: `${id}-agent`, purpose: 'p', skills: [], verify: ['npm test'], ...extra });

function makeRepo({ sections, files = {}, cards, useGit = true }) {
  const root = mkdtempSync(join(tmpdir(), 'v3-'));
  const all = {
    'factory/sections.json': JSON.stringify({ version: 1, sections }),
    ...Object.fromEntries(Object.keys(sections).map((id) => [`factory/cards/${id}.json`, JSON.stringify(card(id))])),
    ...(cards || {}),
    ...files,
  };
  for (const [f, body] of Object.entries(all)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), body);
  }
  if (useGit) {
    git(root, 'init', '-q');
    git(root, 'config', 'user.email', 't@t');
    git(root, 'config', 'user.name', 't');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'init');
  }
  return root;
}

const BASIC = {
  ui: { paths: ['src/ui/**'] },
  api: { paths: ['src/api/**'] },
  b1: { paths: ['shared/**'] },
  b2: { paths: ['shared/**'] },
  cfg: { paths: ['factory/**', '.claude/**', '.factory/**'] },
  env: { paths: ['.env*', 'certs/**', 'keys/**'] },
};
const BASIC_FILES = { 'src/ui/App.jsx': '1', 'src/api/h.js': '1', 'shared/x.js': '1', 'README.md': '#' };

function hook(root, input, args = []) {
  const r = spawnSync(process.execPath, [HOOK, ...args], {
    cwd: root,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
  });
  return { code: r.status, err: r.stderr };
}
const write = (root, file) => ({ tool_name: 'Write', cwd: root, tool_input: { file_path: join(root, file), content: 'x' } });

function cli(root, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: r.stdout + r.stderr };
}

// ---------- 2: the hook fails safe ----------
test('hook: unreadable or incomplete input for a write blocks with exit 2, never 1', () => {
  const root = makeRepo({ sections: BASIC, files: BASIC_FILES });
  const bad = [
    '', 'not json at all', 'null', '[1,2,3]', '"text"', '42', '{}',
    '{"tool_name":"Write"}',
    '{"tool_name":"Write","tool_input":null}',
    '{"tool_name":"Write","tool_input":[]}',
    '{"tool_name":"Write","tool_input":{}}',
    '{"tool_name":"Edit","tool_input":{"file_path":""}}',
    '{"tool_name":"MultiEdit","tool_input":{"file_path":42}}',
    '{"tool_name":"NotebookEdit","tool_input":{"content":"x"}}',
  ];
  for (const input of bad) {
    for (const args of [[], ['--section', 'ui'], ['--allow-factory']]) {
      const r = hook(root, input, args);
      assert.equal(r.code, 2, `input ${JSON.stringify(input)} with ${args.join(' ') || 'no args'} gave exit ${r.code}`);
      assert.match(r.err, /Blocked by scope-guard/);
    }
  }
});

test('hook: tools that do not write are allowed', () => {
  const root = makeRepo({ sections: BASIC, files: BASIC_FILES });
  for (const tool of ['Read', 'Bash', 'Grep', 'SomeNewTool']) {
    const r = hook(root, { tool_name: tool, cwd: root, tool_input: { file_path: join(root, 'src/api/h.js'), command: 'x' } }, ['--section', 'ui']);
    assert.equal(r.code, 0, tool);
  }
});

test('hook: an internal failure blocks (no sections.json), and --section needs a value', () => {
  const root = mkdtempSync(join(tmpdir(), 'v3-empty-'));
  writeFileSync(join(root, 'a.js'), '1');
  assert.equal(hook(root, write(root, 'a.js'), ['--allow-factory']).code, 2);
  const repo = makeRepo({ sections: BASIC, files: BASIC_FILES });
  assert.equal(hook(repo, write(repo, 'src/ui/App.jsx'), ['--section']).code, 2);
  assert.equal(hook(repo, write(repo, 'src/ui/App.jsx'), ['--section', 'ui']).code, 0);
});

// ---------- 3: rules that apply without --section ----------
test('without --section: unmapped and doubly-mapped files are blocked, mapped files allowed', () => {
  const root = makeRepo({ sections: BASIC, files: BASIC_FILES });
  assert.equal(checkWrite(root, 'README.md', { allowFactory: true }).allowed, false);
  assert.match(checkWrite(root, 'README.md', { allowFactory: true }).reason, /no section/);
  assert.equal(checkWrite(root, 'orphan/new.js', {}).allowed, false);
  assert.match(checkWrite(root, 'shared/x.js', { allowFactory: true }).reason, /more than one section/);
  assert.equal(checkWrite(root, 'src/api/h.js', { allowFactory: true }).allowed, true);
  assert.equal(checkWrite(root, 'src/api/new-file.js', {}).allowed, true);
  // the hook gives the same answers
  assert.equal(hook(root, write(root, 'README.md'), ['--allow-factory']).code, 2);
  assert.equal(hook(root, write(root, 'src/api/h.js'), ['--allow-factory']).code, 0);
});

test('secrets are blocked for every agent, example env files are not', () => {
  for (const f of ['.env', 'app/.env', '.env.local', '.env.production', 'certs/server.pem', 'keys/api.key', 'id_rsa', 'deploy/id_ed25519.pub']) {
    assert.equal(isSecretPath(f), true, f);
  }
  for (const f of ['.env.example', '.env.sample', 'config/.env.template', 'src/env.js', 'keyboard.js', 'src/keys.ts']) {
    assert.equal(isSecretPath(f), false, f);
  }
  const root = makeRepo({ sections: BASIC, files: { ...BASIC_FILES, '.env.example': 'A=' } });
  for (const opts of [{}, { allowFactory: true }, { section: 'env' }, { section: 'env', allowFactory: true }]) {
    assert.equal(checkWrite(root, '.env', opts).allowed, false);
    assert.match(checkWrite(root, '.env', opts).reason, /secrets/);
    assert.equal(checkWrite(root, 'certs/server.pem', opts).allowed, false);
  }
  assert.equal(checkWrite(root, '.env.example', { section: 'env' }).allowed, true);
  assert.equal(hook(root, write(root, '.env'), ['--allow-factory']).code, 2);
});

test('factory config: only with --allow-factory, any letter case', () => {
  const root = makeRepo({ sections: BASIC, files: BASIC_FILES });
  assert.equal(checkWrite(root, 'factory/sections.json', {}).allowed, false);
  assert.equal(checkWrite(root, 'factory/sections.json', { section: 'cfg' }).allowed, false);
  assert.equal(checkWrite(root, 'FACTORY/sections.json', { section: 'ui' }).allowed, false);
  assert.equal(checkWrite(root, 'factory/sections.json', { allowFactory: true }).allowed, true);
  assert.equal(checkWrite(root, '.factory/scope.json', { allowFactory: true }).allowed, true);
});

// ---------- 8: symlinks ----------
test('symlinks: the real path must pass every rule too', () => {
  const root = makeRepo({ sections: { ...BASIC, ui: { paths: ['src/ui/**'] } }, files: BASIC_FILES });
  symlinkSync(join(root, 'src/api'), join(root, 'src/ui/link'));
  const r = checkWrite(root, 'src/ui/link/h.js', { section: 'ui' });
  assert.equal(r.allowed, false);
  assert.match(r.reason, /src\/api\/h\.js/);
  // a new file in a new folder under the link is resolved too
  assert.equal(checkWrite(root, 'src/ui/link/deep/new.js', { section: 'ui' }).allowed, false);
  // a link that leaves the repository
  const outsideDir = mkdtempSync(join(tmpdir(), 'v3-out-'));
  symlinkSync(outsideDir, join(root, 'src/ui/out'));
  const o = checkWrite(root, 'src/ui/out/x.js', { section: 'ui' });
  assert.equal(o.allowed, false);
  assert.match(o.reason, /outside the repository/);
  // a link to a secret
  writeFileSync(join(root, 'src/ui/notes.txt'), 'x');
  symlinkSync(join(root, '.env-real-target'), join(root, 'src/ui/cfg'));
  writeFileSync(join(root, '.env'), 'SECRET=1');
  symlinkSync(join(root, '.env'), join(root, 'src/ui/env-link'));
  assert.equal(checkWrite(root, 'src/ui/env-link', { section: 'ui' }).allowed, false);
  assert.equal(hook(root, write(root, 'src/ui/link/h.js'), ['--section', 'ui']).code, 2);
  // ordinary file in own section still allowed
  assert.equal(checkWrite(root, 'src/ui/App.jsx', { section: 'ui' }).allowed, true);
});

// ---------- 7: co-change ratio ----------
test('co-change: single-file commits count toward each file total', () => {
  const root = makeRepo({ sections: { app: { paths: ['src/**'] }, cfg: { paths: ['factory/**'] } }, files: { 'src/a.js': '1\n', 'src/b.js': '1\n' } });
  const touch = (...fs) => {
    for (const f of fs) appendFileSync(join(root, f), '// x\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'c');
  };
  for (let i = 0; i < 4; i++) touch('src/a.js', 'src/b.js');
  for (let i = 0; i < 10; i++) {
    touch('src/a.js');
    touch('src/b.js');
  }
  assert.equal(cli(root, 'map', 'build').code, 0);
  assert.equal(cli(root, 'map', 'cochange').code, 0);
  const co = JSON.parse(execFileSync('cat', [join(root, 'factory/map/cochange.json')], { encoding: 'utf8' }));
  // Together 5 times (the first commit adds both) out of 15 for each file:
  // 0.33, under the 0.5 minimum. Before the fix the 10 single-file commits
  // were left out and this pair was reported at 100%.
  assert.deepEqual(co.pairs, []);
  // a strong pair is still found
  for (let i = 0; i < 12; i++) touch('src/a.js', 'src/b.js');
  cli(root, 'map', 'cochange');
  const co2 = JSON.parse(execFileSync('cat', [join(root, 'factory/map/cochange.json')], { encoding: 'utf8' }));
  assert.equal(co2.pairs.length, 1);
  // 17 together out of 27 commits each: 0.63.
  assert.equal(co2.pairs[0].together, 17);
  assert.equal(co2.pairs[0].ratio, 0.63);
});

test('co-change: outside a git repository it fails clearly', () => {
  const root = makeRepo({ sections: { app: { paths: ['src/**', 'factory/**'] } }, files: { 'src/a.js': '1' }, useGit: false });
  assert.equal(cli(root, 'map', 'build').code, 0);
  const r = cli(root, 'map', 'cochange');
  assert.equal(r.code, 1);
  assert.match(r.out, /not a git repository/);
});

test('co-change: without a map it says to build the map first', () => {
  const root = makeRepo({ sections: { app: { paths: ['src/**', 'factory/**'] } }, files: { 'src/a.js': '1' } });
  const r = cli(root, 'map', 'cochange');
  assert.equal(r.code, 1);
  assert.match(r.out, /factory map build/);
});

// ---------- 12: cards ----------
test('cards: section is required, blank values are rejected', () => {
  const sections = { app: { paths: ['src/**', 'factory/**'] } };
  const files = { 'src/a.js': '1' };
  const withCard = (c) => makeRepo({ sections, files, cards: { 'factory/cards/app.json': JSON.stringify(c) }, useGit: false });

  const { section, ...noSection } = card('app');
  assert.match(checkCards(withCard(noSection)).errors.join('\n'), /missing "section"/);
  assert.match(checkCards(withCard(card('app', { verify: ['  '] }))).errors.join('\n'), /"verify" has a blank entry/);
  assert.match(checkCards(withCard(card('app', { skills: [''] }))).errors.join('\n'), /"skills" has a blank entry/);
  assert.match(checkCards(withCard(card('app', { invariants: [' '] }))).errors.join('\n'), /"invariants" has a blank entry/);
  assert.match(checkCards(withCard(card('app', { owner_agent: '' }))).errors.join('\n'), /"owner_agent" is blank/);
  assert.match(checkCards(withCard(card('app', { purpose: '   ' }))).errors.join('\n'), /"purpose" is blank/);
  assert.match(checkCards(withCard(card('app', { section: 'other' }))).errors.join('\n'), /must match/);
  assert.deepEqual(checkCards(withCard(card('app'))).errors, []);
});

// ---------- 14: CLI ----------
test('CLI: help, unknown flags and --depth', () => {
  const root = makeRepo({ sections: { app: { paths: ['src/**', 'factory/**'] } }, files: { 'src/a.js': 'import "./b.js";', 'src/b.js': '1' } });
  assert.equal(cli(root).code, 0);
  assert.equal(cli(root, '--help').code, 0);
  assert.equal(cli(root, '-h').code, 0);
  assert.equal(cli(root, 'impact', '--help').code, 0);
  assert.match(cli(root, '--help').out, /factory impact/);
  assert.equal(cli(root, 'not-a-command').code, 1);
  const bogus = cli(root, 'sections', '--bogus');
  assert.equal(bogus.code, 1);
  assert.match(bogus.out, /Valid flags: --repo/);
  assert.equal(cli(root, 'map', 'build').code, 0);
  for (const d of ['abc', '0', '-1', '1.5', '']) {
    const r = cli(root, 'impact', 'src/b.js', '--depth', d);
    assert.equal(r.code, 1, `--depth ${JSON.stringify(d)}`);
  }
  assert.equal(cli(root, 'impact', 'src/b.js', '--depth', '3').code, 0);
  assert.equal(cli(root, 'impact', 'src/b.js', '--depth').code, 1);
});

test('CLI: impact accepts ./paths and absolute paths inside the repo', () => {
  const root = makeRepo({ sections: { app: { paths: ['src/**', 'factory/**'] } }, files: { 'src/a.js': 'import "./b.js";', 'src/b.js': '1' } });
  cli(root, 'map', 'build');
  for (const t of ['src/b.js', './src/b.js', join(root, 'src/b.js')]) {
    const r = cli(root, 'impact', t, '--json');
    assert.equal(r.code, 0, t);
    assert.deepEqual(JSON.parse(r.out).targets, ['src/b.js']);
  }
  assert.equal(cli(root, 'impact', '/etc/passwd').code, 1);
});

test('CLI: scope-check with a bad ref prints one clear line', () => {
  const root = makeRepo({ sections: { app: { paths: ['src/**', 'factory/**'] } }, files: { 'src/a.js': '1' } });
  const r = cli(root, 'scope-check', '--base', 'no-such-branch');
  assert.equal(r.code, 1);
  assert.equal(r.out.trim().split('\n').length, 1);
  assert.match(r.out, /git ref "no-such-branch" was not found/);
  assert.doesNotMatch(r.out, /fatal:|usage: git/);
});

// ---------- large output through a pipe ----------
test('CLI: large impact --json output is complete through a pipe', () => {
  const files = { 'src/core.js': 'export const x = 1;' };
  for (let i = 0; i < 2500; i++) files[`src/feature/module-with-a-long-name-${i}.js`] = "import { x } from '../core.js';";
  const root = makeRepo({ sections: { app: { paths: ['src/**', 'factory/**'] } }, files });
  assert.equal(cli(root, 'map', 'build').code, 0);
  // through spawnSync's pipe
  const r = cli(root, 'impact', 'src/core.js', '--json');
  assert.equal(r.code, 0);
  assert.ok(r.out.length > 300 * 1024, `output was only ${r.out.length} bytes`);
  assert.equal(JSON.parse(r.out).candidates.length, 2500);
  // through a shell pipe
  const piped = execSync(`node ${JSON.stringify(CLI)} impact src/core.js --json | cat`, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.ok(piped.length > 300 * 1024);
  assert.equal(JSON.parse(piped).candidates.length, 2500);
});
