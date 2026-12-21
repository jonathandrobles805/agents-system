#!/usr/bin/env node
// gaps.js: the Gap Hunter step (1.8b). Fresh agents look only for important things the claims miss.
//
//   node gaps.js list        write architecture/data/gaps/claims-list.md, the claims a Gap Hunter starts from
//   node gaps.js status      the rounds so far, each finding's state, and what must happen next
//   node gaps.js estimate    the overlap estimate of important problems still unfound
//
// Every command takes --project DIR (default: the current folder).
//
// Files, all in architecture/data/gaps/:
//   round-1-A.json, round-1-B.json   two Hunters that work independently (they must not see each other's file)
//   round-2-A.json, round-3-A.json   one new Hunter per later round
//   decisions.json                   { "matches": [{ "a": GAP id from 1-A, "b": GAP id from 1-B, "why": text }],
//                                      "rejected": { GAP id: { "by": "verifier" | "already_covered", "why": text, "covered_by": claim id } } }
//
// A finding that is not rejected is a claim: the Verifier judges it like any other (verify_claims.js).
//
// The data layer lives in gaps_data.js, a leaf module, because verify_claims.js needs acceptedFindings while
// this script needs verify_claims.js — the two importing each other deadlocked every CLI run of list/status.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_ROUNDS, IMPORTANCE, gapsDir, loadRounds, loadDecisions, acceptedFindings, estimate, gapProblems } from './gaps_data.js';

// Re-exported so existing users of gaps.js (runner.js, render.js, the regression suite) need no change.
export { MAX_ROUNDS, IMPORTANCE, gapsDir, loadRounds, loadDecisions, acceptedFindings, estimate, gapProblems };

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// ---------- the list a Hunter starts from ----------

async function list(project) {
  const { collectClaims } = await import('./verify_claims.js');
  const claims = collectClaims(project).filter((c) => c.id !== 'SUMMARY');
  const rounds = loadRounds(project);
  const next = rounds.length ? Math.max(...rounds.map((r) => r.round)) + 1 : 1;
  const lines = [
    `# What Phase 1 already says (${claims.length} claims, for Gap Hunter round ${next})`,
    '',
    'Each line is one claim already made about this project. Your job is to find what is missing, not to re-check these.',
    '',
  ];
  let kind = '';
  for (const c of claims.sort((x, y) => x.kind.localeCompare(y.kind))) {
    if (c.kind !== kind) {
      kind = c.kind;
      lines.push('', `## ${kind}`, '');
    }
    lines.push(`- ${c.id}: ${c.claim.replace(/\s+/g, ' ')}`);
  }
  writeText(path.join(gapsDir(project), 'claims-list.md'), `${lines.join('\n')}\n`);
  console.log(`claims-list.md written: ${claims.length} claims, for round ${next}.`);
  if (next > MAX_ROUNDS) console.log(`There are already ${MAX_ROUNDS} rounds; no more are run.`);
  else if (next === 1) console.log('Start two Gap Hunters now, independently: they write round-1-A.json and round-1-B.json.');
  else console.log(`Start one new Gap Hunter: it writes round-${next}-A.json.`);
  return 0;
}

async function status(project) {
  const decisions = loadDecisions(project);
  for (const r of loadRounds(project)) {
    console.log(`${r.file}: ${(r.content?.findings ?? []).length} findings`);
    for (const f of r.content?.findings ?? []) {
      const rej = decisions.rejected?.[f.id];
      console.log(`  ${f.id} [${f.importance}] ${rej ? `REJECTED (${rej.by})` : 'accepted'}  ${f.title}`);
    }
  }
  const { verificationProblems } = await import('./verify_claims.js');
  const problems = await gapProblems(project, { verificationProblems });
  problems.forEach((x) => console.log(`OPEN  ${x}`));
  if (!problems.length) console.log(`Done. ${estimate(project).sentence}`);
  return problems.length ? 1 : 0;
}

async function main(argv) {
  const [command] = argv;
  const i = argv.indexOf('--project');
  const project = path.resolve(i >= 0 ? argv[i + 1] : '.');
  if (command === 'list') return list(project);
  if (command === 'status') return status(project);
  if (command === 'estimate') {
    const e = estimate(project);
    console.log(JSON.stringify(e, null, 2));
    return 0;
  }
  console.log('Use: gaps.js list | status | estimate [--project DIR]');
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
