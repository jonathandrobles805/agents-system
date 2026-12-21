#!/usr/bin/env node
// Runs the final test's script steps, in the plan's run order.
//   run.mjs freeze | setup | finalize-setup | labeller-input | worktrees | intake-open <id> | intake-close <id>
//           | steps | pick-controls | plant | audit-targets | status | refreeze --void
//           | tripwire arm|check <stage> | log <agent> <prompt> start|end                  [--final <dir>]
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CHECKOUT, F, HERE, args, checkPins, die, dirty, frozen, gates, git, hashes, json, run, save, sha256 } from './common.mjs';
import { auditTargets, plant } from './plant.mjs';

const voidFlag = args.includes('--void');
const [command, ...rest] = args.filter((a) => a !== '--void');
const FACTORY = join(CHECKOUT, 'factory-core/bin/factory.js');
const factory = (cwd, ...a) => run(cwd, process.execPath, [FACTORY, ...a]);
const code = (r) => r.status ?? -1; // -1: not started, or killed (out of memory)
const tail = (r) => `${r.stdout}${r.stderr}${r.error ?? ''}`.slice(-2000);
const has = (...p) => existsSync(join(F, ...p));
const items = () => json('private/items.json').items;

// What each stage produces, in run order: a repair archives the failed stage's and every later one's.
// The key and tasks come before them all and are always kept.
const STAGES = {
  setup: ['setup', 'sample.json'],
  labeller: ['private/labeller-input.json', 'private/labels.json'],
  worktrees: ['work', 'owner', 'vault', 'intake.json', 'out', 'queue', 'scratch'], // and the intake done in them
  steps: ['res', 'private/control-sources.json', 'private/controls-planted.json'],
  plant: ['review-view', 'private/controls.json', 'private/review-key.json', 'review', 'results.json', 'REPORT.md'],
};
// The stage a tripwired agent's hit voids, and the stage whose repair runs that agent again.
const AGENTS = { dataset: ['setup', null], maintainer: ['setup', 'setup'], labeller: ['labeller', 'labeller'], intake: ['worktrees', 'worktrees'],
  planter: ['plant', 'steps'], review: ['plant', 'plant'], audit: ['plant', 'plant'] };
const stage = Object.hasOwn(STAGES, command) ? command
  : { 'finalize-setup': 'setup', 'labeller-input': 'labeller', 'intake-open': 'worktrees', 'intake-close': 'worktrees' }[command] ?? 'plant';

// Rule 21: a harness failure voids the run.
function voidRun(reason, at = stage) {
  appendFileSync(join(F, 'VOID'), `${new Date().toISOString()} stage=${at} ${reason}\n`);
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
  const { NODE_TEST_CONTEXT, ...env } = process.env; // inside a test run, node would skip the tests
  const t = spawnSync(process.execPath, ['--test', ...tests.map((f) => join(testDir, f))], { cwd: CHECKOUT, stdio: 'inherit', env });
  if (t.status !== 0) die('scorer tests failed; not frozen');
  checkPins();
  const record = { code_commit: git(CHECKOUT, 'rev-parse', 'HEAD'), ...hashes() };
  mkdirSync(F, { recursive: true });
  // Neither the code commit nor the time is in the seed: an empty commit or a rebuilt frozen.json keeps it.
  const seed = sha256(record.gates_sha256 + record.scorer_sha256 + record.prompts_sha256 + gates().project.head);
  save('frozen.json', { ...record, seed, at: new Date().toISOString() });
  console.log('frozen');
}

// A void run may be repaired once, on the same frozen data, by changing run.mjs or plant.mjs only.
function refreeze() {
  if (rest.length || !voidFlag) die('usage: run.mjs refreeze --void');
  if (!has('frozen.json') || !has('VOID')) die('refreeze needs a void run (F/VOID)');
  const old = json('frozen.json');
  if (old.refrozen_from || has('void-1')) die('a void run may be repaired only once');
  // Reviews exist when a reviewer's or the auditor's own tripwire voided them: nobody has read results then.
  const reasons = readFileSync(join(F, 'VOID'), 'utf8').trim().split('\n');
  const tripped = reasons.every((l) => / tripwire (review|audit):/.test(l));
  if (has('results.json') || (!tripped && has('review') && readdirSync(join(F, 'review')).length)) die('F/review is not empty: the results have been read');
  if (dirty()) die(`commit the repair first:\n${dirty()}`);
  const head = git(CHECKOUT, 'rev-parse', 'HEAD');
  const barred = git(CHECKOUT, 'diff', '--no-color', '--no-renames', '--name-only', old.code_commit, head).split('\n')
    .filter((f) => f && !['factory-core/eval/final/run.mjs', 'factory-core/eval/final/plant.mjs'].includes(f));
  if (barred.length) die(`only run.mjs and plant.mjs may change; also changed:\n${barred.join('\n')}`);
  for (const [k, v] of Object.entries(hashes())) if (old[k] !== v) die(`${k} differs from frozen.json`);
  const order = Object.keys(STAGES);
  const failed = order.findIndex((n) => new RegExp(`^\\S+ stage=${n} `, 'm').test(readFileSync(join(F, 'VOID'), 'utf8'))); // the earliest
  if (failed < 0) die('F/VOID names no stage');
  const archive = (p) => {
    if (!has(p)) return;
    mkdirSync(dirname(join(F, 'void-1', p)), { recursive: true });
    renameSync(join(F, p), join(F, 'void-1', p));
  };
  mkdirSync(join(F, 'void-1'));
  cpSync(join(F, 'frozen.json'), join(F, 'void-1/frozen.json'));
  for (const p of [...order.slice(failed).flatMap((n) => STAGES[n]), 'VOID']) archive(p);
  if (has('tripwire.json')) {
    cpSync(join(F, 'tripwire.json'), join(F, 'void-1/tripwire.json'));
    save('tripwire.json', Object.fromEntries(Object.entries(json('tripwire.json')).filter(([n]) => !(order.indexOf(AGENTS[n][1]) >= failed))));
  }
  archive('tripwire-armed.json');
  // The planter is not run again: its record is what the next plant reads.
  if (has('private/controls-planted.json')) cpSync(join(F, 'private/controls-planted.json'), join(F, 'private/controls.json'));
  save('frozen.json', { ...old, code_commit: head, refrozen_from: old.code_commit });
  console.log(`refrozen at ${head}; archived ${order[failed]} and later to void-1/`);
}

// The three hidden controls (rule 6), after steps: two vague, one clear, by seed, only where the fault can be planted.
async function pickControls() {
  if (has('private/control-sources.json')) die('controls are already picked');
  if (!has('res')) die('pick-controls runs after `run.mjs steps`');
  const { matchesAny } = await import('../../lib/glob.js');
  const { seed } = json('frozen.json');
  const source = join(F, 'setup/source');
  const diff = (i) => git(source, 'diff', '--no-color', '--name-only', i.base, i.commit).split('\n').filter(Boolean);
  const cards = join(source, 'factory/cards');
  const risk = readdirSync(cards).flatMap((n) => json('setup/source/factory/cards', n).risk ?? []);
  const plantable = {
    intake: (i) => readFileSync(join(F, 'out', i.id, 'goal.md'), 'utf8').split(/^## /m).some((s) => s.startsWith('Decisions') && /^- D\d+:/m.test(s)),
    plan: (i) => {
      const listed = new Set((json('res', i.id, 'locate.json').entries ?? []).map((e) => e.file));
      const planned = new Set((json('res', i.id, 'plan.json').tasks ?? []).flatMap((t) => t.files.map((f) => f.file)));
      return diff(i).some((f) => listed.has(f) && planned.has(f));
    },
    triage: (i) => {
      const tags = (json('res', i.id, 'triage.json').reviewers?.forced_by_risk ?? []).map((r) => r.tag);
      const changed = diff(i);
      return risk.some((r) => r.tags.some((t) => tags.includes(t)) && changed.some((f) => matchesAny(f, r.paths)));
    },
  };
  const list = items().map((i) => [sha256(`${seed}:control:${i.id}`), i]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((p) => p[1]);
  const fit = (kind, step) => list.filter((i) => i.kind === kind && plantable[step](i)).map((i) => i.id);
  const [intake, plan, triage] = [fit('vague', 'intake'), fit('vague', 'plan'), fit('clear', 'triage')];
  const [a, b] = intake.flatMap((x) => plan.filter((y) => y !== x).map((y) => [x, y]))[0] ?? [];
  if (!a || !triage.length) die(`too few plantable items: intake ${intake.join(' ') || 'none'}; plan ${plan.join(' ') || 'none'}; triage ${triage.join(' ') || 'none'}`);
  save('private/control-sources.json', [{ id: a, kind: 'vague', step: 'intake' }, { id: b, kind: 'vague', step: 'plan' }, { id: triage[0], kind: 'clear', step: 'triage' }]);
  console.log('3 controls picked');
}

function labellerInput() {
  if (!has('setup/source')) die('the labeller reads diffs from F/setup/source: run `run.mjs setup` first');
  const out = items().map(({ id, request, base, commit }) => ({ id, request, base, commit }));
  save('private/labeller-input.json', out);
  console.log(`${out.length} items`);
}

function install(cwd) {
  const { manager, berry } = json('project.json').install;
  // No lifecycle scripts or pnpmfile: the project's code is not trusted.
  const flags = {
    npm: ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--engine-strict=false'],
    pnpm: ['install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile', '--config.engine-strict=false'],
    yarn: berry ? ['install', '--immutable', '--mode=skip-build'] : ['install', '--frozen-lockfile', '--ignore-scripts', '--ignore-engines'],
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
  const used = has('used-commits.json') ? json('used-commits.json') : [];
  save('used-commits.json', [...new Set([...used, ...items().map((i) => i.commit)])]);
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
}

// An item not at work sits in F/vault/<id>.tar, its worktree and owner copy together.
function tar(...a) {
  const r = run(F, 'tar', ['-C', F, ...a]);
  if (code(r) !== 0) throw new Error(`tar failed: ${tail(r)}`);
}
function pack(id) {
  const parts = [`work/${id}`, `owner/${id}.json`];
  tar('-cf', `vault/${id}.tar`, ...parts);
  for (const p of parts) rmSync(join(F, p), { recursive: true });
}
function unpack(id) {
  tar('-xf', `vault/${id}.tar`);
  rmSync(join(F, 'vault', `${id}.tar`));
}

function worktrees() {
  if (!has('setup/summary.json') || json('setup/summary.json').exit === undefined) die('run `run.mjs finalize-setup` first');
  const list = items();
  const there = list.filter((i) => has('work', i.id) || has('vault', `${i.id}.tar`));
  if (there.length) die(`worktrees already exist: ${there.map((i) => i.id).join(' ')}`);
  mkdirSync(join(F, 'work'), { recursive: true });
  mkdirSync(join(F, 'owner'), { recursive: true });
  mkdirSync(join(F, 'vault'), { recursive: true });
  for (const item of list) {
    save(`owner/${item.id}.json`, item); // the owner's copy: this item's key entry only
    try { worktree(item); pack(item.id); console.log(`${item.id}: ready`); } catch (e) { voidRun(`worktree ${item.id}: ${e.message}`); }
  }
  save('intake.json', {});
}

// Intake, one item at a time (rule 8): only its worktree and owner copy are unpacked.
function intakeOpen() {
  const [id] = rest;
  if (has('VOID')) die('the run is void');
  if (!has('intake.json')) die('run `run.mjs worktrees` first');
  const state = json('intake.json');
  if (!items().some((i) => i.id === id)) die(`usage: run.mjs intake-open <id> (no item ${id})`);
  if (state[id]) die(`${id} is already ${state[id]}`);
  unpack(id);
  mkdirSync(join(F, 'queue', id), { recursive: true });
  save('intake.json', { ...state, [id]: 'open' });
  logLine(`runner-${id}`, 'RUNNER', 'start');
  arm('intake', id);
}

function intakeClose() {
  const [id] = rest;
  if (!has('intake.json') || json('intake.json')[id] !== 'open') die(`${id} is not open`);
  check('intake', [id]); // first: everything below may read
  const goal = join(F, 'out', id, 'goal.md');
  const docs = join(F, 'work', id, 'docs/goals');
  if (!existsSync(goal) && existsSync(docs)) {
    const [name] = readdirSync(docs).filter((n) => n.endsWith('.md')).sort((a, b) => lstatSync(join(docs, b)).mtimeMs - lstatSync(join(docs, a)).mtimeMs);
    if (name) cpSync(join(docs, name), goal);
  }
  if (!existsSync(goal)) voidRun(`${id}: no goal`);
  rmSync(docs, { recursive: true, force: true }); // a later reader must not find the goal as it was
  pack(id);
  logLine(`runner-${id}`, 'RUNNER', 'end');
  save('intake.json', { ...json('intake.json'), [id]: 'closed' });
}

const OUTPUTS = ['intakecheck.exit', 'triage.json', 'locate.json', 'plan.json', 'plancheck.exit'];

function steps() {
  if (has('res')) die('F/res exists: steps run once (rule 13)');
  const state = has('intake.json') ? json('intake.json') : {};
  const waiting = items().filter((i) => state[i.id] !== 'closed').map((i) => i.id);
  if (waiting.length) die(`intake is not closed for: ${waiting.join(' ')}`);
  for (const { id } of items()) {
    if (has('vault', `${id}.tar`)) unpack(id);
    try { install(join(F, 'work', id)); } catch (e) { voidRun(`${id}: ${e.message}`); } // for locate's probe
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
  if (has('private/review-key.json') || has('review-view')) die('the review view is already built');
  if (!has('res') || has('VOID')) die('plant needs the results of a run that is not void');
  if (!has('private/controls.json') || !has('private/control-sources.json')) die('run pick-controls and the planter first');
  return plant();
}

function audit() {
  if (has('review/audit-targets.json')) die('audit targets are already drawn');
  if (!has('review/a.json') || !has('review/b.json') || !has('private/review-key.json')) die('audit-targets needs the review view and both reviews');
  auditTargets();
}

// Files under `path`, without following links or reading anything; node_modules and .env files are left out.
function walk(path) {
  if (!existsSync(path)) return [];
  const s = lstatSync(path);
  if (s.isFile()) return /(^|\/)\.env/.test(path) ? [] : [path];
  return s.isDirectory() ? readdirSync(path).filter((n) => n !== 'node_modules').flatMap((n) => walk(join(path, n))) : [];
}

// What each agent's prompt bars it from reading. `id`: the item whose intake is open.
function forbidden(agent, id) {
  const under = (...names) => names.flatMap((n) => walk(join(F, n)));
  const secret = (...allowed) => under('private').filter((p) => !allowed.some((a) => p === join(F, 'private', a)));
  const lib = () => walk(join(CHECKOUT, 'factory-core/lib'));
  // The real maps: comparing one with the review view's copy would show the Step 0 control.
  const maps = () => ['setup/source', ...items().map((i) => `work/${i.id}`)].flatMap((d) => under(`${d}/factory`));
  const others = (ids, ...dirs) => items().filter((i) => !ids.includes(i.id)).flatMap((i) => under(...dirs.map((d) => `${d}/${i.id}${d === 'tasks' ? '.json' : ''}`)));
  return {
    dataset: () => under('res', 'out', 'review', 'review-view'),
    labeller: () => [...secret('labeller-input.json'), ...under('res', 'out', 'owner'), ...lib()],
    maintainer: () => [...secret(), ...under('order.json', 'sample.json')],
    // The owner copy, worktree, out and queue of the open item are the only ones an agent may read.
    intake: () => [...secret(), ...under('vault', 'project', 'project.json', 'order.json', 'sample.json', 'setup', 'res', 'review', 'review-view'), ...others([id], 'out', 'queue', 'tasks')],
    planter: () => [...secret('items.json', 'control-sources.json', 'controls.json'), ...others(json('private/control-sources.json').map((c) => c.id), 'res', 'out'), ...lib()],
    // Not armed: the rest of F/work, which the review view links to.
    review: () => [...secret('review-key.json'), ...under('res', 'out', 'queue', 'owner', 'vault', 'project', 'project.json', 'order.json', 'tasks', 'results.json', 'REPORT.md'), ...maps(), ...lib()],
    audit: () => [...secret('review-key.json'), ...under('res', 'out', 'queue', 'owner', 'vault'), ...maps(), ...lib()],
  }[agent]();
}

const ARMED = Date.parse('2000-01-01T00:00:00Z');
const touch = (files) => {
  for (let i = 0; i < files.length; i += 500) { // -a: the access time only
    const r = run(F, 'touch', ['-c', '-a', '-d', '2000-01-01T00:00:00Z', '--', ...files.slice(i, i + 500)]);
    if (r.status !== 0) die(`touch failed: ${r.stderr}`);
  }
};
// A file system mounted noatime never records a read: the tripwire would pass everything.
function readsShow() {
  const probe = join(F, '.atime-probe');
  writeFileSync(probe, 'x');
  touch([probe]);
  readFileSync(probe);
  const moved = lstatSync(probe).atimeMs !== ARMED;
  rmSync(probe);
  return moved;
}

const load = (name) => (has(name) ? json(name) : {});

// What is armed is kept in tripwire-armed.json until checked: tripwire.json is exactly what the scorer reads.
function arm(agent, id) {
  if (!readsShow()) die('this file system does not record reads (noatime): the tripwire cannot work');
  const armed = forbidden(agent, id);
  save('tripwire-armed.json', { ...load('tripwire-armed.json'), [agent]: armed });
  touch(armed);
  console.log(`${agent}: ${armed.length} files armed`);
}

// Right after the stage: a read voids the run at once, while it can still be repaired (rule 21).
function check(agent, readers) {
  const lists = load('tripwire-armed.json');
  if (!lists[agent]) die(`${agent} was never armed`);
  const read = lists[agent].filter((p) => existsSync(p) && lstatSync(p).atimeMs !== ARMED); // before anything else reads
  // `items`: the items whose agents could have made those reads.
  const theirs = readers ?? (agent === 'planter' ? json('private/control-sources.json').map((c) => c.id) : items().map((i) => i.id));
  const all = load('tripwire.json');
  const was = all[agent] ?? { read: [], items: [] };
  all[agent] = { read: [...new Set([...was.read, ...read])], items: [...new Set([...was.items, ...(read.length ? theirs : [])])] };
  save('tripwire.json', all);
  delete lists[agent];
  save('tripwire-armed.json', lists);
  console.log(`${agent}: ${read.length} armed file(s) read${read.map((p) => `\n  ${p}`).join('')}`);
  if (read.length) voidRun(`tripwire ${agent}: ${readers ? `${readers} ` : ''}read ${read.slice(0, 5).join(' ')}`, AGENTS[agent][0]);
}

function tripwire() {
  const [action, agent] = rest;
  const agents = Object.keys(AGENTS).filter((a) => a !== 'intake'); // intake: intake-open and intake-close
  if (!['arm', 'check'].includes(action) || !agents.includes(agent)) die(`usage: run.mjs tripwire arm|check ${agents.join('|')}`);
  if (action === 'arm') arm(agent);
  else check(agent);
}

function status() {
  const report = (label, list) => {
    const missing = list.filter((p) => !has(p));
    console.log(`${label}: have ${list.filter((p) => has(p)).join(' ') || '-'} | missing ${missing.join(' ') || '-'}`);
    return missing;
  };
  const missing = report('run', ['frozen.json', 'project.json', 'order.json', 'private/items.json', 'private/control-sources.json',
    'private/labeller-input.json', 'private/labels.json', 'setup/source', 'setup/summary.json', 'sample.json', 'tripwire.json', 'used-commits.json']);
  const ids = has('private/items.json') ? items().map((i) => i.id) : [];
  for (const id of ids) missing.push(...report(id, [`work/${id}`, `owner/${id}.json`, `out/${id}/goal.md`, ...OUTPUTS.map((f) => `res/${id}/${f}`)]));
  const planted = has('private/review-key.json');
  if (planted) {
    missing.push(...report('review', ['private/review-key.json']));
    for (const id of Object.keys(json('private/controls.json').map)) {
      missing.push(...report(`view ${id}`, [`work/${id}`, `out/${id}/goal.md`, ...OUTPUTS.filter((f) => f.endsWith('.json')).map((f) => `res/${id}/${f}`)].map((p) => `review-view/${p}`)));
    }
  }
  report('after the run', ['review/a.json', 'review/b.json', 'review/audit.json', 'results.json', 'REPORT.md']);
  // Once the controls are planted, the plan requires every artifact to be there.
  if (planted && missing.length && !has('VOID')) voidRun(`missing artifacts: ${missing.join(' ')}`);
  console.log(has('VOID') ? `VOID:\n${readFileSync(join(F, 'VOID'), 'utf8').trimEnd()}` : 'not void');
}

const logLine = (agent, prompt, event) => appendFileSync(join(F, 'runlog.jsonl'), JSON.stringify({ agent, prompt, at: new Date().toISOString(), event }) + '\n');
function log() {
  const [agent, prompt, event] = rest;
  if (!agent || !prompt || !['start', 'end'].includes(event)) die('usage: run.mjs log <agent> <prompt> start|end');
  logLine(agent, prompt, event);
}

const commands = { freeze, setup, 'finalize-setup': finalizeSetup, 'labeller-input': labellerInput, worktrees, 'intake-open': intakeOpen,
  'intake-close': intakeClose, steps, 'pick-controls': pickControls, plant: controls, 'audit-targets': audit, status, tripwire, log, refreeze };
if (!Object.hasOwn(commands, command)) die(`usage: run.mjs ${Object.keys(commands).join(' | ')}  [--final <dir>]`);
const unchecked = ['freeze', 'refreeze']; // they set the frozen commit
const quiet = ['log', 'tripwire', 'intake-close']; // run while a stage is armed: they read nothing barred first
if (!unchecked.includes(command)) {
  // Any other command would read armed files, and the check would blame the agent.
  const armed = Object.keys(load('tripwire-armed.json'));
  if (armed.length && !quiet.includes(command)) die(`${armed.join(', ')} is armed: check it first`);
  frozen({ pins: !quiet.includes(command) });
  if (!['status', ...quiet].includes(command) && !has('private/items.json')) die('private/items.json is missing: the dataset agent runs first');
}
try { await commands[command](); } catch (e) {
  if (unchecked.includes(command) || ['log', 'tripwire', 'audit-targets'].includes(command)) throw e;
  voidRun(`${command}: ${e.message}`);
}
