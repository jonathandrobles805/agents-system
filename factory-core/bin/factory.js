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

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { findRoot, readJson } from '../lib/repo.js';
import { checkSections } from '../lib/sections.js';
import { checkCards } from '../lib/cards.js';
import { buildMap, mapFile, mapProblems, serialize } from '../lib/map/build.js';
import { buildCochange } from '../lib/map/cochange.js';
import { formatImpact, impact } from '../lib/impact.js';
import { checkDiff } from '../lib/scope.js';
import { configPath } from '../lib/repo.js';
import { readFileSync, existsSync } from 'node:fs';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
};
const root = findRoot(opt('--repo') || process.cwd());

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
        console.log('error:   build the map first: factory map build');
        return false;
      }
      const c = buildCochange(root, map.nodes);
      writeJson(configPath(root, 'map', 'cochange.json'), JSON.stringify(c, null, 2) + '\n');
      console.log(`Wrote factory/map/cochange.json: ${c.pairs.length} pair(s) of files that change together.`);
      return true;
    }
    console.log('usage: factory map build | check | cochange');
    return false;
  },

  impact() {
    const targets = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] || '').startsWith('--'));
    if (!targets.length) {
      console.log('usage: factory impact <file | route:/path | env:NAME | table:name | event:topic> ... [--depth N] [--json]');
      return false;
    }
    const r = impact(root, targets, { depth: Number(opt('--depth') || 2) });
    console.log(flag('--json') ? JSON.stringify(r, null, 2) : formatImpact(r));
    return true;
  },

  'scope-check'() {
    const base = opt('--base');
    if (!base) {
      console.log('usage: factory scope-check --base <git ref>');
      return false;
    }
    const r = checkDiff(root, base);
    console.log(`Changed: ${r.changed.length} file(s). Sections touched: ${r.sections.join(', ') || 'none'}.`);
    const errors = [
      ...r.outside.map((f) => `${f} changed but is not in the job's plan (.factory/scope.json)`),
      ...r.unmapped.map((f) => `${f} belongs to no section`),
    ];
    if (!r.hasJob) console.log('note: no .factory/scope.json, so only the section check ran.');
    return report({ errors }, 'Every changed file is in scope.');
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

const cmd = commands[argv[0]];
if (!cmd) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).slice(1).map((l) => l.slice(3)).join('\n'));
  process.exit(argv[0] ? 1 : 0);
}
try {
  const ok = await cmd();
  process.exit(ok ? 0 : 1);
} catch (err) {
  console.log(`error:   ${err.message}`);
  process.exit(1);
}
