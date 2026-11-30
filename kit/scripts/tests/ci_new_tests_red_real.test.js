// #155: the acceptance cases for CI's new-tests-red check (hardening plan Step 5, #56 (d)), each on a REAL test runner:
// vitest 5 and 4, jest 30 (installed with npm into a cache shared by this file), pytest (pip), and a real cloned
// open-source repo (unjs/defu and its fix 11ba022). Each case is named after its number in #155.
//
// The runners are installed once per machine into <tmpdir>/kit-real-runners-v1/<name> and each small project links
// its node_modules there (ignored by the project's .gitignore, as a real checkout's node_modules is). The first run
// downloads them (about 100 MB); later runs reuse them. The defu clone is cached the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git } from './fixtures.js';
import { runScript, tmpPath } from './helpers.js';

// Nothing is installed outside the cache directory (<tmpdir>/kit-real-runners-v2, or $KIT_REAL_RUNNERS_CACHE): npm runs
// with its cache there (`npm ci` from the lockfiles in data/real-runners, every version pinned), pytest runs from a
// virtualenv there (pinned, with its dependencies), and the checks' own `npx` uses the same npm cache, so $HOME is not
// written. The first run downloads about 100 MB and clones unjs/defu; later runs reuse the cache. When the setup cannot
// install (no network): in CI (CI set) every case fails, loudly; elsewhere every case is skipped with the reason.
const CACHE = process.env.KIT_REAL_RUNNERS_CACHE || path.join(os.tmpdir(), 'kit-real-runners-v2');
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'real-runners');
const ident = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const PY = 'python3'; // the virtualenv's, first on PATH in every check (pyEnv)
const PYTEST = ['pytest==9.1.1', 'iniconfig==2.3.0', 'packaging==26.3', 'pluggy==1.6.0', 'pygments==2.21.0'];
const VENV = path.join(CACHE, 'pytest-9.1.1');
const NPM_CACHE = path.join(CACHE, 'npm-cache');
const inCI = () => Boolean(process.env.CI) && !['false', '0'].includes(process.env.CI);
const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 600000, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${(r.stderr || r.stdout || String(r.error ?? '')).trim().split('\n').slice(-2).join(' ')}`);
  return r;
};

/** node_modules for one of the pinned sets in data/real-runners, installed with `npm ci` into the cache. */
function modules(name) {
  const dir = path.join(CACHE, name);
  const done = path.join(dir, '.installed');
  if (!fs.existsSync(done)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(DATA, name, f), path.join(dir, f));
    sh('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error', `--cache=${NPM_CACHE}`, '--update-notifier=false'], { cwd: dir });
    fs.writeFileSync(done, name);
  }
  return path.join(dir, 'node_modules');
}
function pytestVenv() {
  const done = path.join(VENV, '.installed');
  if (fs.existsSync(done)) return;
  fs.rmSync(VENV, { recursive: true, force: true });
  sh('python3', ['-m', 'venv', VENV]);
  sh(path.join(VENV, 'bin', 'python'), ['-m', 'pip', 'install', '-q', '--no-cache-dir', '--disable-pip-version-check', '--no-deps', ...PYTEST]);
  fs.writeFileSync(done, PYTEST.join(' '));
}
function defuClone() {
  const src = path.join(CACHE, 'defu');
  if (fs.existsSync(path.join(src, '.installed'))) return;
  fs.rmSync(src, { recursive: true, force: true });
  sh('git', ['clone', '-q', 'https://github.com/unjs/defu', src], { timeout: 300000 });
  sh('git', ['cat-file', '-e', '11ba022^{commit}'], { cwd: src });
  fs.writeFileSync(path.join(src, '.installed'), '11ba022');
}

// everything at once, before any case: the cases share it
const SETUP = (() => {
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    // pm-tools: pnpm and yarn, pinned, for the wrapper cases (a CI runner may have neither)
    const nm = Object.fromEntries(['vitest-5.1.2', 'vitest-4.1.12', 'jest-30.5.2', 'pm-tools'].map((n) => [n, modules(n)]));
    pytestVenv();
    defuClone();
    return { nm };
  } catch (e) {
    return { why: `cannot install the real runners into ${CACHE}: ${e.message}`.replace(/\s+/g, ' ').slice(0, 400) };
  }
})();
/** A real-runner case: skipped locally when the setup could not install, failed in CI. */
function rtest(name, fn) {
  if (!SETUP.why) return test(name, fn);
  if (inCI()) return test(name, () => { throw new Error(`${SETUP.why} -- in CI, where the real-runner cases must run`); });
  return test(name, { skip: `${SETUP.why} (the network may be unavailable)` }, () => {});
}
const VITEST5 = () => SETUP.nm['vitest-5.1.2'];
const VITEST4 = () => SETUP.nm['vitest-4.1.12'];
const JEST = () => SETUP.nm['jest-30.5.2'];
const pyEnv = () => ({});
// the checks' runners write their per-user files (vitest 5: ~/.local/share/vitest) into the cache too
const checkEnv = () => ({
  PATH: [path.join(VENV, 'bin'), path.join(CACHE, 'pm-tools', 'node_modules', '.bin'), process.env.PATH].join(path.delimiter), npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false',
  XDG_DATA_HOME: path.join(CACHE, 'xdg', 'data'), XDG_CACHE_HOME: path.join(CACHE, 'xdg', 'cache'), XDG_CONFIG_HOME: path.join(CACHE, 'xdg', 'config'),
});

const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const commit = (root, msg) => {
  git(['add', '-A'], root);
  git([...ident, 'commit', '-q', '-m', msg], root);
};

/** A project on `main` with `files`, the base's kit.json test command `cmd`, and the lane branch wt/<slug> checked out. */
function project(t, { files, cmd, kit = {}, nm = null, slug = 'fix' }) {
  const root = path.join(tmpPath(t), 'proj');
  fs.mkdirSync(root, { recursive: true });
  git(['init', '-q', '-b', 'main'], root);
  write(root, '.gitignore', 'node_modules\n');
  write(root, '.claude/kit.json', JSON.stringify({ commands: { test: cmd }, ...kit }));
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  if (nm) fs.symlinkSync(nm, path.join(root, 'node_modules'), 'dir');
  commit(root, 'base');
  git(['checkout', '-q', '-b', `wt/${slug}`], root);
  return root;
}

/** Every file in the checkout (but .git and the linked node_modules) with a hash of its bytes, plus git status. */
function snapshot(root) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const rel = path.relative(root, p);
      if (rel === '.git' || rel === 'node_modules') continue;
      if (e.isDirectory()) { out.push(`${rel}/`); walk(p); } else out.push(`${rel} ${crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex')}`);
    }
  };
  walk(root);
  return { files: out.sort(), status: git(['status', '--porcelain', '--untracked-files=all'], root), head: git(['rev-parse', 'HEAD'], root) };
}

/** Run the check; assert the checkout is exactly as it was before (every case, #155 "Done when"). */
function check(t, root, env) {
  const before = snapshot(root);
  const r = runScript('ci_new_tests_red.js', ['--repo', root, '--base', 'main'], { env: { ...process.env, ...checkEnv(), ...env } });
  assert.deepEqual(snapshot(root), before, `the checkout is exactly as before the check\n${r.stdout}${r.stderr}`);
  return r;
}
const out = (r) => `exit ${r.returncode}\n${r.stdout}${r.stderr}`;
const passes = (r, n = 1) => {
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, new RegExp(`\\b${n} new test\\(s\\) fail on the base's code and pass on the branch`), out(r));
};
const flagged = (r, re) => {
  assert.equal(r.returncode, 1, out(r));
  assert.match(r.stderr, re, out(r));
};

// --- small projects --------------------------------------------------------------------------------------------------

// ESM (vitest): src/sum.js has a bug (adds one too many); two passing test files, so a runner's default CI output
// shows passing files as one line each.
const ESM = {
  'package.json': JSON.stringify({ type: 'module', scripts: { test: 'vitest run' } }),
  'src/sum.js': 'export const sum = (a, b) => a + b + 1;\nexport const twice = (a) => a * 2;\n',
  'tests/twice.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '../src/sum.js';\ntest('twice doubles', () => expect(twice(2)).toBe(4));\n",
  'tests/other.test.js': "import { test, expect } from 'vitest';\ntest('other holds', () => expect('a').toBe('a'));\n",
};
const ESM_FIX = { 'src/sum.js': 'export const sum = (a, b) => a + b;\nexport const twice = (a) => a * 2;\n' };
const ESM_SUM_TEST = { 'tests/sum.test.js': "import { describe, test, expect } from 'vitest';\nimport { sum } from '../src/sum.js';\ndescribe('sum', () => {\n  test('adds two numbers', () => expect(sum(2, 3)).toBe(5));\n});\n" };
const ESM_USELESS = { 'tests/useless.test.js': "import { test, expect } from 'vitest';\ntest('one is one', () => expect(1).toBe(1));\n" };

// CommonJS (jest), the same code
const CJS = {
  'package.json': JSON.stringify({ scripts: { test: 'jest --ci' } }),
  'src/sum.js': 'exports.sum = (a, b) => a + b + 1;\nexports.twice = (a) => a * 2;\n',
  'tests/twice.test.js': "const { twice } = require('../src/sum.js');\ntest('twice doubles', () => expect(twice(2)).toBe(4));\n",
  'tests/other.test.js': "test('other holds', () => expect('a').toBe('a'));\n",
};
const CJS_FIX = { 'src/sum.js': 'exports.sum = (a, b) => a + b;\nexports.twice = (a) => a * 2;\n' };
const CJS_SUM_TEST = { 'tests/sum.test.js': "const { sum } = require('../src/sum.js');\ndescribe('sum', () => {\n  test('adds two numbers', () => expect(sum(2, 3)).toBe(5));\n});\n" };
const CJS_USELESS = { 'tests/useless.test.js': "test('one is one', () => expect(1).toBe(1));\n" };

// Python (pytest)
const PYP = {
  'pytest.ini': '[pytest]\npythonpath = src\n',
  'src/calc.py': 'def add(a, b):\n    return a + b + 1\n\n\ndef twice(a):\n    return a * 2\n',
  'tests/test_twice.py': 'from calc import twice\n\n\ndef test_twice_doubles():\n    assert twice(2) == 4\n',
  'tests/test_other.py': 'def test_other_holds():\n    assert "a" == "a"\n',
};
const PY_FIX = { 'src/calc.py': 'def add(a, b):\n    return a + b\n\n\ndef twice(a):\n    return a * 2\n' };
const PY_ADD_TEST = { 'tests/test_add.py': 'from calc import add\n\n\ndef test_adds_two_numbers():\n    assert add(2, 3) == 5\n' };
const PY_USELESS = { 'tests/test_useless.py': 'def test_one_is_one():\n    assert 1 == 1\n' };

function lane(root, files, msg = 'lane work') {
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  commit(root, msg);
}

// --- #155 case 1: default reporters give no per-test results ---------------------------------------------------------

const DEFAULT_OUTPUT = [
  { runner: 'vitest 5', cmd: 'npx vitest run', nm: VITEST5, base: ESM, fix: ESM_FIX, good: ESM_SUM_TEST, bad: ESM_USELESS },
  { runner: 'vitest 4', cmd: 'npx vitest run', nm: VITEST4, base: ESM, fix: ESM_FIX, good: ESM_SUM_TEST, bad: ESM_USELESS },
  { runner: 'vitest 5 via npm test', cmd: 'npm test', nm: VITEST5, base: ESM, fix: ESM_FIX, good: ESM_SUM_TEST, bad: ESM_USELESS },
  { runner: 'vitest 5 --reporter=junit', cmd: 'npx vitest run --reporter=junit', nm: VITEST5, base: ESM, fix: ESM_FIX, good: ESM_SUM_TEST, bad: ESM_USELESS },
  { runner: 'vitest 5 --reporter=github-actions --reporter=default', cmd: 'npx vitest run --reporter=github-actions --reporter=default', nm: VITEST5, base: ESM, fix: ESM_FIX, good: ESM_SUM_TEST, bad: ESM_USELESS },
  { runner: 'jest 30', cmd: 'npx jest --ci', nm: JEST, base: CJS, fix: CJS_FIX, good: CJS_SUM_TEST, bad: CJS_USELESS },
  { runner: 'jest 30 via npm test', cmd: 'npm test', nm: JEST, base: CJS, fix: CJS_FIX, good: CJS_SUM_TEST, bad: CJS_USELESS },
  { runner: 'pytest -q', cmd: `${PY} -m pytest -q`, py: true, base: PYP, fix: PY_FIX, good: PY_ADD_TEST, bad: PY_USELESS },
  { runner: 'pytest -v', cmd: `${PY} -m pytest -v`, py: true, base: PYP, fix: PY_FIX, good: PY_ADD_TEST, bad: PY_USELESS },
  { runner: 'pytest', cmd: 'pytest', py: true, base: PYP, fix: PY_FIX, good: PY_ADD_TEST, bad: PY_USELESS },
];

for (const c of DEFAULT_OUTPUT) {
  rtest(`#155 case 1: ${c.runner} (\`${c.cmd}\`), default CI output: a real fix with a real new test passes, a test that proves nothing is flagged`, (t) => {
    const nm = c.nm ? c.nm() : null;
    const good = project(t, { files: c.base, cmd: c.cmd, nm });
    lane(good, { ...c.fix, ...c.good }, 'fix sum, with its test');
    passes(check(t, good));
    const bad = project(t, { files: c.base, cmd: c.cmd, nm });
    lane(bad, c.bad, 'a test that proves nothing');
    flagged(check(t, bad), /one.is.one: already passes on the base's code/i);
  });
}

rtest('#155 case 1: the runners\' AI-agent reporters (jest and vitest print only failures when AI_AGENT or CLAUDECODE is set) do not change the result', (t) => {
  const root = project(t, { files: CJS, cmd: 'npx jest --ci', nm: JEST() });
  lane(root, { ...CJS_FIX, ...CJS_SUM_TEST });
  passes(check(t, root, { AI_AGENT: 'some-agent', CLAUDECODE: '1' }));
  const v = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(v, { ...ESM_FIX, ...ESM_SUM_TEST });
  passes(check(t, v, { AI_AGENT: 'some-agent', CLAUDECODE: '1' }));
});

// --- #155 case 2: a real repo, unjs/defu, fix 11ba022 ----------------------------------------------------------------

function defu(t) {
  const src = path.join(CACHE, 'defu');
  const root = path.join(tmpPath(t), 'defu');
  git(['clone', '-q', src, root], os.tmpdir());
  git(['checkout', '-q', '-B', 'main', '11ba022^'], root);
  // the base's kit.json, as bootstrap writes it for a vitest project
  write(root, '.claude/kit.json', JSON.stringify({ commands: { test: 'npx vitest run' } }));
  commit(root, 'kit.json');
  fs.symlinkSync(VITEST4(), path.join(root, 'node_modules'), 'dir');
  return root;
}

rtest('#155 case 2: unjs/defu at 11ba022^ with `npx vitest run`: the real fix 11ba022 and its new test pass', (t) => {
  const root = defu(t);
  git(['checkout', '-q', '-b', 'wt/inherited-props'], root);
  git([...ident, 'cherry-pick', '11ba022'], root);
  const r = check(t, root);
  passes(r);
  assert.match(r.stdout, /should ignore inherited enumerable properties/, out(r));
});

rtest('#155 case 2: unjs/defu at 11ba022^ with `npx vitest run`: a new `expect(1).toBe(1)` test is flagged, and the stray TAP line node:test prints is not taken for a test', (t) => {
  const root = defu(t);
  git(['checkout', '-q', '-b', 'wt/useless'], root);
  const f = path.join(root, 'test', 'defu.test.ts');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('describe("defu", () => {\n', 'describe("defu", () => {\n  it("is useless", () => {\n    expect(1).toBe(1);\n  });\n\n'));
  commit(root, 'a test that proves nothing');
  const r = check(t, root);
  flagged(r, /is useless: already passes on the base's code/);
  assert.doesNotMatch(r.stderr, /isPlainObject/, out(r));
  assert.match(r.stderr, /1 of 1 new test/, out(r));
});

// --- #155 case 3: jest --verbose, old tests counted as new ------------------------------------------------------------

rtest('#155 case 3: jest --verbose: a test added to an existing file is the only new test; the file\'s old tests are not counted as new', (t) => {
  const root = project(t, { files: CJS, cmd: 'npx jest --ci --verbose', nm: JEST() });
  fs.appendFileSync(path.join(root, 'tests', 'twice.test.js'), "const { sum } = require('../src/sum.js');\ntest('sum adds two numbers', () => expect(sum(2, 3)).toBe(5));\n");
  lane(root, CJS_FIX);
  const r = check(t, root);
  passes(r, 1);
  assert.doesNotMatch(r.stdout + r.stderr, /twice doubles/, out(r));
});

// --- #155 case 4: a file the branch deletes is left staged ------------------------------------------------------------

rtest('#155 case 4: vitest: a branch that deletes a file leaves the checkout exactly as the branch has it', (t) => {
  const root = project(t, { files: { ...ESM, 'src/old.js': 'export const old = 1;\n' }, cmd: 'npx vitest run', nm: VITEST5() });
  git(['rm', '-q', 'src/old.js'], root);
  lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
  passes(check(t, root)); // check() asserts the checkout is as before
  assert.ok(!fs.existsSync(path.join(root, 'src', 'old.js')));
});

// --- #155 case 5: renamed source files ---------------------------------------------------------------------------------

rtest('#155 case 5: vitest: a branch that renames a source file (and fixes it) is judged on the base\'s code under the new name; old tests stay old', (t) => {
  // a module of some size, so that git's rename detection (50% similar by default) pairs the old name with the new
  const more = 'export const half = (a) => a / 2;\nexport const third = (a) => a / 3;\nexport const square = (a) => a * a;\n';
  const files = { ...ESM, 'src/sum.js': ESM['src/sum.js'] + more };
  const root = project(t, { files, cmd: 'npx vitest run', nm: VITEST5() });
  git(['mv', 'src/sum.js', 'src/math.js'], root);
  lane(root, {
    'src/math.js': ESM_FIX['src/sum.js'] + more,
    'tests/twice.test.js': ESM['tests/twice.test.js'].replace('../src/sum.js', '../src/math.js'),
    'tests/sum.test.js': ESM_SUM_TEST['tests/sum.test.js'].replace('../src/sum.js', '../src/math.js'),
  }, 'rename sum.js to math.js, fix sum');
  const r = check(t, root);
  passes(r, 1);
  assert.doesNotMatch(r.stdout + r.stderr, /twice doubles/, out(r));
});

// --- #155 case 6: pytest's stale bytecode ------------------------------------------------------------------------------

rtest('#155 case 6: pytest: a red test whose fix keeps the file\'s size and second is still red on the base (no stale bytecode), and no __pycache__ is left', (t) => {
  const files = {
    'pytest.ini': '[pytest]\npythonpath = src\n',
    'src/calc.py': 'def sub(a, b):\n    return a + b\n',
    'tests/test_other.py': 'def test_other_holds():\n    assert "a" == "a"\n',
  };
  const root = project(t, { files, cmd: `${PY} -m pytest -q` });
  write(root, 'tests/test_sub.py', 'from calc import sub\n\n\ndef test_subtracts():\n    assert sub(5, 3) == 2\n');
  commit(root, 'the test');
  // the fix lands at the start of a second, so the base's file, checked out for the base run, has the same size and
  // (most likely) the same mtime second as the branch's, whose bytecode the branch run wrote
  // (the file system's clock is coarse and can lag Date.now() by some ms, hence 100-150 ms into the second)
  for (let ms = Date.now() % 1000; ms < 100 || ms > 150; ms = Date.now() % 1000) { /* wait */ }
  write(root, 'src/calc.py', 'def sub(a, b):\n    return a - b\n');
  commit(root, 'fix sub');
  const r = check(t, root);
  passes(r);
  const caches = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    if (e.name === '.git') return;
    if (e.name === '__pycache__' || e.name === '.pytest_cache') caches.push(path.join(d, e.name));
    else if (e.isDirectory()) walk(path.join(d, e.name));
  });
  walk(root);
  assert.deepEqual(caches, [], 'no bytecode or pytest cache is left in the checkout');
});

// --- #155 case 7: a new export (TypeError on base) and a new module (import error) are judged alike --------------------

rtest('#155 case 7: vitest: a new export of an existing module and a brand-new module, each with its new test, are judged alike (both pass)', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(root, {
    'src/sum.js': ESM['src/sum.js'] + 'export const half = (a) => a / 2;\n',
    'tests/half.test.js': "import { test, expect } from 'vitest';\nimport { half } from '../src/sum.js';\ntest('half halves', () => expect(half(4)).toBe(2));\n",
    'src/mul.js': 'export const mul = (a, b) => a * b;\n',
    'tests/mul.test.js': "import { test, expect } from 'vitest';\nimport { mul } from '../src/mul.js';\ntest('mul multiplies', () => expect(mul(2, 3)).toBe(6));\n",
  }, 'half and mul');
  const r = check(t, root);
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, /half halves: fails on the base/, out(r));
  assert.match(r.stdout, /mul multiplies: not proven by the base: it tests src\/mul\.js, which the branch creates/, out(r));
  assert.match(r.stdout, /2 new test\(s\) pass on the branch: 1 fail on the base's code, 1 not proven by the base/, out(r));
});

// --- #155 case 8: renaming an existing test (decision: flagged, with the test it replaces named) ------------------------

rtest('#155 case 8: vitest: renaming an existing test is flagged as passing on the base, naming the test it replaces and how to declare it', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(root, { 'tests/twice.test.js': ESM['tests/twice.test.js'].replace("'twice doubles'", "'twice doubles a number'") }, 'rename a test');
  const r = check(t, root);
  flagged(r, /twice doubles a number: already passes on the base's code/);
  assert.match(r.stderr, /replaces 'twice doubles'/, out(r));
  assert.match(r.stderr, /New tests may pass on the base:/, out(r));
});

// --- #155 case 9: timeouts --------------------------------------------------------------------------------------------

rtest('#155 case 9: pytest: a run that times out fails the check, and the output says which run timed out', (t) => {
  const root = project(t, { files: PYP, cmd: `${PY} -m pytest -q && sleep 15`, kit: { gate_timeout_min: 0.1 } });
  lane(root, { ...PY_FIX, ...PY_ADD_TEST });
  const started = Date.now();
  const r = check(t, root);
  flagged(r, /timed out after 6 s/);
  assert.ok(Date.now() - started < 40000, `the check stops the timed-out run (and what it started) instead of waiting for it: ${Date.now() - started} ms`);
});

// --- #155 case 10: a lane that creates a source file plus its test -------------------------------------------------------

const NEW_MODULE = [
  { runner: 'vitest 5', cmd: 'npx vitest run', nm: VITEST5, base: ESM, files: { 'src/mul.js': 'export const mul = (a, b) => a * b;\n', 'tests/mul.test.js': "import { test, expect } from 'vitest';\nimport { mul } from '../src/mul.js';\ntest('mul multiplies', () => expect(mul(2, 3)).toBe(6));\n" }, mod: 'src/mul.js' },
  { runner: 'jest 30', cmd: 'npx jest --ci', nm: JEST, base: CJS, files: { 'src/mul.js': 'exports.mul = (a, b) => a * b;\n', 'tests/mul.test.js': "const { mul } = require('../src/mul.js');\ntest('mul multiplies', () => expect(mul(2, 3)).toBe(6));\n" }, mod: 'src/mul.js' },
  { runner: 'pytest', cmd: `${PY} -m pytest -q`, py: true, base: PYP, files: { 'src/mul.py': 'def mul(a, b):\n    return a * b\n', 'tests/test_mul.py': 'from mul import mul\n\n\ndef test_mul_multiplies():\n    assert mul(2, 3) == 6\n' }, mod: 'src/mul.py' },
];
for (const c of NEW_MODULE) {
  rtest(`#155 case 10: ${c.runner}: a lane that creates a module and its test passes; a load error the new file does not explain is still flagged`, (t) => {
    const nm = c.nm ? c.nm() : null;
    const root = project(t, { files: c.base, cmd: c.cmd, nm });
    lane(root, c.files, 'a new module with its test');
    const r = check(t, root);
    // the #30 class: it only failed to load on the base, so it is accepted as not proven, never reported as failing there
    assert.equal(r.returncode, 0, out(r));
    assert.match(r.stdout, new RegExp(`not proven by the base: it tests ${c.mod.replace('.', '\\.')}, which the branch creates`), out(r));
    assert.match(r.stdout, /1 new test\(s\) pass on the branch: 0 fail on the base's code, 1 not proven by the base/, out(r));
  });
}

rtest('#155 case 10: vitest: a new test that cannot load on the base for a reason no new file explains (a config change only) is flagged as a load error', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  // the branch maps '#lib' to an existing module in package.json; the test exercises old code that already works
  lane(root, {
    'package.json': JSON.stringify({ type: 'module', imports: { '#lib': './src/sum.js' } }),
    'tests/lib.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '#lib';\ntest('twice via lib', () => expect(twice(3)).toBe(6));\n",
  }, 'an import map, and a test of old code through it');
  flagged(check(t, root), /twice via lib: no result on the base's code .*load error/);
});

// --- #155 case 11: refactor and test-only lanes, declared in the approved spec on the base --------------------------------

const DECLARED = '# Spec: tidy\n\n## Files to change\n\n- `src/sum.js`\n\nNew tests may pass on the base: a refactor; behaviour is unchanged and the new tests pin it\n';
rtest('#155 case 11: vitest: a refactor lane whose approved spec (on the base) declares it passes with tests that pass on the base', (t) => {
  const root = project(t, { files: { ...ESM, 'docs/specs/tidy.md': DECLARED }, cmd: 'npx vitest run', nm: VITEST5(), slug: 'tidy' });
  lane(root, {
    'src/sum.js': 'const add = (a, b) => a + b;\nexport const sum = (a, b) => add(a, b) + 1;\nexport const twice = (a) => add(a, a);\n',
    'tests/pin.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '../src/sum.js';\ntest('twice of zero', () => expect(twice(0)).toBe(0));\n",
  }, 'refactor');
  const r = check(t, root);
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, /twice of zero: passes on the base too, as the approved spec declares/, out(r));
});

rtest('#155 case 11: vitest: the same refactor lane is flagged when the declaration is missing, or is added by the branch itself', (t) => {
  const pin = { 'tests/pin.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '../src/sum.js';\ntest('twice of zero', () => expect(twice(0)).toBe(0));\n" };
  const none = project(t, { files: { ...ESM, 'docs/specs/tidy.md': '# Spec: tidy\n' }, cmd: 'npx vitest run', nm: VITEST5(), slug: 'tidy' });
  lane(none, pin);
  flagged(check(t, none), /twice of zero: already passes on the base's code/);
  const self = project(t, { files: { ...ESM, 'docs/specs/tidy.md': '# Spec: tidy\n' }, cmd: 'npx vitest run', nm: VITEST5(), slug: 'tidy' });
  lane(self, { ...pin, 'docs/specs/tidy.md': DECLARED });
  flagged(check(t, self), /twice of zero: already passes on the base's code/);
});

rtest('#155 case 11: pytest: a test-only lane declared in its approved spec passes', (t) => {
  const spec = '# Spec: cover\n\nNew tests may pass on the base: test-only lane, covering existing behaviour\n';
  const root = project(t, { files: { ...PYP, 'docs/specs/cover.md': spec }, cmd: `${PY} -m pytest -q`, slug: 'cover' });
  lane(root, { 'tests/test_more.py': 'from calc import twice\n\n\ndef test_twice_of_zero():\n    assert twice(0) == 0\n' });
  const r = check(t, root);
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, /test_twice_of_zero: passes on the base too, as the approved spec declares/, out(r));
});

// --- #155 case 12: known limits, pinned (deliberate tricks; listed, not blocked) -----------------------------------------

rtest('#155 case 12 (known limits, pinned): a test that imports its module inside the test body fails on the base as a reported failure; a test file outside the test-path pattern is not judged', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(root, {
    'src/mul.js': 'export const mul = (a, b) => a * b;\n',
    'tests/mul.test.js': "import { test, expect } from 'vitest';\ntest('mul multiplies', async () => {\n  const { mul } = await import('../src/mul.js');\n  expect(mul(2, 3)).toBe(6);\n});\n",
  });
  const r = check(t, root);
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, /mul multiplies: fails on the base/, out(r));
  const outside = project(t, { files: { ...ESM, 'vitest.config.js': "export default { test: { include: ['**/*.test.js', 'checks/**/*.js'] } };\n" }, cmd: 'npx vitest run', nm: VITEST5() });
  lane(outside, { 'checks/useless.js': "import { test, expect } from 'vitest';\ntest('one is one', () => expect(1).toBe(1));\n" });
  assert.match(check(t, outside).stdout, /changes no test file/);
});

// --- #155 case 13: CI cost -----------------------------------------------------------------------------------------------

rtest('#155 case 13: vitest: the extra runs run only the changed test files (an unrelated test file is not run), and the output states the runs', (t) => {
  const marker = path.join(tmpPath(t), 'slow-ran');
  const slow = `import fs from 'node:fs';\nimport { test, expect } from 'vitest';\ntest('slow holds', () => { fs.appendFileSync(${JSON.stringify(marker)}, 'x'); expect(1).toBe(1); });\n`;
  const root = project(t, { files: { ...ESM, 'tests/slow.test.js': slow }, cmd: 'npx vitest run', nm: VITEST5() });
  fs.appendFileSync(path.join(root, 'tests', 'twice.test.js'), "import { sum } from '../src/sum.js';\ntest('sum adds two numbers', () => expect(sum(2, 3)).toBe(5));\n");
  lane(root, ESM_FIX);
  const r = check(t, root);
  passes(r);
  assert.ok(!fs.existsSync(marker), `the unrelated test file was run ${fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').length : 0} time(s)`);
  assert.match(r.stdout, /3 runs of the 1 changed test file\(s\)/, out(r));
});

// --- review of #155 (fix 2): run 2b took any test that loaded once the branch's new files were added as proof --------

rtest('#155 review V1: vitest and pytest: a test of EXISTING code that imports a junk file the branch creates is flagged, not taken as failing on the base', (t) => {
  const v = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(v, {
    'src/noop.js': 'export const noop = () => {};\n',
    'tests/three.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '../src/sum.js';\nimport { noop } from '../src/noop.js';\ntest('twice of three', () => expect(twice(3)).toBe(6));\n",
  });
  flagged(check(t, v), /twice of three: passes with the code of src\/noop\.js removed/);
  const p = project(t, { files: PYP, cmd: `${PY} -m pytest -q` });
  lane(p, {
    'src/noop.py': 'def noop():\n    return None\n',
    'tests/test_three.py': 'from calc import twice\nfrom noop import noop\n\n\ndef test_twice_of_three():\n    assert twice(3) == 6\n',
  });
  flagged(check(t, p), /test_twice_of_three: passes with the code of src\/noop\.py removed/);
});

// --- this file's own setup: it must not change the machine it runs on, and must say why it cannot run -----------------

const SELF = new URL(import.meta.url).pathname;
function offlineRun(t, ci) {
  const home = tmpPath(t);
  const env = {
    ...process.env, KIT_REAL_RUNNERS_META: '1', KIT_REAL_RUNNERS_CACHE: path.join(tmpPath(t), 'cache'), HOME: home,
    HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9', http_proxy: 'http://127.0.0.1:9',
    npm_config_fetch_retries: '0', PIP_RETRIES: '0', PIP_TIMEOUT: '3',
  };
  for (const k of ['NO_PROXY', 'no_proxy', 'npm_config_noproxy', 'NODE_TEST_CONTEXT', 'CI', 'GITHUB_ACTIONS']) delete env[k];
  if (ci) env.CI = 'true';
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=case 4:|case 6:|the real fix 11ba022', SELF], { encoding: 'utf8', env, timeout: 300000 });
  return { ...r, home, text: `${r.stdout}${r.stderr}` };
}

test('setup: offline and not in CI, the real-runner cases skip with a clear message and write nothing to $HOME', { skip: process.env.KIT_REAL_RUNNERS_META === '1' }, (t) => {
  const r = offlineRun(t, false);
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /# pass 0/, r.text);
  assert.match(r.text, /# skipped 3/, r.text);
  assert.match(r.text, /SKIP .*cannot install .* \(the network may be unavailable\)/, r.text);
  assert.deepEqual(fs.readdirSync(r.home), [], 'nothing is written to $HOME (no ~/.npm, no ~/.cache/pip)');
});

test('setup: offline in CI (CI=true), the real-runner cases fail loudly instead of skipping', { skip: process.env.KIT_REAL_RUNNERS_META === '1' }, (t) => {
  const r = offlineRun(t, true);
  assert.notEqual(r.status, 0, r.text);
  assert.match(r.text, /# fail 3/, r.text);
  assert.match(r.text, /cannot install .* in CI, where the real-runner cases must run/, r.text);
  assert.deepEqual(fs.readdirSync(r.home), [], 'nothing is written to $HOME');
});

test('setup: online, the real-runner cases (npm, npx, vitest, jest, pytest, git) write nothing to $HOME', { skip: process.env.KIT_REAL_RUNNERS_META === '1' || Boolean(SETUP.why) }, (t) => {
  const home = tmpPath(t);
  const env = { ...process.env, KIT_REAL_RUNNERS_META: '1', HOME: home };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=case 4:|case 6:|the real fix 11ba022|case 1: jest 30 \\(', SELF], { encoding: 'utf8', env, timeout: 600000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /# pass 4/, r.stdout);
  const left = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { left.push(path.join(d, e.name)); if (e.isDirectory()) walk(path.join(d, e.name)); });
  walk(home);
  assert.deepEqual(left, [], 'nothing is written to $HOME');
});

test('setup: on a bare CI runner (PATH with only node, npm, npx, git, python3 and a shell; no pnpm, yarn or make) every real-runner case passes', { skip: process.env.KIT_REAL_RUNNERS_META === '1' || Boolean(SETUP.why) }, (t) => {
  const bare = tmpPath(t);
  const which = (c) => spawnSync('sh', ['-c', `command -v ${c}`], { encoding: 'utf8' }).stdout.trim();
  for (const c of ['node', 'npm', 'npx', 'git', 'python3', 'bash', 'sh', 'env', 'sleep']) fs.symlinkSync(which(c), path.join(bare, c));
  const env = { ...process.env, KIT_REAL_RUNNERS_META: '1', PATH: bare, CI: 'true' };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=^N6|case 1: (vitest 5 via npm|jest 30 via npm|pytest)|case 6', SELF], { encoding: 'utf8', env, timeout: 900000 });
  assert.equal(r.status, 0, r.stdout.split('\n').filter((l) => /^not ok|exit \d|new-tests-red:/.test(l)).join('\n'));
  assert.match(r.stdout, /# pass 8\b/, r.stdout.slice(-500));
});

test('setup: pytest runs from a virtualenv in the cache, pinned with its dependencies, never from the system Python; every npm runner is installed from a pinned lockfile', { skip: process.env.KIT_REAL_RUNNERS_META === '1' }, () => {
  const src = fs.readFileSync(SELF, 'utf8');
  assert.ok(!src.includes('--break-' + 'system-packages'), 'no install into the system Python');
  for (const p of PYTEST) assert.match(p, /^[a-z]+==\d/, p);
  for (const n of ['vitest-5.1.2', 'vitest-4.1.12', 'jest-30.5.2', 'pm-tools']) {
    const deps = JSON.parse(fs.readFileSync(path.join(DATA, n, 'package.json'), 'utf8')).dependencies;
    for (const [d, v] of Object.entries(deps)) assert.match(v, /^\d+\.\d+\.\d+$/, `${n}: ${d}@${v} is exact`);
    const lock = JSON.parse(fs.readFileSync(path.join(DATA, n, 'package-lock.json'), 'utf8'));
    assert.ok(Object.values(lock.packages).filter((x) => x.version).every((x) => x.integrity), `${n}: every package in the lockfile is pinned by its hash`);
  }
});

// --- second independent re-test of 8f9f0a4 (N1-N7) --------------------------------------------------------------------

rtest('N1: vitest: a test file whose tests do not start a line (one-line describe, test.concurrent) is judged, not skipped as "no test file"', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(root, {
    'tests/u1.test.js': "import { describe, test, expect } from 'vitest';\ndescribe('u', () => { test('useless', () => { expect(1).toBe(1); }); });\n",
    'tests/u2.test.js': "import { test, expect } from 'vitest';\ntest.concurrent('concurrent useless', async () => { expect(1).toBe(1); });\n",
  });
  const r = check(t, root);
  flagged(r, /u > useless: already passes on the base's code/);
  assert.match(r.stderr, /concurrent useless: already passes on the base's code/, out(r));
});

rtest('N1: pytest: a class-nested or async test is judged, not skipped as "no test file"', (t) => {
  const root = project(t, { files: PYP, cmd: `${PY} -m pytest -q` });
  lane(root, { 'tests/test_u.py': 'class TestU:\n    def test_useless(self): assert 1 == 1\n' });
  flagged(check(t, root, pyEnv()), /TestU > test_useless: already passes on the base's code/i);
  // an async test, which pytest without a plugin fails: judged (here: it fails on the branch), not skipped
  const a = project(t, { files: PYP, cmd: `${PY} -m pytest -q` });
  lane(a, { 'tests/test_a.py': 'async def test_async_useless():\n    assert 1 == 1\n' });
  flagged(check(t, a, pyEnv()), /test_async_useless: fails on the branch/);
});

const MUL_BASE = {
  ...ESM,
  'src/mul.js': 'export const mul = (a, b) => a * b;\n',
  'tests/mul.test.js': "import { describe, test, expect } from 'vitest';\nimport { mul } from '../src/mul.js';\ndescribe('mul', () => {\n  test('multiplies', () => expect(mul(2, 3)).toBe(6));\n});\n",
};
rtest('N3: vitest: a new test named like an old one (top level, or an exact duplicate in the same describe) is still a new test', (t) => {
  const top = project(t, { files: MUL_BASE, cmd: 'npx vitest run', nm: VITEST5() });
  fs.appendFileSync(path.join(top, 'tests', 'mul.test.js'), "test('multiplies', () => { expect(true).toBe(true); });\n");
  lane(top, {});
  flagged(check(t, top), /tests\/mul\.test\.js > multiplies: already passes on the base's code/);
  const dup = project(t, { files: MUL_BASE, cmd: 'npx vitest run', nm: VITEST5() });
  write(dup, 'tests/mul.test.js', MUL_BASE['tests/mul.test.js'].replace('toBe(6));\n});', "toBe(6));\n  test('multiplies', () => expect(true).toBe(true));\n});"));
  lane(dup, {});
  flagged(check(t, dup), /mul > multiplies: already passes on the base's code/);
});

rtest('N4: vitest: run on the lane branch itself, a test the base renamed since the branch point (in a file the branch never touched) is not the branch\'s', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  git(['checkout', '-q', 'main'], root);
  write(root, 'tests/twice.test.js', ESM['tests/twice.test.js'].replace("'twice doubles'", "'twice doubles small numbers'"));
  commit(root, 'the base renames a test');
  git(['checkout', '-q', 'wt/fix'], root);
  lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
  passes(check(t, root));
});

/** Run the check and send `sig` once the base's code is running (its module writes `marker` when imported). */
async function interrupted(t, sig) {
  const marker = path.join(tmpPath(t), 'base-running');
  const slowBase = `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, '1');\nconst until = Date.now() + 20000; while (Date.now() < until) {}\nexport const sum = (a, b) => a + b + 1;\nexport const twice = (a) => a * 2;\n`;
  const root = project(t, { files: { ...ESM, 'src/sum.js': slowBase }, cmd: 'npx vitest run', nm: VITEST5() });
  lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
  const before = snapshot(root);
  const { spawn } = await import('node:child_process');
  const env = { ...process.env, ...checkEnv() };
  delete env.NODE_TEST_CONTEXT;
  const c = spawn(process.execPath, [path.join(path.dirname(SELF), '..', 'ci_new_tests_red.js'), '--repo', root, '--base', 'main'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  c.stdout.on('data', (d) => { text += d; });
  c.stderr.on('data', (d) => { text += d; });
  const done = new Promise((res) => c.on('close', (code, signal) => res({ code, signal })));
  while (!fs.existsSync(marker)) await new Promise((res) => setTimeout(res, 50));
  c.kill(sig);
  const r = await done;
  return { root, before, r, text };
}
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  rtest(`N5: vitest: ${sig} during the base run puts the checkout back exactly and stops the run`, async (t) => {
    const started = Date.now();
    const { root, before, r, text } = await interrupted(t, sig);
    assert.deepEqual(snapshot(root), before, `the checkout is exactly as before\n${text}`);
    assert.notEqual(r.code, 0, text);
    assert.match(text, new RegExp(`stopped by ${sig}`), text);
    assert.ok(Date.now() - started < 15000, `the run is stopped, not waited for (${Date.now() - started} ms)`);
  });
}
rtest('N5: vitest: after SIGKILL during the base run (nothing can run then), the next run of the check puts the checkout back first', async (t) => {
  const { root, before, text } = await interrupted(t, 'SIGKILL');
  assert.notDeepEqual(snapshot(root), before, 'SIGKILL left the base\'s code in place (this is what the next run repairs)');
  await new Promise((res) => setTimeout(res, 500));
  const r = runScript('ci_new_tests_red.js', ['--repo', root, '--base', 'main'], { env: { ...process.env, ...checkEnv() } });
  assert.match(r.stdout + r.stderr, /put back the checkout an interrupted run left/, `${text}\n${out(r)}`);
  assert.deepEqual(snapshot(root), before, out(r));
});

rtest('N6: pnpm test, yarn test, `cd . && npx vitest run`, and jest with reporters:["summary"] in its config give per-test results', (t) => {
  for (const cmd of ['pnpm test', 'yarn test', 'pnpm run test', 'cd . && npx vitest run']) {
    const root = project(t, { files: ESM, cmd, nm: VITEST5() });
    lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
    passes(check(t, root));
  }
  const j = project(t, { files: { ...CJS, 'package.json': JSON.stringify({ jest: { reporters: ['summary'] } }) }, cmd: 'npx jest --ci', nm: JEST() });
  lane(j, { ...CJS_FIX, ...CJS_SUM_TEST });
  passes(check(t, j));
});

rtest('N6: a command the kit cannot extend (a shell script that runs vitest) is told what to change in the command, not to add a results pattern', (t) => {
  // a script rather than `make test`: a CI runner need not have make
  const root = project(t, { files: { ...ESM, 'run-tests.sh': 'npx vitest run\n' }, cmd: 'sh run-tests.sh', nm: VITEST5() });
  lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
  const r = check(t, root);
  assert.equal(r.returncode, 1, out(r));
  assert.match(r.stderr, /make commands\.test run the runner directly/, out(r));
  assert.doesNotMatch(r.stderr, /add a \{"fail"/, out(r));
});

rtest('N7: vitest: a command that already names a reporter (--reporter=verbose) counts each new test once', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run --reporter=verbose', nm: VITEST5() });
  lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
  passes(check(t, root), 1);
});
