#!/usr/bin/env node
// Runs the final test's script steps, in the plan's run order.
//   run.mjs freeze | refreeze --void | labeller-input | setup | finalize-setup | worktrees | steps | plant | status
//           | log <agent> <prompt> start|end      [--final <dir>]
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHECKOUT, F, HERE, args, die, dirty, frozen, git, hashes, json, run, save, sha256 } from './common.mjs';
import { plant } from './plant.mjs';

const voidFlag = args.includes('--void');
const [command, ...rest] = args.filter((a) => a !== '--void');
const FACTORY = join(CHECKOUT, 'factory-core/bin/factory.js');
const factory = (cwd, ...a) => run(cwd, process.execPath, [FACTORY, ...a]);
const code = (r) => r.status ?? -1; // -1: not started, or killed (out of memory)
const tail = (r) => `${r.stdout}${r.stderr}${r.error ?? ''}`.slice(-2000);
const has = (...p) => existsSync(join(F, ...p));
const items = () => json('private/items.json').items;

// What each stage produces, in run order: a repair removes the failed stage's and every later one's.
// The key, labels and tasks come before them all and are always kept.
const STAGES = {
  setup: ['setup', 'sample.json'],
  worktrees: ['work', 'out', 'queue'], // the runners and owner work in the worktrees
  steps: ['res'],
  plant: ['review-view', 'private/controls.json', 'private/review-key.json', 'results.json', 'REPORT.md'],
};
const stage = Object.hasOwn(STAGES, command) ? command : ['finalize-setup', 'labeller-input'].includes(command) ? 'setup' : 'plant';

// Rule 21: a harness failure voids the run.
function voidRun(reason) {
  appendFileSync(join(F, 'VOID'), `${new Date().toISOString()} stage=${stage} ${reason}\n`);
  console.error(`VOID: ${reason}`);
  process.exitCode = 1;
}

function freeze() {
  if (has('frozen.json')) die('frozen.json already exists: there is one run per freeze');
  const changes = git(CHECKOUT, 'status', '--porcelain');
  if (changes) die(`the checkout has uncommitted changes:\n${changes}`);
  const testDir = join(HERE, 'test');
  const tests = existsSync(testDir) ? readdirSync(testDir).filter((f) => f.endsWith('.test.mjs')).sort() : [];
  if (!tests.length) die('no scorer tests in eval/final/test/: the scorer is not proven');
  const t = spawnSync(process.execPath, ['--test', ...tests.map((f) => join(testDir, f))], { cwd: CHECKOUT, stdio: 'inherit' });
  if (t.status !== 0) die('scorer tests failed; not frozen');
  const record = { code_commit: git(CHECKOUT, 'rev-parse', 'HEAD'), ...hashes(), at: new Date().toISOString() };
  mkdirSync(F, { recursive: true });
  save('frozen.json', { ...record, seed: sha256(JSON.stringify(record)) });
  console.log('frozen');
}

// A void run is repaired and rerun on the same frozen data: only the harness may have changed.
function refreeze() {
  if (rest.join(' ') !== '' || !voidFlag) die('usage: run.mjs refreeze --void');
  if (!has('frozen.json') || !has('VOID')) die('refreeze needs a void run (F/VOID)');
  if (has('review') && readdirSync(join(F, 'review')).length) die('F/review is not empty: the results have been read');
  if (dirty()) die(`commit the repair first:\n${dirty()}`);
  const old = json('frozen.json');
  const head = git(CHECKOUT, 'rev-parse', 'HEAD');
  const barred = git(CHECKOUT, 'diff', '--no-color', '--no-renames', '--name-only', old.code_commit, head).split('\n')
    .filter((f) => f && !/^factory-core\/eval\/final\/(?!score)[^/]+\.mjs$/.test(f));
  if (barred.length) die(`only the harness may change; also changed:\n${barred.join('\n')}`);
  for (const [k, v] of Object.entries(hashes())) if (old[k] !== v) die(`${k} differs from frozen.json`);
  const reason = readFileSync(join(F, 'VOID'), 'utf8').trim();
  const order = Object.keys(STAGES);
  const failed = order.findIndex((n) => new RegExp(`^\\S+ stage=${n} `, 'm').test(reason)); // the earliest
  if (failed < 0) die('F/VOID names no stage');
  const refreezes = [...(old.refreezes ?? []), { from_commit: old.code_commit, at: new Date().toISOString(), reason }];
  save('frozen.json', { ...old, code_commit: head, refreezes });
  for (const p of [...order.slice(failed).flatMap((n) => STAGES[n]), 'VOID']) rmSync(join(F, p), { recursive: true, force: true });
  console.log(`refrozen at ${head}; cleared ${order[failed]} and later`);
}

function labellerInput() {
  const out = items().map(({ id, request, base, commit }) => ({ id, request, base, commit }));
  mkdirSync(join(F, 'private'), { recursive: true });
  save('private/labeller-input.json', out);
  console.log(`${out.length} items`);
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
  if (code(r) !== 0) throw new Error(`${manager} install failed (${code(r)}): ${tail(r)}`);
}

// One `factory setup --json` on the setup clone: its log, exit and review count.
function factorySetup() {
  const r = factory(join(F, 'setup/source'), 'setup', '--json');
  writeFileSync(join(F, 'setup/setup.log'), `${r.stdout}${r.stderr}`);
  writeFileSync(join(F, 'setup/exit'), `${code(r)}\n`);
  if (![0, 3].includes(code(r))) throw new Error(`factory setup exit ${code(r)}: ${tail(r)}`);
  console.log(`factory setup exit ${code(r)}`);
  return { exit: code(r), review: JSON.parse(r.stdout).review.length };
}

// At the parent of the oldest item: settling at HEAD would leak the future (rule 10).
function setup() {
  const source = join(F, 'setup/source');
  if (existsSync(source)) die(`${source} already exists: setup runs once`);
  const clone = json('project.json').clone;
  const picked = items().map(({ base, commit }) => ({ base, age: Number(git(clone, 'rev-list', '--count', commit)) }));
  const oldest = picked.sort((a, b) => a.age - b.age)[0].base;
  mkdirSync(join(F, 'setup'), { recursive: true });
  git(F, 'clone', '--quiet', '--no-hardlinks', clone, source);
  git(source, 'checkout', '--quiet', '--detach', oldest);
  install(source);
  save('setup/summary.json', { first_review_items: factorySetup().review }); // provisional
}

function finalizeSetup() {
  if (!has('setup/summary.json')) die('run `run.mjs setup` and the maintainer first');
  const { first_review_items } = json('setup/summary.json');
  const { exit, review } = factorySetup();
  const s = factory(join(F, 'setup/source'), 'sections');
  const unowned_files = `${s.stdout}${s.stderr}`.split('\n').filter((l) => l.includes('belongs to no section')).length;
  save('setup/summary.json', { first_review_items, unowned_files, review_items: review, exit });
}

// A fresh repository holding the item's base and its history, nothing later (rule 7).
function worktree({ id, base, commit }) {
  const source = join(F, 'setup/source');
  const work = join(F, 'work', id);
  mkdirSync(work);
  git(work, 'init', '--quiet');
  git(work, 'fetch', '--quiet', '--no-tags', source, base);
  git(work, 'checkout', '--quiet', '--detach', base);
  rmSync(join(work, '.git/FETCH_HEAD'), { force: true });
  const present = run(work, 'git', ['cat-file', '-e', `${commit}^{commit}`]).status === 0;
  if (present || git(work, 'log', '--no-color', '--all', '--format=%H').split('\n').includes(commit)) throw new Error('the worktree holds the item\'s commit');
  for (const part of ['sections.json', 'init-provenance.json', 'cards', 'decisions.json', 'map/settings.json', 'map/declared.json', 'map/consumers.json']) {
    const from = join(source, 'factory', part);
    if (existsSync(from)) cpSync(from, join(work, 'factory', part), { recursive: true });
  }
  // --force: without it init leaves a copied sections.json alone and the decisions unapplied (setup does the same).
  for (const a of [['init', '--force'], ['map', 'build'], ['rank', 'train']]) {
    const r = factory(work, ...a);
    // `rank train` exits 1 when it writes an uncalibrated ranker: not a failure.
    const uncalibrated = a[0] === 'rank' && existsSync(join(work, 'factory/map/ranker.json'));
    if (code(r) !== 0 && !uncalibrated) throw new Error(`factory ${a.join(' ')} exit ${code(r)}: ${tail(r)}`);
  }
  install(work);
}

function worktrees() {
  if (!has('setup/summary.json') || json('setup/summary.json').exit === undefined) die('run `run.mjs finalize-setup` first');
  const list = items();
  const there = list.filter((i) => has('work', i.id));
  if (there.length) die(`worktrees already exist: ${there.map((i) => i.id).join(' ')}`);
  mkdirSync(join(F, 'work'), { recursive: true });
  for (const item of list) {
    try { worktree(item); console.log(`${item.id}: ready`); } catch (e) { voidRun(`worktree ${item.id}: ${e.message}`); }
  }
}

const OUTPUTS = ['intakecheck.exit', 'triage.json', 'locate.json', 'plan.json', 'plancheck.exit'];

function steps() {
  if (has('res')) die('F/res exists: steps run once (rule 13)');
  for (const { id } of items()) {
    const goal = join(F, 'out', id, 'goal.md');
    const res = join(F, 'res', id);
    mkdirSync(res, { recursive: true });
    if (!existsSync(goal)) { voidRun(`${id}: no goal`); continue; }
    const step = (name, out, a) => {
      const r = factory(join(F, 'work', id), ...a);
      writeFileSync(join(res, out), r.stdout ?? '');
      writeFileSync(join(res, `${name}.err`), `${r.stderr ?? ''}${r.error?.message ?? ''}`);
      writeFileSync(join(res, `${name}.exit`), `${code(r)}\n`);
      if (code(r) < 0) voidRun(`${id}: ${name} crashed`);
      if (out.endsWith('.json')) {
        // A step that printed no JSON left no artifact.
        try { JSON.parse(r.stdout); } catch { rmSync(join(res, out)); voidRun(`${id}: no ${out} (exit ${code(r)})`); }
      }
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

function controls() {
  if (has('private/controls.json') || has('review-view')) die('controls are already planted');
  if (!has('res') || has('VOID')) die('plant needs the results of a run that is not void');
  plant();
}

function status() {
  const report = (label, list) => {
    const missing = list.filter((p) => !has(p));
    console.log(`${label}: have ${list.filter((p) => has(p)).join(' ') || '-'} | missing ${missing.join(' ') || '-'}`);
    return missing;
  };
  const missing = report('run', ['frozen.json', 'project.json', 'order.json', 'private/items.json', 'private/labeller-input.json',
    'private/labels.json', 'setup/source', 'setup/summary.json', 'sample.json']);
  const ids = has('private/items.json') ? items().map((i) => i.id) : [];
  for (const id of ids) missing.push(...report(id, [`work/${id}`, `out/${id}/goal.md`, ...OUTPUTS.map((f) => `res/${id}/${f}`)]));
  if (has('private/controls.json')) {
    missing.push(...report('review', ['private/review-key.json']));
    for (const id of Object.keys(json('private/controls.json').map)) {
      missing.push(...report(`view ${id}`, [`work/${id}`, `out/${id}/goal.md`, ...OUTPUTS.map((f) => `res/${id}/${f}`)].map((p) => `review-view/${p}`)));
    }
  }
  report('after the run', ['review/a.json', 'review/b.json', 'review/audit.json', 'results.json', 'REPORT.md']);
  // Once the controls are planted, the plan requires every artifact to be there.
  if (has('private/controls.json') && missing.length && !has('VOID')) voidRun(`missing artifacts: ${missing.join(' ')}`);
  console.log(has('VOID') ? `VOID:\n${readFileSync(join(F, 'VOID'), 'utf8').trimEnd()}` : 'not void');
}

function log() {
  const [agent, prompt, event] = rest;
  if (!agent || !prompt || !['start', 'end'].includes(event)) die('usage: run.mjs log <agent> <prompt> start|end');
  appendFileSync(join(F, 'runlog.jsonl'), JSON.stringify({ agent, prompt, at: new Date().toISOString(), event }) + '\n');
}

const commands = { freeze, 'labeller-input': labellerInput, setup, 'finalize-setup': finalizeSetup, worktrees, steps, plant: controls, status, log, refreeze };
if (!Object.hasOwn(commands, command)) die(`usage: run.mjs ${Object.keys(commands).join(' | ')}  [--final <dir>]`);
const unchecked = ['freeze', 'refreeze']; // they set the frozen commit
if (!unchecked.includes(command)) frozen();
if (!unchecked.includes(command) && !['status', 'log'].includes(command) && !has('private/items.json')) die('private/items.json is missing: the dataset agent runs first');
try { commands[command](); } catch (e) {
  if (unchecked.includes(command) || command === 'log') throw e;
  voidRun(`${command}: ${e.message}`);
}
