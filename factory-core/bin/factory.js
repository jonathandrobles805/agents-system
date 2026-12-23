#!/usr/bin/env node
// The factory's command line. Run inside the target repository.
//
//   factory setup                    once, at install: init, sections, cards, map build, rank train, check,
//                                    then one review list  [--json]   exit 0 check passes and nothing is left to settle,
//                                    3 a person must settle items, 1 error
//   factory review                   every review item with its id; settled ones marked
//   factory review <id> <action>     record a person's decision in factory/decisions.json, applied on every setup:
//                                    confirm | move <section> | drop | drop-paths <path...> | allow-unread "<reason>"
//   factory init                     create factory/ with a first sections.json and cards  [--force] [--check]
//   factory sections                 Part 1 check: every file in exactly one section
//   factory cards                    Part 2 check: every card valid
//   factory map build                Part 3: write factory/map/map.json and coverage.json
//   factory map check [--base REF]   CI: fail if the map is out of date, code is unread
//                                    without a written reason, or unread code rose
//   factory map skips                every file not scanned, with its reason  [--reason R] [--json]
//   factory map cochange             write factory/map/cochange.json from git history
//   factory packs                    the framework packs detected, their evidence and counts  [--json]
//   factory impact <target...>       ask the map what a change touches  [--depth N] [--json] [--allow-partial]
//                                    exit 0 complete, 3 partial, 4 unknown, 1 error
//   factory intake check <goal.md>   Step 1: is the goal clear enough? rules C1-C9, exit 0 clear, 1 not
//   factory intake facts <names...>  the facts intake needs for the names a request mentions: map ids,
//                                    consumers, risk tags, contract rows, compatibility  [--change C] [--json]
//                                    C: add:<name> | remove:<name> | rename:<a>:<b> | type:<name>:<type>
//   factory triage <goal.md>         Step 2: pick the goal's lane (0-3), its steps and reviewers  [--prev triage.json] [--json]
//                                    exit 0 lane chosen, 1 error
//   factory locate <goal.md>         Step 3: every connected file's class and the lines to change  [--probe] [--json]
//   factory locate --check <locate.json> <edited.json>   fail if an edit drops or downgrades a script entry
//   factory plan <goal.md>           Step 4: the routing manifest, one task per section and layer, in order  [--json]
//   factory plan --check <manifest.json> <goal.md>   fail if an edited manifest drops or breaks what the script required
//   factory rank train               learn the impact order from this repo's history: factory/map/ranker.json
//   factory scope-check --base REF   CI: changed files must be in the job's plan
//   factory check [--base REF]       sections + cards + map check together (for CI)
//   factory eval <subcommand>        measure impact: select | replay | plant | sample | score | scip-check | gate; measure intake: intake

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { findRoot, readJson } from '../lib/repo.js';
import { checkSections } from '../lib/sections.js';
import { checkCards } from '../lib/cards.js';
import { buildAll, mapFile, mapProblems, readMap, serialize } from '../lib/map/build.js';
import { READ_REASONS, coverageFile, coverageProblems, formatSkips, listSkips } from '../lib/map/coverage.js';
import { formatPacks, listPacks } from '../lib/map/packs/index.js';
import { buildCochange } from '../lib/map/cochange.js';
import { STATUS_EXIT, formatImpact, impact } from '../lib/impact.js';
import { execFileSync } from 'node:child_process';
import { checkDiff } from '../lib/scope.js';
import { configPath } from '../lib/repo.js';
import { readFileSync, existsSync } from 'node:fs';
import { EVAL_FLAGS, runEval } from '../lib/eval/cli.js';
import { train } from '../lib/rank/model.js';

// ---- arguments: every command lists the flags it accepts ----
// A flag that takes a value names it (shown in help); false: a switch.
const FLAGS = {
  setup: { '--json': false },
  review: {},
  init: { '--force': false, '--check': false },
  sections: {},
  cards: {},
  map: { '--base': 'REF', '--reason': 'R', '--json': false },
  packs: { '--json': false },
  impact: { '--depth': 'N', '--json': false, '--allow-partial': false },
  intake: { '--change': 'C', '--json': false },
  triage: { '--prev': 'PATH', '--json': false },
  locate: { '--probe': false, '--check': false, '--json': false },
  plan: { '--check': false, '--json': false },
  rank: {},
  'scope-check': { '--base': 'REF' },
  check: { '--base': 'REF' },
  eval: EVAL_FLAGS,
};
const COMMON = { '--repo': 'PATH' };

// The usage block at the top of this file (the comment lines after #!).
const SOURCE = readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1);
const HELP = SOURCE.slice(0, SOURCE.findIndex((l) => !l.startsWith('//')))
  .map((l) => l.replace(/^\/\/ ?/, ''))
  .join('\n');

// The usage lines of one entry (`factory map`, `select` under eval) and the
// lines that continue it, which are indented further.
function entryHelp(text, name) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trimStart().startsWith(name + ' '));
  if (start === -1) return '';
  const indent = (l) => l.length - l.trimStart().length;
  const out = [lines[start]];
  for (let i = start + 1; i < lines.length && indent(lines[i]) > indent(lines[start]); i++) out.push(lines[i]);
  // `factory map build` and `factory map check` are separate entries of one command.
  return [out.join('\n'), entryHelp(lines.slice(start + out.length).join('\n'), name)].filter(Boolean).join('\n');
}

async function printHelp(raw) {
  const [command, sub] = raw.filter((a) => !a.startsWith('-'));
  if (!Object.hasOwn(FLAGS, command)) return console.log(HELP);
  if (command === 'eval') {
    // lib/eval/cli.js's usage text: what `factory eval` with no subcommand prints.
    const usage = await runEval([], {}, null).catch((e) => e.message);
    const one = sub && entryHelp(usage, sub);
    return console.log(one ? `usage: factory eval ${one.trim()}` : usage);
  }
  const flags = Object.entries({ ...FLAGS[command], ...COMMON }).map(([f, v]) => (v ? `${f} ${v}` : f));
  console.log(`${entryHelp(HELP, `factory ${command}`)}\n\nFlags: ${flags.join(', ')}`);
}

// Output is never followed by process.exit(): stdout to a pipe is written
// asynchronously, and exiting early cuts long output (e.g. impact --json).
// Every path sets process.exitCode and returns instead.
class UsageError extends Error {}
function usageError(message) {
  throw new UsageError(message);
}

let argv = [];
let options = {};
let root = null;
const flag = (name) => options[name] === true;
const opt = (name) => (typeof options[name] === 'string' ? options[name] : null);

// Returns the command to run, or { help } when help was asked for.
function parseArgs() {
  let raw = process.argv.slice(2);
  // --repo <path> may come before the command too: factory --repo X sections
  while (raw[0] === '--repo') {
    if (raw[1] === undefined || raw[1].startsWith('-')) usageError('--repo needs a value');
    options['--repo'] = raw[1];
    raw = raw.slice(2);
  }
  if (!raw.length || raw.includes('--help') || raw.includes('-h')) return { help: raw };
  const command = raw[0];
  if (!Object.hasOwn(FLAGS, command)) {
    console.log(HELP);
    usageError(`unknown command "${command}"`);
  }
  const allowed = { ...COMMON, ...FLAGS[command] };
  const positional = [command];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i];
    if (a.startsWith('-')) {
      if (!Object.hasOwn(allowed, a)) {
        usageError(`"${command}" does not accept ${a}. Valid flags: ${Object.keys(allowed).join(', ')}`);
      }
      if (allowed[a]) {
        const v = raw[i + 1];
        if (v === undefined || v.startsWith('--')) usageError(`${a} needs a value`);
        options[a] = v;
        i++;
      } else {
        options[a] = true;
      }
    } else {
      positional.push(a);
    }
  }
  // argv[0] is the command, argv[1..] the positional arguments.
  argv = positional;
  root = findRoot(opt('--repo') || process.cwd());
  return command;
}

function report({ errors = [], warnings = [] }, okText) {
  for (const w of warnings) console.log(`warning: ${w}`);
  for (const e of errors) console.log(`error:   ${e}`);
  if (errors.length) {
    console.log(`\n${errors.length} error(s).`);
    return false;
  }
  console.log(okText);
  return true;
}

function writeJson(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const commands = {
  async setup() {
    const { formatSetup, setup } = await import('../lib/setup.js');
    const r = await setup(root);
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatSetup(r));
    return r.exit;
  },

  async review() {
    const { formatReview, reviewList } = await import('../lib/setup.js');
    const { decisionError, recordDecision } = await import('../lib/decisions.js');
    const list = reviewList(root);
    const [, id, verb, ...rest] = argv;
    if (!id) {
      console.log(formatReview(list));
      return true;
    }
    // A batch is settled by settling each member, exactly as if each were answered on its own.
    const { batchMembers } = await import('../lib/init.js');
    const found = list.items.find((i) => i.id === id);
    const items = found ? [found] : id.startsWith('batch:') ? batchMembers(id, list.items) : [];
    if (!items.length) usageError(`no review item "${id}"; "factory review" lists them`);
    const action = verb?.replace('-', '_');
    if (!found && action === 'drop_paths') usageError(`${id} is a batch; drop paths from its members one by one`);
    const sections = readJson(configPath(root, 'sections.json'))?.sections || {};
    const ds = items.map((item) => {
      const d = { item: item.id, action, ...{ move: { to: rest[0] }, drop_paths: { paths: rest }, allow_unread: { reason: rest.join(' ') } }[action] };
      const problem = decisionError(d);
      if (problem) usageError(problem);
      if (action === 'move' && !Object.hasOwn(sections, d.to)) usageError(`"${d.to}" is not a section (${Object.keys(sections).join(', ')})`);
      const unknown = action === 'drop_paths' ? rest.filter((p) => !item.paths.includes(p)) : [];
      if (unknown.length) usageError(`${id} has no path ${unknown.join(', ')} (it has: ${item.paths.join(', ')})`);
      return d;
    });
    for (const d of ds) recordDecision(root, d);
    for (const d of ds) console.log(`recorded: ${JSON.stringify(d)} in factory/decisions.json; run "factory setup" to apply it`);
    return true;
  },

  async init() {
    const { init } = await import('../lib/init.js');
    if (flag('--force') && flag('--check')) usageError('init: use --force or --check, not both');
    const r = init(root, { force: flag('--force'), check: flag('--check') });
    for (const line of r.log) console.log(line);
    return r.ok !== false;
  },

  sections() {
    const r = checkSections(root);
    const summary = Object.entries(r.counts)
      .sort()
      .map(([s, n]) => `  ${s}: ${n} file(s)`)
      .join('\n');
    return report(r, `All ${r.fileCount} files belong to exactly one section.\n${summary}`);
  },

  cards() {
    return report(checkCards(root), 'All cards are valid.');
  },

  map() {
    const sub = argv[1];
    if (sub === 'build') {
      const { map: m, coverage } = buildAll(root);
      writeJson(mapFile(root), serialize(m));
      writeJson(coverageFile(root), serialize(coverage));
      const kinds = {};
      for (const n of Object.values(m.nodes)) kinds[n.kind] = (kinds[n.kind] || 0) + 1;
      console.log(`Wrote factory/map/map.json: ${m.edges.length} links, ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}.`);
      const t = coverage.totals;
      const ignoredCount = coverage.ignored.reduce((n, g) => n + g.count, 0);
      console.log(`Wrote factory/map/coverage.json: ${t.precise} precise, ${t.syntactic} syntactic (${t.partial} partial), ${t.data} data, ${t['text-only']} text-only, ${t.unread} unread, ${t.alias || 0} alias (symlinks), ${ignoredCount} ignored.`);
      for (const p of m.packs) if (p.status !== 'ran') console.log(`warning: pack ${p.id} ${p.status}${p.error ? ': ' + p.error : ''}`);
      const problems = mapProblems(m);
      for (const p of problems) console.log(`warning: ${p}`);
      return true;
    }
    if (sub === 'check') {
      const { map: fresh, coverage } = buildAll(root);
      const errors = [];
      const committed = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
      for (const [name, path, obj] of [['map.json', mapFile(root), fresh], ['coverage.json', coverageFile(root), coverage]]) {
        if (serialize(obj) !== committed(path)) errors.push(`factory/map/${name} is out of date. Run "factory map build" and commit the result.`);
      }
      // The ratchet's baseline: the base branch's coverage.json in CI (--base),
      // otherwise the committed one.
      let baseline = null;
      // A ref that does not resolve (a shallow CI checkout) must not turn the ratchet off.
      if (opt('--base')) {
        try {
          execFileSync('git', ['rev-parse', '--verify', '--quiet', `${opt('--base')}^{commit}`], { cwd: root, stdio: 'ignore' });
        } catch {
          throw new Error(`git ref "${opt('--base')}" was not found (or this is not a git repository). Fetch it first, e.g. git fetch origin <branch>.`);
        }
      }
      try {
        baseline = JSON.parse(opt('--base') ? execFileSync('git', ['show', `${opt('--base')}:factory/map/coverage.json`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) : committed(coverageFile(root)));
      } catch {
        if (opt('--base')) console.log(`note: no factory/map/coverage.json at ${opt('--base')}, so the unread-code ratchet has no baseline yet.`);
      }
      const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
      errors.push(...mapProblems(fresh), ...coverageProblems(fresh, coverage, baseline, settings));
      return report({ errors }, 'factory/map/map.json and coverage.json are up to date; no code is unread without a reason.');
    }
    if (sub === 'skips') {
      if (opt('--reason') && !READ_REASONS.includes(opt('--reason'))) usageError(`unknown reason "${opt('--reason')}". Valid reasons: ${READ_REASONS.join(', ')}`);
      const r = listSkips(root, readMap(root), opt('--reason'));
      console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatSkips(r));
      return true;
    }
    if (sub === 'cochange') {
      const map = readJson(mapFile(root));
      if (!map) {
        console.log('error:   factory/map/map.json does not exist yet. Run "factory map build" first.');
        return false;
      }
      const c = buildCochange(root, map.nodes);
      writeJson(configPath(root, 'map', 'cochange.json'), JSON.stringify(c, null, 2) + '\n');
      console.log(`Wrote factory/map/cochange.json: ${c.pairs.length} pair(s) of files that change together.`);
      return true;
    }
    usageError('usage: factory map build | check [--base REF] | skips [--reason R] [--json] | cochange');
  },

  async packs() {
    const r = await listPacks(root);
    console.log(flag('--json') ? JSON.stringify(r.rows, null, 2) : formatPacks(r));
    return true;
  },

  impact() {
    const targets = argv.slice(1).map((t) => {
      if (/^(route|env|table|event|key|consumer):/.test(t)) return t;
      // With --repo, relative paths are relative to that repository; otherwise to
      // the current folder, like any command-line tool.
      const abs = isAbsolute(t) ? t : resolve(opt('--repo') ? root : process.cwd(), t);
      const rel = relative(root, abs).replace(/\\/g, '/');
      if (rel.startsWith('..') || isAbsolute(rel)) usageError(`${t} is outside the repository`);
      return rel;
    });
    if (!targets.length) {
      usageError('usage: factory impact <file | route:/path | env:NAME | table:name | event:topic | key:kind:name> ... [--depth N] [--json]');
    }
    let depth = 2;
    if (opt('--depth') !== null) {
      if (!/^[1-9]\d*$/.test(opt('--depth'))) usageError(`--depth must be a whole number of 1 or more (got "${opt('--depth')}")`);
      depth = Number(opt('--depth'));
    }
    const r = impact(root, targets, { depth });
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatImpact(r));
    // Silence is never "safe": a partial or unknown answer exits non-zero
    // unless the caller says it can handle one.
    return flag('--allow-partial') ? 0 : STATUS_EXIT[r.status];
  },

  async intake() {
    if (argv[1] === 'check') {
      if (argv.length !== 3) usageError('usage: factory intake check <goal.md>');
      const { checkGoal } = await import('../lib/intake/check.js');
      const path = resolve(process.cwd(), argv[2]);
      if (!existsSync(path)) usageError(`${argv[2]} does not exist`);
      return report(checkGoal(root, readFileSync(path, 'utf8')), 'The goal is clear: C1 to C9 hold.');
    }
    if (argv[1] !== 'facts') usageError('usage: factory intake check <goal.md> | factory intake facts <names...>');
    const names = argv.slice(2);
    if (!names.length && !opt('--change')) usageError('usage: factory intake facts <names...> [--change C] [--json]');
    const { facts, formatFacts } = await import('../lib/intake/facts.js');
    const r = facts(root, names, { change: opt('--change') });
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatFacts(r));
    return true;
  },

  async triage() {
    if (argv.length !== 2) usageError('usage: factory triage <goal.md> [--prev triage.json] [--json]');
    const { formatTriage, triage } = await import('../lib/triage.js');
    const r = triage(root, resolve(process.cwd(), argv[1]), opt('--prev') && resolve(process.cwd(), opt('--prev')));
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatTriage(r));
    return true;
  },

  async locate() {
    const { checkLocate, formatLocate, locate } = await import('../lib/locate.js');
    const read = (p) => JSON.parse(readFileSync(resolve(process.cwd(), p), 'utf8'));
    if (flag('--check')) {
      if (argv.length !== 3) usageError('usage: factory locate --check <locate.json> <edited.json>');
      return report(checkLocate(read(argv[1]), read(argv[2])), 'Every entry the script found is kept.');
    }
    if (argv.length !== 2) usageError('usage: factory locate <goal.md> [--probe] [--json]');
    const r = locate(root, resolve(process.cwd(), argv[1]), { probe: flag('--probe') });
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatLocate(r));
    return true;
  },
  async plan() {
    const { checkPlan, formatPlan, plan } = await import('../lib/plan.js');
    if (flag('--check')) {
      if (argv.length !== 3) usageError('usage: factory plan --check <manifest.json> <goal.md>');
      const edited = JSON.parse(readFileSync(resolve(process.cwd(), argv[1]), 'utf8'));
      return report(checkPlan(root, edited, resolve(process.cwd(), argv[2])), 'The plan keeps everything the script required.');
    }
    if (argv.length !== 2) usageError('usage: factory plan <goal.md> [--json]');
    const m = plan(root, resolve(process.cwd(), argv[1]));
    console.log(flag('--json') ? JSON.stringify(m, null, 2) : formatPlan(m));
    // A plan with a problem (files no section owns, a card with no skill) is printed, never passed as ready.
    return !m.problems.length;
  },

  async rank() {
    if (argv[1] !== 'train') usageError('usage: factory rank train');
    const r = await train(root);
    console.log(r.text);
    return r.ok;
  },

  'scope-check'() {
    const base = opt('--base');
    if (!base) usageError('usage: factory scope-check --base <git ref>');
    const r = checkDiff(root, base);
    console.log(`Changed: ${r.changed.length} file(s). Sections touched: ${r.sections.join(', ') || 'none'}.`);
    const errors = [
      ...r.outside.map((f) => `${f} changed but is not in the job's plan (.factory/scope.json)`),
      ...r.unmapped.map((f) => `${f} belongs to no section`),
    ];
    if (!r.hasJob) console.log('note: no .factory/scope.json, so only the section check ran.');
    return report({ errors }, 'Every changed file is in scope.');
  },

  eval() {
    return runEval(argv.slice(1), options, root);
  },

  check() {
    let ok = true;
    console.log('== sections ==');
    ok = commands.sections() && ok;
    console.log('\n== cards ==');
    ok = commands.cards() && ok;
    console.log('\n== map ==');
    argv[1] = 'check';
    ok = commands.map() && ok;
    return ok;
  },
};

try {
  const command = parseArgs();
  if (command.help) {
    await printHelp(command.help);
    process.exitCode = 0;
  } else {
    const ok = await commands[command]();
    process.exitCode = typeof ok === 'number' ? ok : ok ? 0 : 1;
  }
} catch (err) {
  const lines = String(err?.message ?? err).split('\n');
  console.log(`error:   ${lines[0]}`);
  for (const line of lines.slice(1)) console.log(`         ${line}`);
  process.exitCode = 1;
}
