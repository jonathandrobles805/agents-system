#!/usr/bin/env node
// The factory's command line. Run inside the target repository.
//
//   factory init                     create factory/ with a first sections.json and cards
//   factory sections                 Part 1 check: every file in exactly one section
//   factory cards                    Part 2 check: every card valid
//   factory map build                Part 3: write factory/map/map.json
//   factory map check                CI: fail if map.json is out of date
//   factory map cochange             write factory/map/cochange.json from git history
//   factory impact <target...>       ask the map what a change touches  [--depth N] [--json]
//   factory scope-check --base REF   CI: changed files must be in the job's plan
//   factory check                    sections + cards + map check together (for CI)
//   factory eval <subcommand>        measure impact: select | replay | plant | sample | score | scip-check | gate

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { findRoot, readJson } from '../lib/repo.js';
import { checkSections } from '../lib/sections.js';
import { checkCards } from '../lib/cards.js';
import { buildMap, mapFile, mapProblems, serialize } from '../lib/map/build.js';
import { buildCochange } from '../lib/map/cochange.js';
import { formatImpact, impact } from '../lib/impact.js';
import { checkDiff } from '../lib/scope.js';
import { configPath } from '../lib/repo.js';
import { readFileSync, existsSync } from 'node:fs';
import { EVAL_FLAGS, runEval } from '../lib/eval/cli.js';

// ---- arguments: every command lists the flags it accepts ----
const FLAGS = {
  init: { '--force': false },
  sections: {},
  cards: {},
  map: {},
  impact: { '--depth': true, '--json': false },
  'scope-check': { '--base': true },
  check: {},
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
    const r = init(root, { force: flag('--force') });
    for (const line of r.log) console.log(line);
    return true;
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
      const m = buildMap(root);
      writeJson(mapFile(root), serialize(m));
      const kinds = {};
      for (const n of Object.values(m.nodes)) kinds[n.kind] = (kinds[n.kind] || 0) + 1;
      console.log(`Wrote factory/map/map.json: ${m.edges.length} links, ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}.`);
      const problems = mapProblems(m);
      for (const p of problems) console.log(`warning: ${p}`);
      return true;
    }
    if (sub === 'check') {
      const fresh = serialize(buildMap(root));
      const path = mapFile(root);
      const committed = existsSync(path) ? readFileSync(path, 'utf8') : '';
      if (fresh !== committed) {
        console.log('error:   factory/map/map.json is out of date. Run "factory map build" and commit the result.');
        return false;
      }
      const problems = mapProblems(JSON.parse(fresh));
      return report({ errors: problems }, 'factory/map/map.json is up to date.');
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
    usageError('usage: factory map build | check | cochange');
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
    return true;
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
    process.exitCode = ok ? 0 : 1;
  } else {
    process.exitCode = 0;
  }
} catch (err) {
  const lines = String(err?.message ?? err).split('\n');
  console.log(`error:   ${lines[0]}`);
  for (const line of lines.slice(1)) console.log(`         ${line}`);
  process.exitCode = 1;
}
