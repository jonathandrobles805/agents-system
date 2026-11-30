#!/usr/bin/env node
// CI (hardening plan Step 5, #56 (d)): every new test on a lane branch fails on the base's code with a reported
// failure (an assertion, not a load error), and passes on the branch's code.
//
// Why: a test that already passes on the old code proves nothing about the change, and one that "fails" only because
// its module does not exist yet (the field run: 33 of 36 red runs crashed on a missing module; #30) is not a red run.
// The lane's own red/green evidence is checked by kitlib.runRefProblem on the lane's log; this re-checks it in CI,
// from the code alone, where the lane cannot write the log.
//
// What the branch changed is diffed from the merge-base of the base and HEAD, so a change the base made since the
// branch point (a test the base renamed) is not taken for the branch's (#155 re-test N4); "the base's code" is the
// merge-base's, the code the branch started from (on a PR's merge commit, the base's tip). The test command, the
// result patterns and the spec come from the base's tip, as approved.
//
// How: the project's test command, from the base's committed .claude/kit.json (the gate's source), runs
//   1. on the branch as it is;
//   2. on the base's code with the branch's test files: every other file the branch changed is put back as on the
//      base, a file the branch created is removed, and a file the branch renamed holds the base's content under both
//      its old and its new name (so the branch's tests, which import the new name, reach the base's code; #155 case 5);
//   3. only when a changed test file already existed on the base (or the runner's results do not name their file):
//      on the base as it was, to tell the new tests from the old;
//   4. only when a new test has no result in 2 and the branch creates source files: 2 with those files added (4a),
//      and, for a test that passes there, 4a with each created file's code removed and its names kept, empty (4b).
// Results are read with kitlib.testResults, as the lane's red/green rows are, with the result patterns of the kit's
// stacks and of the base's kit.json (not the branch's, which could teach the check to read anything as a pass).
//
// Which tests are new (#155 re-test N1, N3): the runner's results, not the source text. Every changed file in a test
// path is run; a test is identified by its file and its whole describe path, and counted: a test file that holds two
// tests of the same path where the base had one has added one. So a one-line or nested test, a `test.concurrent`, an
// `async def test_`, or a new test named like an old one (top level beside `mul > multiplies`, or an exact duplicate)
// is still a new test.
//
// Per-test results (#155 case 1). Under CI the runners' default output names only the files that pass (vitest
// `✓ tests/x.test.js (3 tests)`, jest `PASS tests/x.test.js`) and pytest prints no passing test, so the runs ask the
// runners the kit knows for one line per test, the narrowest change that gives it:
//   - vitest: `--reporter=tap-flat` (`ok 3 - tests/x.test.js > describe > name`); only its TAP lines are read, once
//     each, so a reporter the command or its config already names does not count a test twice (N7);
//   - jest: `--verbose --reporters=default` (each test under its `PASS|FAIL file` line), which also replaces
//     reporters a config names (`reporters: ["summary"]` prints no test, N6);
//   - pytest: `-rfEp` in PYTEST_ADDOPTS (a `PASSED|FAILED file::name` summary line per test), which reaches pytest
//     through any wrapper; with `--continue-on-collection-errors`, so one test file that cannot load on the base does
//     not stop the others from running, and `-p no:cacheprovider`;
//   - `node --test`: `--test-reporter=tap` when the command names no reporter.
// A flag is added only where the command is one simple command that runs the runner, directly (`npx vitest run`) or
// through `npm|pnpm|yarn test` / `npm|pnpm|yarn run <script>` whose script in the base's package.json is one,
// optionally after `cd <dir> &&` (N6). Text reporters rather than JSON files, so that CI reads results with the same
// reader (kitlib.testResults) the lane gate uses on the lane's log. A command the kit cannot extend runs as it is;
// when its output does not name each test of a changed test file, the check fails and says what to change in the
// command, rather than passing a test it could not see (#155 case 2).
// The runs also unset the variables by which jest and vitest detect an AI agent (AI_AGENT, CLAUDECODE, ...): with
// them set, both print only failures, so a check run by an agent would see no passing test.
//
// Cost (#155 case 13): where the command could be extended, each run runs only the changed test files (vitest and
// jest take them as filters, pytest as paths): 2 runs, 3 when a changed test file already existed on the base, 1 or 2
// more (4a, 4b) when a new test cannot load on the base and the branch creates source files. Otherwise the same runs
// are of the whole suite. The output states which.
//
// Decisions on #155's debatable cases, and on its review:
//   - #7 / #10, the #30 class: a test is said to fail on the base only when the runner reported it failing there. A
//     new test whose file cannot load on the base is never a red run. When a file the branch creates explains it (run
//     4a reports the test) it is judged against that file's code removed (4b): a test that still passes there does
//     not test the new code (a test of old code importing a junk new file) and is flagged; a test that fails or
//     cannot load without it is accepted as "not proven by the base", listed apart and counted apart. Accepted, not
//     blocked: a lane that creates a module (the spec's Files to create) has no base code its test could fail an
//     assertion on, and #155 requires such lanes to pass; how well such a test checks the new code (a weak
//     `typeof mul === 'function'`) is what the mutation score on changed files measures, not this check. A test that
//     still cannot load in 4a is a load error and is flagged. A new name added to an existing module is a reported
//     failure where the runner reports it in the test (vitest, jest: a TypeError), and a load error where the import
//     fails before any test (Python `from m import name`, a native ES module's named import); importing the module
//     (`import m`, `import * as m`) lets the base run reach the assertion.
//   - #8: renaming an existing test is flagged as passing on the base, naming the test it seems to replace. From
//     results alone a rename cannot be told from replacing a real test with a weaker one; a lane that means it declares
//     it as #11 says.
//   - #11: a refactor or test-only lane, whose tests pass on the base by design, declares it in its spec as approved on
//     the base: a line `New tests may pass on the base: <reason>` (as test-count reads `Test count may drop:`). Its new
//     tests must still pass on the branch. The branch's own copy of the spec does not count.
//   - #9: any run that times out (gate_timeout_min, default 20) fails the check; the run and everything it started
//     are killed.
// Known limits (#155 case 12; deliberate tricks, listed and not blocked): a test that imports its module inside the
// test body (`await import(...)`) fails on the base as a reported failure, so the load-error rule does not see it; a
// test file outside the test-path pattern below is not judged; a test whose runner prints a passing line from inside
// another test's output can be mistaken for it; 4b empties a created JavaScript or Python file (other files stay), so
// a test of old code that calls into a junk new file fails there and is accepted as not proven.
//
// The checkout is put back exactly: the branch's commit and index, and every untracked file the runs created removed
// (the contents of untracked files that were already there, such as a runner's cache under node_modules, are not
// compared). On SIGTERM, SIGINT or SIGHUP the running test command and everything it started are killed, the checkout
// is put back, and the check fails (N5). SIGKILL cannot be caught: the check writes a journal in the git directory
// before it changes a file, and its next run puts those files back first (or, by hand: `git checkout HEAD -- .` and
// remove the untracked files the run created). Reads no agent or skill file: only the code, the tests, the base's
// kit.json and package.json, and the lane's spec as approved. Steps 5 and 6 run alongside Step 4b (agents and skills)
// for that reason; see the plan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { isMain } from './kitlib.js';

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb|rs)$/;
const TEST_NAME = /\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.[a-z]+$/;
const TIMEOUT_MIN = 20;
const DECLARED = new RegExp(String.raw`New tests may pass on the base:${C.WS}*${C.NWS}`);
// jest's AGENT_ENV_VARS and std-env's agent list: with any of them set, jest and vitest print only failing tests
const AGENT_ENV = ['AI_AGENT', 'AUGMENT_AGENT', 'CLAUDE_CODE', 'CLAUDECODE', 'CODEX_SANDBOX', 'CODEX_THREAD_ID', 'CURSOR_AGENT', 'GEMINI_CLI', 'GOOSE_PROVIDER', 'OPENCODE', 'REPL_ID', 'JUNIE_DATA', 'JUNIE_SHIM_PATH', 'COPILOT_AGENT', 'COPILOT_CLI'];
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

/** The committed JSON file at `ref`, or null. */
function jsonAt(root, ref, rel) {
  const lines = C.fileLinesAt(root, rel, ref);
  if (!lines) return null;
  try {
    return JSON.parse(lines.join('\n'));
  } catch {
    return null;
  }
}

// --- the test command ------------------------------------------------------------------------------------------------

const quote = (s) => (/^[\w./@:=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
// one simple command: no list, pipe, redirection or substitution outside quotes
const simple = (cmd) => !/[;&|<>`\n]|\$\(/.test(cmd.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''"));
const words = (cmd) => cmd.trim().split(/\s+/);

/** Which runner a simple command runs directly: vitest, jest, pytest, node (--test) or null. */
function directRunner(cmd) {
  if (!simple(cmd)) return null;
  const w = words(cmd).filter((x) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x));
  if (w.some((x) => /(^|\/)vitest$/.test(x))) return 'vitest';
  if (w.some((x) => /(^|\/)jest$/.test(x))) return 'jest';
  if (w.some((x) => /(^|\/)pytest$/.test(x)) || /\s-m\s+pytest(\s|$)/.test(` ${cmd} `)) return 'pytest';
  if (/(^|\/)node$/.test(w[0] ?? '') && w.includes('--test')) return 'node';
  return null;
}

const FLAGS = { vitest: ' --reporter=tap-flat', jest: ' --verbose --reporters=default', pytest: '' };

/** The package-manager script a simple command runs: { script, dashes } (npm needs `--` before extra args), or null. */
function wrapperScript(cmd) {
  if (!simple(cmd)) return null;
  const w = words(cmd);
  if (!['npm', 'pnpm', 'yarn'].includes(w[0])) return null;
  const script = ['test', 't', 'tst'].includes(w[1]) ? 'test' : ['run', 'run-script'].includes(w[1]) ? w[2] : null;
  return script ? { script, dashes: w[0] === 'npm' } : null;
}

/**
 * How to get one result line per test from `cmd` (see the header): { runner, narrows, run(files) -> command }.
 * `files`, when given, are the test files to run, relative to the repository; `narrows` says whether the command
 * takes them. `pkgAt(dir)` is the base's package.json in `dir` (for `cd <dir> && npm test`).
 */
export function testCommand(cmd, pkgAt) {
  const none = { runner: null, narrows: false, run: () => cmd };
  // `cd <dir> && <command>`: the command runs in <dir>, and file paths are given relative to it
  const cdm = /^\s*cd\s+([^\s;&|'"`$]+)\s*&&\s*(.+)$/s.exec(cmd);
  const dir = cdm ? path.posix.normalize(cdm[1]) : '.';
  const rest = cdm ? cdm[2] : cmd;
  if (dir.startsWith('..') || path.posix.isAbsolute(dir)) return none;
  const prefix = cdm ? cmd.slice(0, cmd.length - rest.length) : '';
  const as = (runner, base, dashes) => ({
    runner,
    narrows: runner in FLAGS,
    run: (files) => {
      if (runner === 'node') return /--test-reporter\b/.test(cmd) ? cmd : cmd.replace(/(^|\s)--test(\s|$)/, '$1--test --test-reporter=tap$2');
      // a tap-flat the command already names would print every test twice
      const own = runner === 'vitest' ? base.replace(/\s--reporter(?:=|\s+)tap-flat\b/g, '') : base;
      const rel = (files ?? []).map((f) => quote(path.posix.relative(dir, f) || '.'));
      const extra = `${FLAGS[runner]}${rel.map((f) => ` ${f}`).join('')}`;
      return extra ? `${prefix}${own}${dashes && !/\s--(\s|$)/.test(own) ? ' --' : ''}${extra}` : cmd;
    },
  });
  const direct = directRunner(rest);
  if (direct) return as(direct, rest, false);
  const ws = wrapperScript(rest);
  const body = ws ? pkgAt(dir)?.scripts?.[ws.script] : null;
  const inner = typeof body === 'string' ? directRunner(body) : null;
  if (inner && inner !== 'node') return as(inner, rest, ws.dashes);
  return none;
}

/** What the command's output needs, for the message when it does not name each test. */
function advice(tc, cmd, run) {
  if (tc.runner) return 'add a {"fail": "...", "pass": "..."} pair to "results" in .claude/kit.json if the runner prints its results in a form the kit does not know';
  // a runner the kit knows, behind a command it cannot read: its name in the command, or its output in the run
  const known = /\b(vitest|jest|pytest)\b|node\s+--test/.test(cmd) || run.results.some((r) => r.fileLevel) ||
    run.lines.some((l) => /^\s*(Test Files|Tests:|Test Suites:)\s|^=+ .*\b(passed|failed)\b.* in [\d.]+s/.test(l));
  return `the kit adds a per-test reporter only to a command it can read: the runner itself (npx vitest run, npx jest --ci, python -m pytest, node --test), or npm|pnpm|yarn test or run <script> whose package.json script is one, optionally after \`cd <dir> &&\`. So make commands.test run the runner directly, or make it print a line per test (vitest --reporter=tap-flat, jest --verbose, pytest -rA)${known ? '' : '; for a runner the kit does not know, add a {"fail": "...", "pass": "..."} pair to "results" in .claude/kit.json'}`;
}

// --- running it ------------------------------------------------------------------------------------------------------

const state = { child: null, signal: null };
const killGroup = (c) => {
  try {
    process.kill(-c.pid, 'SIGKILL');
  } catch { /* the group is gone */ }
};
function onSignal(sig) {
  if (state.signal) return; // already stopping
  state.signal = sig;
  if (state.child) killGroup(state.child);
}
class Stopped extends Error {}

/** Run the test command in its own process group; its output as lines. */
function runTests(root, cmd, ms, runner) {
  // the project's command runs as it would on its own on a CI runner (see the header). NODE_TEST_CONTEXT, set when
  // this script itself runs under `node --test`, would make a `node --test` child report to its parent instead
  const env = { ...process.env, CI: '1', FORCE_COLOR: '0' };
  delete env.NODE_TEST_CONTEXT;
  for (const k of AGENT_ENV) delete env[k];
  // fresh caches per run. Python checks a .pyc against its source's size and mtime second, which a checkout of the
  // base's file can keep (#155 case 6); and none is written into the checkout
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-new-tests-'));
  env.PYTHONPYCACHEPREFIX = tmp;
  // the same for vitest 5's module cache (fsModuleCache, on by default, in node_modules/.vitest-cache): it keeps a
  // test file's transform, imports resolved, across runs, so the base run reused how the branch's package.json
  // resolved them. A project config that sets fsModuleCache itself takes priority over these
  env.VITEST_FS_MODULE_CACHE = 'false';
  env.VITEST_FS_MODULE_CACHE_PATH = path.join(tmp, 'vitest');
  env.PYTEST_ADDOPTS = `${env.PYTEST_ADDOPTS ?? ''} -rfEp --continue-on-collection-errors -p no:cacheprovider`.trim();
  return new Promise((resolve) => {
    if (state.signal) throw new Stopped();
    // its own process group, so that a timeout or a signal kills what it started too (#155 case 9, N5)
    const c = spawn('bash', ['-c', cmd], { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    state.child = c;
    const chunks = [];
    let size = 0;
    const take = (d) => {
      if (size < 1 << 28) { chunks.push(d); size += d.length; }
    };
    c.stdout.on('data', take);
    c.stderr.on('data', take);
    let timedOut = false;
    let done = false;
    const timer = setTimeout(() => { timedOut = true; killGroup(c); }, ms);
    const finish = (status) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      state.child = null;
      fs.rmSync(tmp, { recursive: true, force: true });
      let lines = K.splitlines(Buffer.concat(chunks).toString('utf8'));
      // vitest: only tap-flat's lines, each test once (another reporter, or a second tap-flat, would repeat it)
      if (runner === 'vitest') {
        const seen = new Set();
        lines = lines.filter((l) => {
          const m = /^(not ok|ok) (\d+) - (.*?)(?: # .*)?$/.exec(l);
          if (!m || seen.has(`${m[1]} ${m[2]} ${m[3]}`)) return false;
          seen.add(`${m[1]} ${m[2]} ${m[3]}`);
          return true;
        });
      }
      resolve({ lines, status, timedOut });
    };
    let exitCode = null;
    c.on('exit', (code, sig) => {
      exitCode = code ?? (sig ? 128 : null);
      // what it left running is killed too; output still held open by something outside the group is given up
      killGroup(c);
      setTimeout(() => { c.stdout.destroy(); c.stderr.destroy(); finish(exitCode); }, 2000).unref();
    });
    c.on('close', () => finish(exitCode));
  });
}

// --- the checkout ----------------------------------------------------------------------------------------------------

/** What the branch changed since `from`: [{ status: A|M|D|R, path, old }], a rename with its old name. */
function changes(root, from) {
  const z = execFileSync('git', ['diff', '-z', '--name-status', '-M', from, 'HEAD'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0');
  const out = [];
  for (let i = 0; i < z.length - 1;) {
    const st = z[i++][0];
    if (st === 'R' || st === 'C') {
      const old = z[i++];
      out.push({ status: st === 'R' ? 'R' : 'A', path: z[i++], old: st === 'R' ? old : null });
    } else out.push({ status: st === 'T' ? 'M' : st, path: z[i++], old: null });
  }
  return out;
}

const blobAt = (root, ref, rel) => execFileSync('git', ['show', `${ref}:${rel}`], { cwd: root, maxBuffer: 1 << 30 });
const rm = (root, rel) => fs.rmSync(path.join(root, rel), { force: true });
function putBlob(root, rel, buf) {
  rm(root, rel);
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), buf);
}

/** Put `entries` as `ref` has them; the paths in `keep` stay as on the branch. */
function putAt(root, ref, entries, keep = new Set()) {
  K.git(['reset', '-q', '--hard', 'HEAD'], root); // from the branch's files each time
  for (const e of entries) {
    if (keep.has(e.path)) continue;
    if (e.status === 'A') rm(root, e.path);
    else if (e.status === 'R') {
      // the base's content under the old name and, for code, under the new one too
      const buf = blobAt(root, ref, e.old);
      putBlob(root, e.old, buf);
      if (e.test) rm(root, e.path);
      else putBlob(root, e.path, buf);
    } else putBlob(root, e.path, blobAt(root, ref, e.path));
  }
}

/**
 * A created file with its code removed and its names kept, empty (run 4b): a JavaScript module exports each name it
 * exported as undefined; a Python module answers every name with None. Other files are kept as they are.
 */
export function emptied(rel, text) {
  if (/\.py$/.test(rel)) return 'def __getattr__(name):\n    return None\n';
  if (!/\.[cm]?[jt]sx?$/.test(rel)) return null;
  if (!/(^|[^\w$.])export\b/.test(text)) return 'module.exports = {};\n';
  const names = new Set();
  for (const m of text.matchAll(/(?:^|[^\w$.])export\s+(?:declare\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of text.matchAll(/(?:^|[^\w$.])export\s*(?:type\s*)?\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (n && /^[A-Za-z_$][\w$]*$/.test(n) && n !== 'default') names.add(n);
    }
  }
  const def = /(?:^|[^\w$.])export\s+default\b|as\s+default\b/.test(text);
  return `${[...names].map((n) => `export const ${n} = undefined;\n`).join('')}${def ? 'export default undefined;\n' : ''}${names.size || def ? '' : 'export {};\n'}`;
}

const untracked = (root) => new Set(execFileSync('git', ['ls-files', '-z', '-o'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 }).split('\0').filter(Boolean));
const gitPath = (root, name) => path.resolve(root, K.git(['rev-parse', '--git-path', name], root).trim());

/** Remove the untracked files not in `before`, and the directories the runs created for them. */
function removeNew(root, before) {
  for (const f of untracked(root)) {
    if (before.has(f)) continue;
    fs.rmSync(path.join(root, f), { force: true, recursive: true });
    for (let d = path.dirname(f); d !== '.' && d !== ''; d = path.dirname(d)) {
      try {
        fs.rmdirSync(path.join(root, d));
      } catch {
        break;
      }
    }
  }
}

/** Back to the branch's commit exactly, index included, and no untracked file the runs created (#155 cases 4, 6). */
function restore(root, before, journal) {
  K.git(['reset', '-q', '--hard', 'HEAD'], root);
  removeNew(root, before);
  fs.rmSync(journal.file, { force: true });
  fs.rmSync(journal.list, { force: true });
}

/**
 * A run killed with SIGKILL left the files it changed as the base has them: put back what its journal names. Only
 * those files (and the untracked files created since), and only on the commit it ran on.
 */
function recover(root) {
  const file = gitPath(root, 'kit-new-tests-red.json');
  if (!K.isFile(file)) return null;
  let j = null;
  try {
    j = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* unreadable: dropped below */ }
  const list = gitPath(root, 'kit-new-tests-red.untracked');
  const head = K.git(['rev-parse', 'HEAD'], root).trim();
  let msg = null;
  if (j && j.head === head && Array.isArray(j.paths)) {
    const inHead = j.paths.filter((p) => C.fileLinesAt(root, p, 'HEAD') !== null);
    for (const p of j.paths) if (!inHead.includes(p)) rm(root, p);
    if (inHead.length) execFileSync('git', ['checkout', '-q', 'HEAD', '--', ...inHead], { cwd: root });
    if (K.isFile(list)) removeNew(root, new Set(fs.readFileSync(list, 'utf8').split('\0').filter(Boolean)));
    msg = `new-tests-red: put back the checkout an interrupted run left (${j.paths.length} file(s) it had changed)`;
  }
  fs.rmSync(file, { force: true });
  fs.rmSync(list, { force: true });
  return msg;
}

// --- results ---------------------------------------------------------------------------------------------------------

// the same rule as bootstrap.isConfigured: a command, not empty and not "none…"
const configured = (v) => typeof v === 'string' && v.trim() !== '' && !/^none\b/i.test(v.trim()) && v.trim() !== 'TODO';
// a result for one test: not a file-level line, and naming a test (a file that failed to load is reported by its path)
const named = (results) => results.filter((r) => !r.fileLevel && r.segs.length);
const label = (r) => (r.file ? `${r.file} > ${r.segs.join(' > ')}` : r.segs.join(' > '));

export async function main(argv) {
  const ap = C.makeParser('ci_new_tests_red.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const slug = C.laneSlug(root);
  if (!slug) return C.ok('new-tests-red: not a lane branch (wt/<slug>); skipped');
  const why = C.ensureBase(root, a.base);
  if (why) return C.fail(`new-tests-red: ${why}`);
  const recovered = recover(root);
  if (recovered) process.stdout.write(`${recovered}\n`);
  let from = a.base;
  try {
    from = K.git(['merge-base', a.base, 'HEAD'], root).trim() || a.base;
  } catch { /* unrelated histories: the base itself */ }
  const entries = changes(root, from);
  for (const e of entries) e.test = TEST_PATH.test(e.path);
  // every changed file in a test path is run; the runner's results say which tests it holds (N1)
  const judged = entries.filter((e) => e.test && e.status !== 'D').map((e) => e.path);
  if (!judged.length) return C.ok('new-tests-red: the branch changes no test file');
  const kit = jsonAt(root, a.base, '.claude/kit.json');
  const cmd = kit?.commands?.test;
  if (!configured(cmd)) return C.fail(`new-tests-red: the base's .claude/kit.json has no test command (commands.test), so new tests cannot be run`);
  const minutes = Number(kit.gate_timeout_min ?? TIMEOUT_MIN);
  const ms = Math.round((Number.isFinite(minutes) && minutes > 0 ? minutes : TIMEOUT_MIN) * 60000);
  const dirty = K.git(['status', '--porcelain', '--untracked-files=no'], root).trim();
  if (dirty) return C.fail(`new-tests-red: the checkout has uncommitted changes; run it on a clean checkout:\n${dirty}`);
  const patterns = [...K.resultPatterns(null), ...(Array.isArray(kit.results) ? kit.results : []).filter((p) => typeof p?.fail === 'string' && typeof p?.pass === 'string')];
  const tc = testCommand(cmd, (dir) => jsonAt(root, a.base, path.posix.join(dir, 'package.json')));
  const code = entries.filter((e) => !e.test);
  const created = code.filter((e) => e.status === 'A').map((e) => e.path);
  const existed = entries.filter((e) => (e.status === 'M' || e.status === 'R') && judged.includes(e.path));
  const renamedTo = entries.filter((e) => e.status === 'R').map((e) => [e.old, e.path]);
  // pytest runs a path it is given even when it holds no test (conftest.py, a helper): give it the test files only
  const narrowTo = (files) => (tc.runner === 'pytest' ? files.filter((f) => TEST_NAME.test(f)) : files);
  const before = untracked(root);
  const journal = { file: gitPath(root, 'kit-new-tests-red.json'), list: gitPath(root, 'kit-new-tests-red.untracked') };
  let narrow = tc.narrows;
  let runs = 0;
  const timeouts = [];
  const run = async (what, files) => {
    runs += 1;
    const r = await runTests(root, tc.run(narrow ? narrowTo(files) : null), ms, tc.runner);
    if (state.signal) throw new Stopped();
    if (r.timedOut) timeouts.push(what);
    return { ...r, results: K.testResults(r.lines, patterns) };
  };
  // a test's identity: the changed test file it is in and its whole describe path (N3)
  const fileOf = (f) => (f ? judged.find((j) => K.samePath(j, f)) ?? null : null);
  const key = (r) => `${fileOf(r.file) ?? ''}\0${r.segs.join('\0')}`;
  const group = (results) => {
    const m = new Map();
    for (const r of results) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
    return m;
  };
  const ofFile = (results, f) => named(results).filter((r) => r.file && K.samePath(f, r.file));
  for (const sig of Object.keys(SIGNALS)) process.on(sig, onSignal);
  let head;
  let onBase = new Map();
  let withNew = null;
  let emptiedRun = null;
  let old = null;
  let nameless = false;
  let fresh = [];
  let candidates = [];
  try {
    fs.writeFileSync(journal.list, [...before].join('\0'));
    fs.writeFileSync(journal.file, JSON.stringify({ head: K.git(['rev-parse', 'HEAD'], root).trim(), paths: [...new Set(entries.flatMap((e) => [e.path, e.old].filter(Boolean)))] }));
    head = await run('branch', judged);
    // a narrowed run that reports nothing from a changed test file (the runner's root is elsewhere, its config does
    // not take the path) is run again whole, and so are the runs after it
    if (narrow && !timeouts.length && judged.some((f) => TEST_NAME.test(f) && !ofFile(head.results, f).length)) {
      narrow = false;
      head = await run('branch', null);
    }
    // a runner whose results never name their file (go test, cargo test, node --test's TAP) is judged by name alone;
    // then the base as it was tells new tests from old, as it does for a test file that already existed
    nameless = !named(head.results).some((r) => r.file);
    candidates = named(head.results).filter((r) => nameless || fileOf(r.file));
    if (!timeouts.length && candidates.length) {
      putAt(root, from, code);
      onBase = group(named((await run("base's code", judged)).results));
    }
    if (!timeouts.length && candidates.length && (existed.length || nameless)) {
      putAt(root, from, entries);
      // a renamed test file's old tests count under its new name
      old = named((await run('base', existed.map((e) => e.old ?? e.path))).results).map((r) => {
        const to = r.file && renamedTo.find(([o]) => K.samePath(o, r.file));
        return to ? { ...r, file: to[1] } : r;
      });
    }
    // new tests: per identity, how many more the branch has than the base had
    const oldCount = group(old ?? []);
    for (const [k, rs] of group(candidates)) {
      const n = rs.length - (oldCount.get(k)?.length ?? 0);
      if (n > 0) fresh.push({ k, rs, n, old: oldCount.get(k)?.length ?? 0 });
    }
    const missing = (g, runMap) => (runMap.get(g.k)?.length ?? 0) - g.old < g.n;
    // 4a / 4b: a new test that did not load on the base, and source files the branch creates that may explain it
    if (!timeouts.length && created.length && fresh.some((g) => g.rs.every((r) => r.ok) && missing(g, onBase))) {
      putAt(root, from, code, new Set(created));
      withNew = group(named((await run("base's code with the branch's new files", judged)).results));
      const passIn = (g, m) => (m.get(g.k) ?? []).filter((r) => r.ok).length - g.old;
      if (!timeouts.length && fresh.some((g) => missing(g, onBase) && !missing(g, withNew) && passIn(g, withNew) > 0)) {
        putAt(root, from, code, new Set(created));
        for (const f of created) {
          const text = fs.readFileSync(path.join(root, f), 'utf8');
          const stub = emptied(f, text);
          if (stub !== null) fs.writeFileSync(path.join(root, f), stub);
        }
        emptiedRun = group(named((await run("base's code with the branch's new files emptied", judged)).results));
      }
    }
  } catch (e) {
    if (!(e instanceof Stopped)) throw e;
  } finally {
    restore(root, before, journal);
    for (const sig of Object.keys(SIGNALS)) process.off(sig, onSignal);
  }
  if (state.signal) {
    process.exitCode = 128 + SIGNALS[state.signal];
    process.stderr.write(`new-tests-red: stopped by ${state.signal}; the test command was killed and the checkout put back as it was\n`);
    return 128 + SIGNALS[state.signal];
  }
  if (timeouts.length) {
    return C.fail(`new-tests-red: the run on the ${timeouts.join(', ')} timed out after ${Math.round(ms / 1000)} s (gate_timeout_min in .claude/kit.json) and was stopped; a run that does not finish shows nothing`);
  }
  const cost = `runs: ${runs} ${narrow ? `runs of the ${judged.length} changed test file(s)` : 'runs of the whole suite (the kit cannot narrow this test command to files)'}`;
  if (!named(head.results).length && head.status === 127) {
    return C.fail(`new-tests-red: the test command could not run on the branch (exit 127: it, or a command it calls, is not installed where the check runs): ${cmd}\n${cost}`);
  }
  if (!named(head.results).length) {
    return C.fail(`new-tests-red: the test command reported no result for any single test on the branch (exit ${head.status}); ${advice(tc, cmd, head)}\n${cost}`);
  }
  // a changed test file the run reports only as a whole proves nothing about its tests (#155 cases 1, 2)
  const whole = nameless ? [] : judged.filter((f) => !ofFile(head.results, f).length && head.results.some((r) => r.fileLevel && K.samePath(f, r.file)));
  if (whole.length) {
    return C.fail(`new-tests-red: the test command reported ${whole.join(', ')} only as a whole file, not each test in it, so its new tests cannot be judged; ${advice(tc, cmd, head)}\n${cost}`);
  }
  const unseen = nameless ? [] : judged.filter((f) => TEST_NAME.test(f) && !ofFile(head.results, f).length);
  const note = unseen.length ? `\nnot judged: the test command reported no result from ${unseen.join(', ')}` : '';
  if (!fresh.length) return C.ok(`new-tests-red: the branch adds no new test (${judged.length} test file(s) changed)${note}\n${cost}`);
  const spec = C.laneSpec(root, a.base, slug);
  const declared = Boolean(spec?.fromBase && DECLARED.test(C.readText(spec.path)));
  const problems = [];
  const good = [];
  const count = { red: 0, unproven: 0, declared: 0 };
  const total = fresh.reduce((s, g) => s + g.n, 0);
  const tally = (m, g) => {
    const rs = m?.get(g.k) ?? [];
    return { fail: rs.filter((r) => !r.ok).length, pass: rs.filter((r) => r.ok).length - g.old, all: rs.length - g.old };
  };
  for (const g of fresh) {
    const name = label(g.rs[g.rs.length - 1]);
    const times = g.n > 1 ? ` (${g.n} new tests of this name)` : '';
    const b = tally(onBase, g);
    if (g.rs.some((r) => !r.ok)) problems.push(`${name}: fails on the branch; a new test must pass on the branch's code`);
    else if (b.pass > 0 && !declared) {
      const gone = old && g.rs[0].file ? [...group(old)].filter(([k, rs]) => fileOf(rs[0].file) === fileOf(g.rs[0].file) && rs.length > (group(candidates).get(k)?.length ?? 0)).map(([, rs]) => rs[0]) : [];
      problems.push(`${name}${times}: already passes on the base's code, so it does not test this change${gone.length ? `; it replaces ${gone.map((o) => `'${o.segs.join(' > ')}'`).join(', ')}, which the branch removed (a renamed test passes on the base)` : ''}. A refactor or test-only lane declares it in its spec, approved on the base: 'New tests may pass on the base: <reason>'`);
    } else if (b.fail >= g.n) {
      count.red += g.n;
      good.push(`${name}: fails on the base's code, passes on the branch`);
    } else if (b.pass > 0) {
      count.declared += g.n;
      good.push(`${name}: passes on the base too, as the approved spec declares (New tests may pass on the base)`);
    } else {
      const w = tally(withNew, g);
      const e = tally(emptiedRun, g);
      if (!withNew || w.all < g.n) {
        problems.push(`${name}: no result on the base's code (its file did not load there, or the test was skipped), so it is not shown to fail on an assertion: a load error${created.length ? ' that the files the branch creates do not explain' : ''}`);
      } else if (w.fail >= g.n) {
        count.red += g.n;
        good.push(`${name}: fails on the base's code with the files the branch creates added (${created.join(', ')}), passes on the branch`);
      } else if (e.pass > 0) {
        problems.push(`${name}: passes with the code of ${created.join(', ')} removed (its names kept, empty), so it does not test that code; on the base it only failed to load, which is not a failing assertion`);
      } else {
        count.unproven += g.n;
        good.push(`${name}: not proven by the base: it tests ${created.join(', ')}, which the branch creates; it fails or cannot load without that code, but the base has no code it could fail an assertion on (how well it tests the new code is the mutation score's to judge)`);
      }
    }
  }
  if (problems.length) {
    return C.fail(`new-tests-red: ${problems.length} of ${fresh.length} new test(s) are not shown to fail on the base and pass on the branch:\n  ${problems.join('\n  ')}${note}\n${cost}`);
  }
  const summary = count.unproven || count.declared
    ? `new-tests-red: ${total} new test(s) pass on the branch: ${count.red} fail on the base's code, ${count.unproven} not proven by the base (they test only code the branch creates)${count.declared ? `, ${count.declared} pass on the base too, as the approved spec declares` : ''}`
    : `new-tests-red: ${total} new test(s) fail on the base's code and pass on the branch`;
  return C.ok(`${summary}\n  ${good.join('\n  ')}${note}\n${cost}`);
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => {
    process.stderr.write(`new-tests-red: ${e?.stack ?? e}\n`);
    process.exitCode = 2;
  });
}
