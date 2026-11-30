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
//   2. on the base's code with the branch's test files: every other file the branch changed is put back as on the
//      base, a file the branch created is removed, and a file the branch renamed holds the base's content under both
//      its old and its new name (so the branch's tests, which import the new name, reach the base's code; #155 case 5);
//   2b. only when a new test has no result in 2 and the branch creates source files: 2 with those files added;
//   3. only when a changed test file already existed on the base (or the runner's results do not name their file):
//      on the base as it was, to tell the new tests from the old.
// Results are read with kitlib.testResults, as the lane's red/green rows are, with the result patterns of the kit's
// stacks and of the base's kit.json (not the branch's, which could teach the check to read anything as a pass).
//
// Per-test results (#155 case 1). Under CI the runners' default output names only the files that pass (vitest
// `✓ tests/x.test.js (3 tests)`, jest `PASS tests/x.test.js`) and pytest prints no passing test, so the runs ask the
// runners the kit knows for one line per test, the narrowest change that gives it:
//   - vitest: `--reporter=tap-flat` (`ok 3 - tests/x.test.js > describe > name`), added to the command;
//   - jest: `--verbose` (each test under its `PASS|FAIL file` line; `--reporters=default` too when the command
//     names other reporters);
//   - pytest: `-rfEp` in PYTEST_ADDOPTS (a `PASSED|FAILED file::name` summary line per test), which reaches pytest
//     through any wrapper; with `--continue-on-collection-errors`, so one test file that cannot load on the base does
//     not stop the others from running, and `-p no:cacheprovider`;
//   - `node --test`: `--test-reporter=tap` when the command names no reporter.
// A flag is added only where the command is one simple command that runs the runner, directly (`npx vitest run`) or
// through `npm test` / `npm run <script>` whose script in the base's package.json is one. Text reporters rather than
// JSON files, so that CI reads results with the same reader (kitlib.testResults) the lane gate uses on the lane's log.
// A command the kit cannot extend runs as it is; when its output names a changed test file only as a whole, the check
// fails and says what to set, rather than passing a test it could not see (#155 case 2).
// The runs also unset the variables by which jest and vitest detect an AI agent (AI_AGENT, CLAUDECODE, ...): with
// them set, both print only failures, so a check run by an agent would see no passing test.
//
// Cost (#155 case 13): where the command could be extended, each run runs only the changed test files (vitest and
// jest take them as filters, pytest as paths): 2 runs, 3 when a changed test file already existed on the base, 1 more
// (2b) when a new test cannot load on the base and the branch creates source files. Otherwise the same runs are of the
// whole suite. The output states which.
//
// Decisions on #155's debatable cases:
//   - #7 / #10: a new test whose file cannot load on the base is accepted when a file the branch creates explains it:
//     run 2b, the base with the branch's new files added, reports the test. That is a lane that creates a module
//     (the spec's Files to create); its test cannot fail on an assertion on code that does not exist. A new test that
//     still cannot load is a load error and is flagged: what it lacks on the base is not new code but a change to
//     configuration or to a file that existed. A new name added to an existing module is a reported failure where the
//     runner reports it in the test (vitest, jest: a TypeError), and a load error where the import fails before any
//     test (a Python `from m import name`, a native ES module's named import); importing the module (`import m`,
//     `import * as m`) lets the base run reach the assertion.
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
// another test's output can be mistaken for it.
//
// The checkout is put back exactly: the branch's commit and index, and every untracked file the runs created removed
// (the contents of untracked files that were already there, such as a runner's cache under node_modules, are not
// compared). Reads no agent or skill file: only the code, the tests, the base's kit.json and package.json, and the
// lane's spec as approved. Steps 5 and 6 run alongside Step 4b (agents and skills) for that reason; see the plan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { CASE } from './ci_test_count.js';
import { isMain } from './kitlib.js';

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb|rs)$/;
const TIMEOUT_MIN = 20;
const DECLARED = new RegExp(String.raw`New tests may pass on the base:${C.WS}*${C.NWS}`);
// jest's AGENT_ENV_VARS and std-env's agent list: with any of them set, jest and vitest print only failing tests
const AGENT_ENV = ['AI_AGENT', 'AUGMENT_AGENT', 'CLAUDE_CODE', 'CLAUDECODE', 'CODEX_SANDBOX', 'CODEX_THREAD_ID', 'CURSOR_AGENT', 'GEMINI_CLI', 'GOOSE_PROVIDER', 'OPENCODE', 'REPL_ID', 'JUNIE_DATA', 'JUNIE_SHIM_PATH', 'COPILOT_AGENT', 'COPILOT_CLI'];
const TIMED_OUT = '__kit_new_tests_red_timed_out__';

/** The base's committed JSON file, or null. */
function baseJson(root, base, rel) {
  const lines = C.fileLinesAt(root, rel, base);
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

const FLAGS = {
  vitest: () => ' --reporter=tap-flat',
  jest: (cmd) => ` --verbose${/--reporters\b/.test(cmd) ? ' --reporters=default' : ''}`,
  pytest: () => '',
};

/**
 * How to get one result line per test from `cmd` (see the header): { runner, narrows, run(files) -> command }.
 * `files`, when given, are the test files to run; `narrows` says whether the command takes them.
 */
export function testCommand(cmd, pkg) {
  const as = (runner, wrapped) => ({
    runner,
    narrows: runner in FLAGS,
    run: (files) => {
      if (runner === 'node') return /--test-reporter\b/.test(cmd) ? cmd : cmd.replace(/(^|\s)--test(\s|$)/, '$1--test --test-reporter=tap$2');
      const extra = `${FLAGS[runner](cmd)}${files ? files.map((f) => ` ${quote(f)}`).join('') : ''}`;
      return extra ? `${cmd}${wrapped && !/\s--(\s|$)/.test(cmd) ? ' --' : ''}${extra}` : cmd;
    },
  });
  const direct = directRunner(cmd);
  if (direct) return as(direct, false);
  // npm test / npm run <script>, whose script (in the base's package.json) is one command that runs the runner
  const w = simple(cmd) ? words(cmd) : [];
  const script = w[0] === 'npm' ? (['test', 't', 'tst'].includes(w[1]) ? 'test' : ['run', 'run-script'].includes(w[1]) ? w[2] : null) : null;
  const body = script ? pkg?.scripts?.[script] : null;
  const inner = typeof body === 'string' ? directRunner(body) : null;
  if (inner && inner !== 'node') return as(inner, true);
  return { runner: null, narrows: false, run: () => cmd };
}

// A child node process runs the command in its own process group and kills the whole group when it times out (and
// when it ends): a timed-out `pytest && sleep` must not keep the run's output pipes open (#155 case 9).
const GROUP_RUNNER = `
const { spawn } = require('node:child_process');
const [cmd, ms, mark] = process.argv.slice(1);
const c = spawn('bash', ['-c', cmd], { stdio: 'inherit', detached: true });
let timedOut = false;
const kill = () => { try { process.kill(-c.pid, 'SIGKILL'); } catch {} };
const t = setTimeout(() => { timedOut = true; kill(); }, Number(ms));
c.on('exit', (code) => {
  clearTimeout(t);
  kill();
  if (timedOut) process.stderr.write('\\n' + mark + '\\n');
  process.exit(timedOut ? 124 : code ?? 128);
});
`;

/** Run the test command; its output as lines. */
function runTests(root, cmd, ms) {
  // the project's command runs as it would on its own on a CI runner (see the header). NODE_TEST_CONTEXT, set when
  // this script itself runs under `node --test`, would make a `node --test` child report to its parent instead
  const env = { ...process.env, CI: '1', FORCE_COLOR: '0' };
  delete env.NODE_TEST_CONTEXT;
  for (const k of AGENT_ENV) delete env[k];
  // fresh caches per run. Python checks a .pyc against its source's size and mtime second, which a checkout of the
  // base's file can keep (#155 case 6); and none is written into the checkout
  const pyc = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-new-tests-pyc-'));
  env.PYTHONPYCACHEPREFIX = pyc;
  // the same for vitest 5's module cache (fsModuleCache, on by default, in node_modules/.vitest-cache): it keeps a
  // test file's transform, imports resolved, across runs, so the base run reused how the branch's package.json
  // resolved them. A project config that sets fsModuleCache itself takes priority over these
  env.VITEST_FS_MODULE_CACHE = 'false';
  env.VITEST_FS_MODULE_CACHE_PATH = path.join(pyc, 'vitest');
  env.PYTEST_ADDOPTS = `${env.PYTEST_ADDOPTS ?? ''} -rfEp --continue-on-collection-errors -p no:cacheprovider`.trim();
  try {
    const r = spawnSync(process.execPath, ['-e', GROUP_RUNNER, cmd, String(ms), TIMED_OUT], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28,
      timeout: ms + 60000, killSignal: 'SIGKILL', env,
    });
    const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
    return { lines: K.splitlines(text).filter((l) => l !== TIMED_OUT), status: r.status, timedOut: text.includes(TIMED_OUT) || r.error?.code === 'ETIMEDOUT' };
  } finally {
    fs.rmSync(pyc, { recursive: true, force: true });
  }
}

// --- the checkout ----------------------------------------------------------------------------------------------------

/** What the branch changed against the base: [{ status: A|M|D|R, path, old }], a rename with its old name. */
function changes(root, base) {
  const z = execFileSync('git', ['diff', '-z', '--name-status', '-M', base, 'HEAD'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0');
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

/** Put `entries` as the base has them; the paths in `keep` stay as on the branch. */
function putAtBase(root, base, entries, keep = new Set()) {
  K.git(['reset', '-q', '--hard', 'HEAD'], root); // from the branch's files each time
  for (const e of entries) {
    if (keep.has(e.path)) continue;
    if (e.status === 'A') rm(root, e.path);
    else if (e.status === 'R') {
      // the base's content under the old name and, for code, under the new one too
      const buf = blobAt(root, base, e.old);
      putBlob(root, e.old, buf);
      if (e.test) rm(root, e.path);
      else putBlob(root, e.path, buf);
    } else putBlob(root, e.path, blobAt(root, base, e.path));
  }
}

const untracked = (root) => new Set(execFileSync('git', ['ls-files', '-z', '-o'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 }).split('\0').filter(Boolean));

/** Back to the branch's commit exactly, index included, and no untracked file the runs created (#155 cases 4, 6). */
function restore(root, before) {
  K.git(['reset', '-q', '--hard', 'HEAD'], root);
  for (const f of untracked(root)) {
    if (before.has(f)) continue;
    fs.rmSync(path.join(root, f), { force: true, recursive: true });
    // the directories the runs created for it (__pycache__, .pytest_cache), up to the first one that holds anything
    for (let d = path.dirname(f); d !== '.' && d !== ''; d = path.dirname(d)) {
      try {
        fs.rmdirSync(path.join(root, d));
      } catch {
        break;
      }
    }
  }
}

// --- results ---------------------------------------------------------------------------------------------------------

// the same rule as bootstrap.isConfigured: a command, not empty and not "none…"
const configured = (v) => typeof v === 'string' && v.trim() !== '' && !/^none\b/i.test(v.trim()) && v.trim() !== 'TODO';
// a result for one test: not a file-level line, and naming a test (a file that failed to load is reported by its path).
// A result is matched by the file and describe path testResults worked out, not by its printed name (#155 case 3)
const named = (results) => results.filter((r) => !r.fileLevel && r.segs.length);
const find = (results, r) => results.find((x) => K.sameTest(r, x));
const label = (r) => (r.file ? `${r.file} > ${r.segs.join(' > ')}` : r.segs.join(' > '));
const hasCases = (root, rel) => {
  const p = path.join(root, rel);
  return K.isFile(p) && [...fs.readFileSync(p, 'utf8').matchAll(CASE)].length > 0;
};

export function main(argv) {
  const ap = C.makeParser('ci_new_tests_red.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const slug = C.laneSlug(root);
  if (!slug) return C.ok('new-tests-red: not a lane branch (wt/<slug>); skipped');
  const why = C.ensureBase(root, a.base);
  if (why) return C.fail(`new-tests-red: ${why}`);
  const entries = changes(root, a.base);
  for (const e of entries) e.test = TEST_PATH.test(e.path);
  // the test files to judge: on the branch, in a test path, holding a test case (not a helper or a fixture)
  const judged = entries.filter((e) => e.test && e.status !== 'D' && hasCases(root, e.path)).map((e) => e.path);
  if (!judged.length) return C.ok('new-tests-red: the branch changes no test file');
  const kit = baseJson(root, a.base, '.claude/kit.json');
  const cmd = kit?.commands?.test;
  if (!configured(cmd)) return C.fail(`new-tests-red: the base's .claude/kit.json has no test command (commands.test), so new tests cannot be run`);
  const minutes = Number(kit.gate_timeout_min ?? TIMEOUT_MIN);
  const ms = Math.round((Number.isFinite(minutes) && minutes > 0 ? minutes : TIMEOUT_MIN) * 60000);
  const dirty = K.git(['status', '--porcelain', '--untracked-files=no'], root).trim();
  if (dirty) return C.fail(`new-tests-red: the checkout has uncommitted changes; run it on a clean checkout:\n${dirty}`);
  const patterns = [...K.resultPatterns(null), ...(Array.isArray(kit.results) ? kit.results : []).filter((p) => typeof p?.fail === 'string' && typeof p?.pass === 'string')];
  const tc = testCommand(cmd, baseJson(root, a.base, 'package.json'));
  const code = entries.filter((e) => !e.test);
  const created = code.filter((e) => e.status === 'A').map((e) => e.path);
  const existed = entries.filter((e) => (e.status === 'M' || e.status === 'R') && judged.includes(e.path));
  const renamedTo = entries.filter((e) => e.status === 'R').map((e) => [e.old, e.path]);
  const before = untracked(root);
  let narrow = tc.narrows;
  let runs = 0;
  const timeouts = [];
  const run = (what, files) => {
    runs += 1;
    const r = runTests(root, tc.run(narrow ? files : null), ms);
    if (r.timedOut) timeouts.push(what);
    return { ...r, results: K.testResults(r.lines, patterns) };
  };
  const ofFile = (results, f) => named(results).filter((r) => r.file && K.samePath(f, r.file));
  let head;
  let onBase = [];
  let withNew = null;
  let old = null;
  let nameless = false;
  let fresh = [];
  try {
    head = run('branch', judged);
    // a narrowed run that reports nothing from a changed test file (the runner's root is elsewhere, its config does
    // not take the path) is run again whole, and so are the runs after it
    if (narrow && !timeouts.length && judged.some((f) => !ofFile(head.results, f).length)) {
      narrow = false;
      head = run('branch', null);
    }
    // a runner whose results never name their file (go test, cargo test, node --test's TAP) is judged by name alone;
    // then the base as it was tells new tests from old, as it does for a test file that already existed
    nameless = !named(head.results).some((r) => r.file);
    const headNamed = named(head.results);
    const candidates = nameless ? headNamed : headNamed.filter((r) => judged.some((f) => K.samePath(f, r.file)));
    if (!timeouts.length && candidates.length) {
      putAtBase(root, a.base, code);
      onBase = named(run("base's code", judged).results);
    }
    if (!timeouts.length && candidates.length && (existed.length || nameless)) {
      putAtBase(root, a.base, entries);
      // a renamed test file's old tests count under its new name
      old = named(run('base', existed.map((e) => e.old ?? e.path)).results).map((r) => {
        const to = r.file && renamedTo.find(([o]) => K.samePath(o, r.file));
        return to ? { ...r, file: to[1] } : r;
      });
    }
    fresh = candidates.filter((r) => !(old && find(old, r)));
    // 2b: a new test that did not load on the base, and source files the branch creates that may explain it
    if (!timeouts.length && created.length && fresh.some((r) => r.ok && !find(onBase, r))) {
      putAtBase(root, a.base, code, new Set(created));
      withNew = named(run("base's code with the branch's new files", judged).results);
    }
  } finally {
    restore(root, before);
  }
  if (timeouts.length) {
    return C.fail(`new-tests-red: the run on the ${timeouts.join(', ')} timed out after ${Math.round(ms / 1000)} s (gate_timeout_min in .claude/kit.json) and was stopped; a run that does not finish shows nothing`);
  }
  const cost = `runs: ${runs} ${narrow ? `runs of the ${judged.length} changed test file(s)` : 'runs of the whole suite (the kit cannot narrow this test command to files)'}`;
  if (!named(head.results).length) {
    return C.fail(`new-tests-red: the test command reported no result for any single test on the branch (exit ${head.status}); if the runner reports results in a form the kit does not know, add a {"fail": "...", "pass": "..."} pair to "results" in .claude/kit.json\n${cost}`);
  }
  // a changed test file the run reports only as a whole proves nothing about its tests (#155 cases 1, 2)
  const whole = nameless ? [] : judged.filter((f) => !ofFile(head.results, f).length && head.results.some((r) => r.fileLevel && K.samePath(f, r.file)));
  if (whole.length) {
    return C.fail(`new-tests-red: the test command reported ${whole.join(', ')} only as a whole file, not each test in it, so its new tests cannot be judged; make commands.test print a line per test (vitest --reporter=tap-flat or verbose, jest --verbose, pytest -rA), or add a {"fail": "...", "pass": "..."} pair to "results" in .claude/kit.json\n${cost}`);
  }
  const unseen = nameless ? [] : judged.filter((f) => !ofFile(head.results, f).length);
  const note = unseen.length ? `\nnot judged: the test command reported no result from ${unseen.join(', ')}` : '';
  if (!fresh.length) return C.ok(`new-tests-red: the branch adds no new test (${judged.length} test file(s) changed)${note}\n${cost}`);
  const spec = C.laneSpec(root, a.base, slug);
  const declared = Boolean(spec?.fromBase && DECLARED.test(C.readText(spec.path)));
  const problems = [];
  const good = [];
  let passOnBase = 0;
  for (const r of fresh) {
    const name = label(r);
    const b = find(onBase, r);
    if (!r.ok) problems.push(`${name}: fails on the branch; a new test must pass on the branch's code`);
    else if (b && !b.ok) good.push(`${name}: fails on the base's code, passes on the branch`);
    else if (b && declared) {
      passOnBase += 1;
      good.push(`${name}: passes on the base too, as the approved spec declares (New tests may pass on the base)`);
    } else if (b) {
      const gone = old && r.file ? old.filter((o) => o.file && K.samePath(o.file, r.file) && !find(named(head.results), o)) : [];
      problems.push(`${name}: already passes on the base's code, so it does not test this change${gone.length ? `; it replaces ${gone.map((o) => `'${o.segs.join(' > ')}'`).join(', ')}, which the branch removed (a renamed test passes on the base)` : ''}. A refactor or test-only lane declares it in its spec, approved on the base: 'New tests may pass on the base: <reason>'`);
    } else if (withNew && find(withNew, r)) good.push(`${name}: tests ${created.join(', ')}, which the branch creates; it cannot load on the base, where that code does not exist`);
    else {
      problems.push(`${name}: no result on the base's code (its file did not load there, or the test was skipped), so it is not shown to fail on an assertion: a load error${created.length ? ' that the files the branch creates do not explain' : ''}`);
    }
  }
  if (problems.length) {
    return C.fail(`new-tests-red: ${problems.length} of ${fresh.length} new test(s) are not shown to fail on the base and pass on the branch:\n  ${problems.join('\n  ')}${note}\n${cost}`);
  }
  const summary = passOnBase
    ? `new-tests-red: ${fresh.length} new test(s) pass on the branch; ${passOnBase} pass on the base too, as the approved spec declares`
    : `new-tests-red: ${fresh.length} new test(s) fail on the base's code and pass on the branch`;
  return C.ok(`${summary}\n  ${good.join('\n  ')}${note}\n${cost}`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
