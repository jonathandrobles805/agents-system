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
import { git } from './fixtures.js';
import { runScript, tmpPath } from './helpers.js';

const CACHE = path.join(os.tmpdir(), 'kit-real-runners-v1');
const ident = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const PY = process.platform === 'win32' ? 'python' : 'python3';

/** node_modules with `pkgs` installed, cached across runs of this file. */
function modules(name, pkgs) {
  const dir = path.join(CACHE, name);
  const done = path.join(dir, '.installed');
  if (!fs.existsSync(done)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}\n');
    const install = (extra) => spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', ...extra, ...pkgs], { cwd: dir, encoding: 'utf8', timeout: 600000 });
    // npm 10's peer resolution can crash on vitest 4's optional peers ("reading 'edgesOut'"); vitest 4 lists vite as
    // a dependency, so skipping peers is safe there, while vitest 5 needs its vite peer installed
    let r = install([]);
    if (r.status !== 0) r = install(['--legacy-peer-deps']);
    if (r.status !== 0) throw new Error(`npm install ${pkgs.join(' ')} failed: ${r.stderr}`);
    fs.writeFileSync(done, pkgs.join(' '));
  }
  return path.join(dir, 'node_modules');
}
const VITEST5 = () => modules('vitest-5.1.2', ['vitest@5.1.2']);
const VITEST4 = () => modules('vitest-4.1.12', ['vitest@4.1.12', 'expect-type@1']);
const JEST = () => modules('jest-30.5.2', ['jest@30.5.2']);

function pytestReady() {
  if (spawnSync(PY, ['-m', 'pytest', '--version'], { encoding: 'utf8' }).status === 0) return;
  const r = spawnSync(PY, ['-m', 'pip', 'install', '-q', '--break-system-packages', 'pytest'], { encoding: 'utf8', timeout: 600000 });
  if (r.status !== 0) throw new Error(`pip install pytest failed: ${r.stderr}`);
}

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
  const r = runScript('ci_new_tests_red.js', ['--repo', root, '--base', 'main'], env ? { env: { ...process.env, ...env } } : {});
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
  test(`#155 case 1: ${c.runner} (\`${c.cmd}\`), default CI output: a real fix with a real new test passes, a test that proves nothing is flagged`, (t) => {
    if (c.py) pytestReady();
    const nm = c.nm ? c.nm() : null;
    const good = project(t, { files: c.base, cmd: c.cmd, nm });
    lane(good, { ...c.fix, ...c.good }, 'fix sum, with its test');
    passes(check(t, good));
    const bad = project(t, { files: c.base, cmd: c.cmd, nm });
    lane(bad, c.bad, 'a test that proves nothing');
    flagged(check(t, bad), /one.is.one: already passes on the base's code/i);
  });
}

test('#155 case 1: the runners\' AI-agent reporters (jest and vitest print only failures when AI_AGENT or CLAUDECODE is set) do not change the result', (t) => {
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
  if (!fs.existsSync(path.join(src, '.git'))) {
    fs.rmSync(src, { recursive: true, force: true });
    const r = spawnSync('git', ['clone', '-q', 'https://github.com/unjs/defu', src], { encoding: 'utf8', timeout: 300000 });
    if (r.status !== 0) throw new Error(`git clone unjs/defu failed: ${r.stderr}`);
  }
  const root = path.join(tmpPath(t), 'defu');
  git(['clone', '-q', src, root], os.tmpdir());
  git(['checkout', '-q', '-B', 'main', '11ba022^'], root);
  // the base's kit.json, as bootstrap writes it for a vitest project
  write(root, '.claude/kit.json', JSON.stringify({ commands: { test: 'npx vitest run' } }));
  commit(root, 'kit.json');
  fs.symlinkSync(VITEST4(), path.join(root, 'node_modules'), 'dir');
  return root;
}

test('#155 case 2: unjs/defu at 11ba022^ with `npx vitest run`: the real fix 11ba022 and its new test pass', (t) => {
  const root = defu(t);
  git(['checkout', '-q', '-b', 'wt/inherited-props'], root);
  git([...ident, 'cherry-pick', '11ba022'], root);
  const r = check(t, root);
  passes(r);
  assert.match(r.stdout, /should ignore inherited enumerable properties/, out(r));
});

test('#155 case 2: unjs/defu at 11ba022^ with `npx vitest run`: a new `expect(1).toBe(1)` test is flagged, and the stray TAP line node:test prints is not taken for a test', (t) => {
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

test('#155 case 3: jest --verbose: a test added to an existing file is the only new test; the file\'s old tests are not counted as new', (t) => {
  const root = project(t, { files: CJS, cmd: 'npx jest --ci --verbose', nm: JEST() });
  fs.appendFileSync(path.join(root, 'tests', 'twice.test.js'), "const { sum } = require('../src/sum.js');\ntest('sum adds two numbers', () => expect(sum(2, 3)).toBe(5));\n");
  lane(root, CJS_FIX);
  const r = check(t, root);
  passes(r, 1);
  assert.doesNotMatch(r.stdout + r.stderr, /twice doubles/, out(r));
});

// --- #155 case 4: a file the branch deletes is left staged ------------------------------------------------------------

test('#155 case 4: vitest: a branch that deletes a file leaves the checkout exactly as the branch has it', (t) => {
  const root = project(t, { files: { ...ESM, 'src/old.js': 'export const old = 1;\n' }, cmd: 'npx vitest run', nm: VITEST5() });
  git(['rm', '-q', 'src/old.js'], root);
  lane(root, { ...ESM_FIX, ...ESM_SUM_TEST });
  passes(check(t, root)); // check() asserts the checkout is as before
  assert.ok(!fs.existsSync(path.join(root, 'src', 'old.js')));
});

// --- #155 case 5: renamed source files ---------------------------------------------------------------------------------

test('#155 case 5: vitest: a branch that renames a source file (and fixes it) is judged on the base\'s code under the new name; old tests stay old', (t) => {
  const files = { ...ESM, 'tests/twice.test.js': ESM['tests/twice.test.js'] };
  const root = project(t, { files, cmd: 'npx vitest run', nm: VITEST5() });
  git(['mv', 'src/sum.js', 'src/math.js'], root);
  lane(root, {
    'src/math.js': ESM_FIX['src/sum.js'],
    'tests/twice.test.js': ESM['tests/twice.test.js'].replace('../src/sum.js', '../src/math.js'),
    'tests/sum.test.js': ESM_SUM_TEST['tests/sum.test.js'].replace('../src/sum.js', '../src/math.js'),
  }, 'rename sum.js to math.js, fix sum');
  const r = check(t, root);
  passes(r, 1);
  assert.doesNotMatch(r.stdout + r.stderr, /twice doubles/, out(r));
});

// --- #155 case 6: pytest's stale bytecode ------------------------------------------------------------------------------

test('#155 case 6: pytest: a red test whose fix keeps the file\'s size and second is still red on the base (no stale bytecode), and no __pycache__ is left', (t) => {
  pytestReady();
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

test('#155 case 7: vitest: a new export of an existing module and a brand-new module, each with its new test, are judged alike (both pass)', (t) => {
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
  assert.match(r.stdout, /mul multiplies: tests src\/mul\.js, which the branch creates/, out(r));
});

// --- #155 case 8: renaming an existing test (decision: flagged, with the test it replaces named) ------------------------

test('#155 case 8: vitest: renaming an existing test is flagged as passing on the base, naming the test it replaces and how to declare it', (t) => {
  const root = project(t, { files: ESM, cmd: 'npx vitest run', nm: VITEST5() });
  lane(root, { 'tests/twice.test.js': ESM['tests/twice.test.js'].replace("'twice doubles'", "'twice doubles a number'") }, 'rename a test');
  const r = check(t, root);
  flagged(r, /twice doubles a number: already passes on the base's code/);
  assert.match(r.stderr, /replaces 'twice doubles'/, out(r));
  assert.match(r.stderr, /New tests may pass on the base:/, out(r));
});

// --- #155 case 9: timeouts --------------------------------------------------------------------------------------------

test('#155 case 9: pytest: a run that times out fails the check, and the output says which run timed out', (t) => {
  pytestReady();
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
  test(`#155 case 10: ${c.runner}: a lane that creates a module and its test passes; a load error the new file does not explain is still flagged`, (t) => {
    if (c.py) pytestReady();
    const nm = c.nm ? c.nm() : null;
    const root = project(t, { files: c.base, cmd: c.cmd, nm });
    lane(root, c.files, 'a new module with its test');
    const r = check(t, root);
    passes(r);
    assert.match(r.stdout, new RegExp(`tests ${c.mod.replace('.', '\\.')}, which the branch creates`), out(r));
  });
}

test('#155 case 10: vitest: a new test that cannot load on the base for a reason no new file explains (a config change only) is flagged as a load error', (t) => {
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
test('#155 case 11: vitest: a refactor lane whose approved spec (on the base) declares it passes with tests that pass on the base', (t) => {
  const root = project(t, { files: { ...ESM, 'docs/specs/tidy.md': DECLARED }, cmd: 'npx vitest run', nm: VITEST5(), slug: 'tidy' });
  lane(root, {
    'src/sum.js': 'const add = (a, b) => a + b;\nexport const sum = (a, b) => add(a, b) + 1;\nexport const twice = (a) => add(a, a);\n',
    'tests/pin.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '../src/sum.js';\ntest('twice of zero', () => expect(twice(0)).toBe(0));\n",
  }, 'refactor');
  const r = check(t, root);
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, /twice of zero: passes on the base too, as the approved spec declares/, out(r));
});

test('#155 case 11: vitest: the same refactor lane is flagged when the declaration is missing, or is added by the branch itself', (t) => {
  const pin = { 'tests/pin.test.js': "import { test, expect } from 'vitest';\nimport { twice } from '../src/sum.js';\ntest('twice of zero', () => expect(twice(0)).toBe(0));\n" };
  const none = project(t, { files: { ...ESM, 'docs/specs/tidy.md': '# Spec: tidy\n' }, cmd: 'npx vitest run', nm: VITEST5(), slug: 'tidy' });
  lane(none, pin);
  flagged(check(t, none), /twice of zero: already passes on the base's code/);
  const self = project(t, { files: { ...ESM, 'docs/specs/tidy.md': '# Spec: tidy\n' }, cmd: 'npx vitest run', nm: VITEST5(), slug: 'tidy' });
  lane(self, { ...pin, 'docs/specs/tidy.md': DECLARED });
  flagged(check(t, self), /twice of zero: already passes on the base's code/);
});

test('#155 case 11: pytest: a test-only lane declared in its approved spec passes', (t) => {
  pytestReady();
  const spec = '# Spec: cover\n\nNew tests may pass on the base: test-only lane, covering existing behaviour\n';
  const root = project(t, { files: { ...PYP, 'docs/specs/cover.md': spec }, cmd: `${PY} -m pytest -q`, slug: 'cover' });
  lane(root, { 'tests/test_more.py': 'from calc import twice\n\n\ndef test_twice_of_zero():\n    assert twice(0) == 0\n' });
  const r = check(t, root);
  assert.equal(r.returncode, 0, out(r));
  assert.match(r.stdout, /test_twice_of_zero: passes on the base too, as the approved spec declares/, out(r));
});

// --- #155 case 12: known limits, pinned (deliberate tricks; listed, not blocked) -----------------------------------------

test('#155 case 12 (known limits, pinned): a test that imports its module inside the test body fails on the base as a reported failure; a test file outside the test-path pattern is not judged', (t) => {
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

test('#155 case 13: vitest: the extra runs run only the changed test files (an unrelated test file is not run), and the output states the runs', (t) => {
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
