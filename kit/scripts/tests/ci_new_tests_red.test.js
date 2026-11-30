// Step 5 (#56 (d)): CI checks that every new test fails on the base's code with a reported failure, not a load error,
// and passes on the branch. A real test runner (node --test, TAP) on a small repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './fixtures.js';
import { runScript, tmpPath } from './helpers.js';

const ident = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const commit = (root, msg) => {
  git(['add', '-A'], root);
  git([...ident, 'commit', '-q', '-m', msg], root);
};

/** main: src/sum.js (a bug: adds one too many) and one passing test; the lane branch wt/fix-sum. */
function repo(t) {
  const root = path.join(tmpPath(t), 'proj');
  fs.mkdirSync(root, { recursive: true });
  git(['init', '-q', '-b', 'main'], root);
  write(root, 'package.json', JSON.stringify({ type: 'module' }));
  write(root, '.claude/kit.json', JSON.stringify({ commands: { test: "node --test --test-reporter=tap 'tests/*.test.js'" } }));
  write(root, 'src/sum.js', 'export const sum = (a, b) => a + b + 1;\nexport const twice = (a) => a * 2;\n');
  write(root, 'tests/twice.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { twice } from '../src/sum.js';\ntest('twice doubles', () => assert.equal(twice(2), 4));\n");
  commit(root, 'base');
  git(['checkout', '-q', '-b', 'wt/fix-sum'], root);
  return root;
}
const check = (root) => runScript('ci_new_tests_red.js', ['--repo', root, '--base', 'main']);
const clean = (root) => git(['status', '--porcelain'], root).trim();

test('new-tests-red: a new test that fails on the base with an assertion and passes on the branch passes', (t) => {
  const root = repo(t);
  write(root, 'src/sum.js', 'export const sum = (a, b) => a + b;\nexport const twice = (a) => a * 2;\n');
  write(root, 'tests/sum.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { sum } from '../src/sum.js';\ntest('sum adds two numbers', () => assert.equal(sum(2, 3), 5));\n");
  commit(root, 'fix sum, with its test');
  const r = check(root);
  assert.equal(r.returncode, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /1 new test\(s\) fail on the base's code and pass on the branch/);
  assert.equal(clean(root), '', 'the checkout is put back');
});

test('new-tests-red: a new test that already passes on the base is flagged', (t) => {
  const root = repo(t);
  write(root, 'tests/twice2.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { twice } from '../src/sum.js';\ntest('twice of zero', () => assert.equal(twice(0), 0));\n");
  commit(root, 'a test that proves nothing');
  const r = check(root);
  assert.ok(r.returncode === 1 && /twice of zero: already passes on the base's code/.test(r.stderr), r.stderr + r.stdout);
  assert.equal(clean(root), '');
});

test('new-tests-red: a new test that fails on the base only with a load error (no new code explains it) is flagged', (t) => {
  // #155 case 10 changed what this pins: a lane that creates a module and its test now passes (the next test), so the
  // load error planted here is one no file the branch creates explains: an import map added to package.json, and a
  // test of old code through it
  const root = repo(t);
  write(root, 'package.json', JSON.stringify({ type: 'module', imports: { '#lib': './src/sum.js' } }));
  write(root, 'tests/lib.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { twice } from '#lib';\ntest('twice via lib', () => assert.equal(twice(3), 6));\n");
  commit(root, 'an import map, and a test through it');
  const r = check(root);
  assert.ok(r.returncode === 1 && /twice via lib: (no result on the base's code|on the base's code the run reported no test result)/.test(r.stderr), r.stderr + r.stdout);
  assert.equal(clean(root), '');
});

test('new-tests-red: the #30 class: a new test that "fails" on the base only because its module does not exist is not taken as a red run; a lane that creates the module is not blocked, and is reported as not proven by the base (#155 case 10)', (t) => {
  const root = repo(t);
  write(root, 'src/mul.js', 'export const mul = (a, b) => a * b;\n');
  write(root, 'tests/mul.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { mul } from '../src/mul.js';\ntest('mul multiplies', () => assert.equal(mul(2, 3), 6));\n");
  commit(root, 'new module and its test');
  const r = check(root);
  assert.equal(r.returncode, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /mul multiplies: not proven by the base: it tests src\/mul\.js, which the branch creates/);
  assert.doesNotMatch(r.stdout, /fail on the base's code and pass|mul multiplies: fails/, 'a test that only crashed on the base is never reported as failing there');
  assert.match(r.stdout, /1 new test\(s\) pass on the branch: 0 fail on the base's code, 1 not proven by the base/);
  assert.ok(fs.existsSync(path.join(root, 'src', 'mul.js')), 'the branch\'s new file is put back');
  assert.equal(clean(root), '');
});

test('new-tests-red: a test of EXISTING code that imports a junk file the branch creates is flagged: it passes without that file\'s code (reviewer V1)', (t) => {
  const root = repo(t);
  write(root, 'src/noop.js', 'export const noop = () => {};\n');
  write(root, 'tests/three.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { twice } from '../src/sum.js';\nimport { noop } from '../src/noop.js';\ntest('twice of three', () => assert.equal(twice(3), 6));\n");
  commit(root, 'a junk module, imported by a test of old code');
  const r = check(root);
  assert.ok(r.returncode === 1 && /twice of three: passes with the code of src\/noop\.js removed/.test(r.stderr), r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout + r.stderr, /fail on the base's code and pass/);
  assert.equal(clean(root), '');
});

test('new-tests-red: a weak test of a new module (typeof mul === "function" for a wrong mul) is reported as not proven by the base, never as failing there (reviewer V2)', (t) => {
  const root = repo(t);
  write(root, 'src/mul.js', 'export const mul = (a, b) => a + b;\n');
  write(root, 'tests/mul.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { mul } from '../src/mul.js';\ntest('mul is a function', () => assert.equal(typeof mul, 'function'));\n");
  commit(root, 'a wrong mul and a test that does not check it');
  const r = check(root);
  assert.equal(r.returncode, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /mul is a function: not proven by the base/);
  assert.doesNotMatch(r.stdout, /fail on the base's code and pass/);
});

test('new-tests-red: in a test file that already existed, only the new test is judged', (t) => {
  const root = repo(t);
  write(root, 'src/sum.js', 'export const sum = (a, b) => a + b;\nexport const twice = (a) => a * 2;\n');
  fs.appendFileSync(path.join(root, 'tests', 'twice.test.js'), "import { sum } from '../src/sum.js';\ntest('sum adds two numbers', () => assert.equal(sum(2, 3), 5));\n");
  commit(root, 'fix sum, test added to an existing file');
  const r = check(root);
  assert.equal(r.returncode, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /1 new test\(s\)/, 'twice doubles is old, not new');
});

test('new-tests-red: a branch that is not a lane, or that changes no test, is skipped', (t) => {
  const root = repo(t);
  write(root, 'README.md', 'docs\n');
  commit(root, 'docs only');
  assert.match(check(root).stdout, /changes no test file/);
  git(['checkout', '-q', '-b', 'chore/x'], root);
  assert.match(check(root).stdout, /not a lane branch/);
});

test('new-tests-red: a branch that deletes a file leaves the checkout exactly as the branch has it (an independent tester\'s finding)', (t) => {
  const root = repo(t);
  write(root, 'src/old.js', 'export const old = 1;\n');
  git(['checkout', '-q', 'main'], root);
  write(root, 'src/old.js', 'export const old = 1;\n');
  commit(root, 'a file on main');
  git(['checkout', '-q', 'wt/fix-sum'], root);
  git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-edit', 'main'], root);
  git(['rm', '-q', 'src/old.js'], root);
  write(root, 'src/sum.js', 'export const sum = (a, b) => a + b;\nexport const twice = (a) => a * 2;\n');
  write(root, 'tests/sum.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { sum } from '../src/sum.js';\ntest('sum adds two numbers', () => assert.equal(sum(2, 3), 5));\n");
  commit(root, 'fix sum, delete old.js');
  check(root);
  assert.equal(clean(root), '', 'nothing staged or changed');
  assert.ok(!fs.existsSync(path.join(root, 'src', 'old.js')), 'the deleted file stays deleted');
});
