#!/usr/bin/env node
// Runs the final test's script steps.
//   run.mjs freeze --seed <n> | setup | finalize-setup | worktrees | steps | status   [--final <dir>]
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined);
const F = resolve(opt('--final') ?? '/home/claude/final');
const seed = opt('--seed');
const [command] = args;
const HERE = dirname(fileURLToPath(import.meta.url));
const CHECKOUT = resolve(HERE, '../../..');
const FACTORY = join(CHECKOUT, 'factory-core/bin/factory.js');
const die = (msg) => { console.error(msg); process.exit(1); };
const json = (...p) => JSON.parse(readFileSync(join(F, ...p), 'utf8'));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
const run = (cwd, cmd, a) => spawnSync(cmd, a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
const factory = (cwd, ...a) => run(cwd, process.execPath, [FACTORY, ...a]);
const code = (r) => r.status ?? -1;
const dirty = () => git(CHECKOUT, 'status', '--porcelain', '--', 'factory-core', 'kit');

function freeze() {
  if (seed === undefined) die('freeze needs --seed <n>');
  if (existsSync(join(F, 'frozen.json'))) die('frozen.json already exists: there is one run per freeze');
  const changes = git(CHECKOUT, 'status', '--porcelain');
  if (changes) die(`the checkout has uncommitted changes:\n${changes}`);
  const testDir = join(HERE, 'test');
  const tests = existsSync(testDir) ? readdirSync(testDir).filter((f) => f.endsWith('.test.mjs')).sort() : [];
  if (!tests.length) die('no scorer tests in eval/final/test/: the scorer is not proven');
  const t = spawnSync(process.execPath, ['--test', ...tests.map((f) => join(testDir, f))], { cwd: CHECKOUT, stdio: 'inherit' });
  if (t.status !== 0) die('scorer tests failed; not frozen');
  // The scorer defines the hashes, so the two scripts cannot drift.
  const h = run(CHECKOUT, process.execPath, [join(HERE, 'score.mjs'), '--hashes']);
  if (h.status !== 0) die(`score.mjs --hashes failed; not frozen\n${h.stderr}`);
  const { gates_sha256, scorer_sha256, prompts_sha256 } = JSON.parse(h.stdout);
  if (![gates_sha256, scorer_sha256, prompts_sha256].every(Boolean)) die('score.mjs --hashes is missing a hash; not frozen');
  mkdirSync(F, { recursive: true });
  writeFileSync(join(F, 'frozen.json'), JSON.stringify({
    code_commit: git(CHECKOUT, 'rev-parse', 'HEAD'),
    gates_sha256,
    scorer_sha256,
    prompts_sha256,
    seed,
    at: new Date().toISOString(),
  }, null, 2) + '\n');
  console.log('frozen');
}

function install(cwd) {
  const { manager, berry } = json('project.json').install;
  // No lifecycle scripts or pnpmfile: the project's code is not trusted.
  const flags = {
    npm: ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
    pnpm: ['install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile'],
    yarn: berry ? ['install', '--immutable', '--mode=skip-build'] : ['install', '--frozen-lockfile', '--ignore-scripts'],
  }[manager];
  const r = run(cwd, manager, flags);
  return code(r) === 0 ? null : `${manager} install failed (${code(r)}): ${`${r.stdout}${r.stderr}${r.error ?? ''}`.slice(-2000)}`;
}

// The exit, log and counts of the last `factory setup` on the project at HEAD.
function factorySetup(repo) {
  const r = factory(repo, 'setup', '--json');
  writeFileSync(join(F, 'setup/setup.log'), `${r.stdout}${r.stderr}`);
  writeFileSync(join(F, 'setup/exit'), `${code(r)}\n`);
  const sections = factory(repo, 'sections');
  const unowned_files = `${sections.stdout}${sections.stderr}`.split('\n').filter((l) => l.includes('belongs to no section')).length;
  let review_items = null; // stays null if setup printed no review list
  try { review_items = JSON.parse(r.stdout).review.length; } catch {}
  writeFileSync(join(F, 'setup/summary.json'), JSON.stringify({ unowned_files, review_items, exit: code(r) }, null, 2) + '\n');
  console.log(`factory setup exit ${code(r)}`);
}

function setup() {
  const repo = join(F, 'setup/repo');
  if (existsSync(repo)) die(`${repo} already exists: setup runs once`);
  mkdirSync(join(F, 'setup'), { recursive: true });
  cpSync(json('project.json').clone, repo, { recursive: true, verbatimSymlinks: true });
  const failed = install(repo);
  if (failed) die(failed);
  factorySetup(repo);
}

const tasks = () => (existsSync(join(F, 'tasks')) ? readdirSync(join(F, 'tasks')) : [])
  .filter((f) => /^[\w.-]+\.json$/.test(f)).sort().map((f) => f.slice(0, -5));

function worktree(id, commits) {
  const item = commits.find((c) => id.endsWith(`-${c.commit.slice(0, 9)}`));
  if (!item) return 'no commit in order.json matches the id';
  const source = join(F, 'setup/repo');
  const work = join(F, 'work', id);
  if (!existsSync(work)) git(source, 'worktree', 'add', '--quiet', '--detach', work, item.base);
  for (const part of ['sections.json', 'cards', 'decisions.json', 'map/settings.json']) {
    const from = join(source, 'factory', part);
    if (existsSync(from)) cpSync(from, join(work, 'factory', part), { recursive: true });
  }
  for (const a of [['map', 'build'], ['rank', 'train']]) {
    const r = factory(work, ...a);
    // `rank train` exits 1 when it writes an uncalibrated ranker; setup treats that as a note, so do we.
    const uncalibrated = a[0] === 'rank' && existsSync(join(work, 'factory/map/ranker.json'));
    if (code(r) !== 0 && !uncalibrated) return `factory ${a.join(' ')} exit ${code(r)}: ${`${r.stdout}${r.stderr}`.slice(-2000)}`;
  }
  return install(work);
}

function finalizeSetup() {
  if (!existsSync(join(F, 'setup/repo/factory'))) die('run `run.mjs setup` and the maintainer first');
  factorySetup(join(F, 'setup/repo'));
}

function worktrees() {
  if (!existsSync(join(F, 'setup/summary.json'))) die('run `run.mjs finalize-setup` first');
  const { commits } = json('order.json');
  mkdirSync(join(F, 'work'), { recursive: true });
  for (const id of tasks()) {
    let error;
    try { error = worktree(id, commits); } catch (e) { error = e.message; }
    console.log(`${id}: ${error ?? 'ready'}`);
    if (error) process.exitCode = 1;
  }
}

function steps() {
  for (const id of tasks()) {
    const goal = join(F, 'out', id, 'goal.md');
    if (!existsSync(goal)) { console.log(`${id}: no goal, skipped`); continue; }
    const res = join(F, 'res', id);
    mkdirSync(res, { recursive: true });
    const step = (name, out, a) => {
      const r = factory(join(F, 'work', id), ...a);
      writeFileSync(join(res, out), r.stdout ?? '');
      writeFileSync(join(res, `${name}.err`), `${r.stderr ?? ''}${r.error?.message ?? ''}`);
      writeFileSync(join(res, `${name}.exit`), `${code(r)}\n`);
      return `${name}=${code(r)}`;
    };
    console.log(`${id}: ${[
      step('intakecheck', 'intakecheck.log', ['intake', 'check', goal]),
      step('triage', 'triage.json', ['triage', goal, '--json']),
      step('locate', 'locate.json', ['locate', goal, '--json', '--probe']),
      step('plan', 'plan.json', ['plan', goal, '--json']),
      step('plancheck', 'plancheck.log', ['plan', '--check', join(res, 'plan.json'), goal]),
    ].join(' ')}`);
  }
}

function status() {
  const report = (label, list) => {
    const have = list.filter((p) => existsSync(join(F, p)));
    console.log(`${label}: have ${have.join(' ') || '-'} | missing ${list.filter((p) => !have.includes(p)).join(' ') || '-'}`);
  };
  report('run', ['project.json', 'order.json', 'sample.json', 'private/items.json', 'private/labels.json', 'setup/repo/factory',
    'setup/exit', 'setup/summary.json', 'setup/zi-map-run.md', 'private/review.json', 'results.json', 'REPORT.md']);
  console.log(`items: ${tasks().length}`);
  for (const id of tasks()) {
    report(id, [`work/${id}`, `out/${id}/goal.md`, `queue/${id}`,
      ...['intakecheck.exit', 'triage.json', 'locate.json', 'plan.json', 'plancheck.exit'].map((f) => `res/${id}/${f}`)]);
  }
}

const commands = { freeze, setup, 'finalize-setup': finalizeSetup, worktrees, steps, status };
if (!Object.hasOwn(commands, command)) die('usage: run.mjs freeze --seed <n> | setup | finalize-setup | worktrees | steps | status  [--final <dir>]');
if (command !== 'freeze') {
  if (!existsSync(join(F, 'frozen.json'))) die('frozen.json is missing: run freeze first');
  if (json('frozen.json').code_commit !== git(CHECKOUT, 'rev-parse', 'HEAD')) die('the checkout commit differs from frozen.json');
  if (dirty()) die(`factory-core or kit changed since the freeze:\n${dirty()}`);
}
commands[command]();
