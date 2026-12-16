#!/usr/bin/env node
// The factory's command line. Run inside the target repository.
//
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
//   factory scope-check --base REF   CI: changed files must be in the job's plan
//   factory check [--base REF]       sections + cards + map check together (for CI)
//   factory eval <subcommand>        measure impact: select | replay | plant | sample | score | scip-check | gate

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { findRoot, readJson } from '../lib/repo.js';
import { checkSections } from '../lib/sections.js';
import { checkCards } from '../lib/cards.js';
import { buildAll, coverageFile, mapFile, mapProblems, readMap, serialize } from '../lib/map/build.js';
import { coverageProblems } from '../lib/map/coverage.js';
import { formatSkips, listSkips } from '../lib/map/coverage.js';
import { formatPacks, listPacks } from '../lib/map/packs/index.js';
import { buildCochange } from '../lib/map/cochange.js';
import { STATUS_EXIT, formatImpact, impact } from '../lib/impact.js';
import { execFileSync } from 'node:child_process';
import { checkDiff } from '../lib/scope.js';
import { configPath } from '../lib/repo.js';
import { readFileSync, existsSync } from 'node:fs';
import { EVAL_FLAGS, runEval } from '../lib/eval/cli.js';

// ---- arguments: every command lists the flags it accepts ----
const FLAGS = {
  init: { '--force': false, '--check': false },
  sections: {},
  cards: {},
  map: { '--base': true, '--reason': true, '--json': false },
  packs: { '--json': false },
  impact: { '--depth': true, '--json': false, '--allow-partial': false },
  'scope-check': { '--base': true },
  check: { '--base': true },
  eval: EVAL_FLAGS,
};
const COMMON = { '--repo': true };

const HELP = readFileSync(new URL(import.meta.url), 'utf8')
  .split('\n')
  .slice(1)
  .filter((l) => l.startsWith('//'))
  .map((l) => l.replace(/^\/\/ ?/, ''))
  .join('\n');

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

// Returns the command to run, or null when there is nothing to run (help).
function parseArgs() {
  let raw = process.argv.slice(2);
  // --repo <path> may come before the command too: factory --repo X sections
  while (raw[0] === '--repo') {
    if (raw[1] === undefined || raw[1].startsWith('-')) usageError('--repo needs a value');
    options['--repo'] = raw[1];
    raw = raw.slice(2);
  }
  if (!raw.length || raw.includes('--help') || raw.includes('-h')) {
    console.log(HELP);
    return null;
  }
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
      console.log(`Wrote factory/map/coverage.json: ${t.precise} precise, ${t.syntactic} syntactic (${t.partial} partial), ${t['text-only']} text-only, ${t.unread} unread, ${ignoredCount} ignored.`);
      for (const p of m.packs) if (p.status !== 'ran') console.log(`warning: pack ${p.id} ${p.status}${p.error ? ': ' + p.error : ''}`);
      const problems = mapProblems(m);
      for (const p of problems) console.log(`warning: ${p}`);
      return true;
    }
    if (sub === 'check') {
      const { map: fresh, coverage } = buildAll(root);
      const errors = [];
      const text = serialize(fresh);
      const committed = existsSync(mapFile(root)) ? readFileSync(mapFile(root), 'utf8') : '';
      if (text !== committed) errors.push('factory/map/map.json is out of date. Run "factory map build" and commit the result.');
      const covText = serialize(coverage);
      const covCommitted = existsSync(coverageFile(root)) ? readFileSync(coverageFile(root), 'utf8') : '';
      if (covText !== covCommitted) errors.push('factory/map/coverage.json is out of date. Run "factory map build" and commit the result.');
      // The ratchet's baseline: the base branch's coverage.json in CI (--base),
      // otherwise the committed one.
      let baseline = null;
      if (opt('--base')) {
        try {
          baseline = JSON.parse(execFileSync('git', ['show', `${opt('--base')}:factory/map/coverage.json`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
        } catch {
          console.log(`note: no factory/map/coverage.json at ${opt('--base')}, so the unread-code ratchet has no baseline yet.`);
        }
      } else if (covCommitted) {
        try {
          baseline = JSON.parse(covCommitted);
        } catch {
          baseline = null;
        }
      }
      const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
      errors.push(...mapProblems(fresh), ...coverageProblems(fresh, coverage, baseline, settings));
      return report({ errors }, 'factory/map/map.json and coverage.json are up to date; no code is unread without a reason.');
    }
    if (sub === 'skips') {
      const r = listSkips(root, readMap(root), { reason: opt('--reason') });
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
  if (command) {
    const ok = await commands[command]();
    process.exitCode = typeof ok === 'number' ? ok : ok ? 0 : 1;
  } else {
    process.exitCode = 0;
  }
} catch (err) {
  const lines = String(err?.message ?? err).split('\n');
  console.log(`error:   ${lines[0]}`);
  for (const line of lines.slice(1)) console.log(`         ${line}`);
  process.exitCode = 1;
}
