#!/usr/bin/env node
// CI (hardening plan Step 5, #56 (d)): every new test on a lane branch fails on the base's code with a reported
// failure (an assertion, not a load error), and passes on the branch's code.
//
// Why: a test that already passes on the old code proves nothing about the change, and one that "fails" only because
// its module does not exist yet (the field run: 33 of 36 red runs crashed on a missing module) is not a red run. The
// lane's own red/green evidence is checked by kitlib.runRefProblem on the lane's log; this re-checks it in CI, from
// the code alone, where the lane cannot write the log.
//
// How: the project's test command, from the base's committed .claude/kit.json (the gate's source), runs
//   1. on the branch as it is;
//   2. on the base's code with the branch's test files (every other file the branch changed put back as on the base,
//      a file the branch created removed);
//   3. when the branch changed test files that already existed: on the base as it was, to tell new tests from old.
// Results are read with kitlib.testResults, as the lane's red/green rows are. The checkout is put back as it was.
//
// Reads no agent or skill file: only the code, the tests and kit.json. Steps 5 and 6 run
// alongside Step 4b (agents and skills) for that reason; see the hardening plan.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { isMain } from './kitlib.js';

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb|rs)$/;
const TIMEOUT_MIN = 20;

/** The base's committed kit.json, or null. */
function baseKit(root, base) {
  const lines = C.fileLinesAt(root, '.claude/kit.json', base);
  if (!lines) return null;
  try {
    return JSON.parse(lines.join('\n'));
  } catch {
    return null;
  }
}

/** Run the test command; its output as lines. */
function runTests(root, cmd, minutes) {
  // the project's command runs as it would on its own: NODE_TEST_CONTEXT, set when this script itself runs under
  // `node --test`, would make a `node --test` child report to its parent instead of printing its results
  const env = { ...process.env, CI: '1', FORCE_COLOR: '0' };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync('bash', ['-c', cmd], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28,
    timeout: minutes * 60000, killSignal: 'SIGKILL', env,
  });
  return { lines: K.splitlines(`${r.stdout ?? ''}\n${r.stderr ?? ''}`), status: r.status, timedOut: r.error?.code === 'ETIMEDOUT' };
}

/** Put `files` as they are at `ref`; a file absent there is removed. */
function putAt(root, ref, files) {
  for (const f of files) {
    if (C.fileLinesAt(root, f, ref) === null) fs.rmSync(path.join(root, f), { force: true });
    else K.git(['checkout', '-q', ref, '--', f], root);
  }
}

// the same rule as bootstrap.isConfigured: a command, not empty and not "none…"
const configured = (v) => typeof v === 'string' && v.trim() !== '' && !/^none\b/i.test(v.trim()) && v.trim() !== 'TODO';
const key = (r) => K.splitTestName(r.name);
const named = (results) => results.filter((r) => !r.fileLevel);
const find = (results, r) => named(results).find((x) => K.sameTest(key(r), x));

export function main(argv) {
  const ap = C.makeParser('ci_new_tests_red.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const slug = C.laneSlug(root);
  if (!slug) return C.ok('new-tests-red: not a lane branch (wt/<slug>); skipped');
  const why = C.ensureBase(root, a.base);
  if (why) return C.fail(`new-tests-red: ${why}`);
  const changed = C.changedFiles(root, a.base);
  const tests = changed.filter((f) => TEST_PATH.test(f) && K.isFile(path.join(root, f)));
  if (!tests.length) return C.ok('new-tests-red: the branch changes no test file');
  const kit = baseKit(root, a.base);
  const cmd = kit?.commands?.test;
  if (!configured(cmd)) return C.fail(`new-tests-red: the base's .claude/kit.json has no test command (commands.test), so new tests cannot be run`);
  const minutes = Number(kit.gate_timeout_min ?? TIMEOUT_MIN);
  const dirty = K.git(['status', '--porcelain', '--untracked-files=no'], root).trim();
  if (dirty) return C.fail(`new-tests-red: the checkout has uncommitted changes; run it on a clean checkout:\n${dirty}`);
  const patterns = K.resultPatterns(root);
  const code = changed.filter((f) => !tests.includes(f));
  let head;
  let onBase;
  let before = [];
  try {
    head = runTests(root, cmd, minutes);
    putAt(root, a.base, code);
    onBase = runTests(root, cmd, minutes);
    // which tests are new: a run of the base as it was, when a changed test file already existed there or the runner
    // names a result without its file (then the file cannot say whether the test is new)
    const existed = tests.filter((f) => C.fileLinesAt(root, f, a.base) !== null);
    const nameless = named(K.testResults(head.lines, patterns)).some((r) => !key(r).file);
    if (existed.length || nameless) {
      putAt(root, a.base, tests);
      before = named(K.testResults(runTests(root, cmd, minutes).lines, patterns));
    }
  } finally {
    // back to the branch's commit exactly, index included: a file the branch deleted, put back from the base for a run,
    // is removed again (an independent tester's finding: it was left staged). The checkout was clean when this began,
    // and untracked files (node_modules, build output) are not touched by a reset.
    K.git(['reset', '-q', '--hard', 'HEAD'], root);
  }
  const headResults = named(K.testResults(head.lines, patterns));
  if (!headResults.length) {
    return C.fail(`new-tests-red: the test command reported no test result on the branch (exit ${head.status}${head.timedOut ? ', timed out' : ''}); if the runner reports results in a form the kit does not know, add a {"fail": "...", "pass": "..."} pair to "results" in .claude/kit.json`);
  }
  const fresh = headResults.filter((r) => (!key(r).file || tests.some((f) => K.samePath(f, key(r).file))) && !find(before, r));
  if (!fresh.length) return C.ok(`new-tests-red: the branch adds no new test (${tests.length} test file(s) changed)`);
  const baseResults = named(K.testResults(onBase.lines, patterns));
  const problems = [];
  for (const r of fresh) {
    const b = find(baseResults, r);
    if (!r.ok) problems.push(`${r.name}: fails on the branch; a new test must pass on the branch's code`);
    else if (!baseResults.length) problems.push(`${r.name}: on the base's code the run reported no test result at all (exit ${onBase.status}), a load error, not a failing assertion`);
    else if (!b) problems.push(`${r.name}: no result on the base's code (it did not run there: a load error, or it is skipped), so it is not shown to fail on an assertion`);
    else if (b.ok) problems.push(`${r.name}: already passes on the base's code, so it does not test this change`);
  }
  if (problems.length) {
    return C.fail(`new-tests-red: ${problems.length} of ${fresh.length} new test(s) are not shown to fail on the base and pass on the branch:\n  ${problems.join('\n  ')}`);
  }
  return C.ok(`new-tests-red: ${fresh.length} new test(s) fail on the base's code and pass on the branch`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
