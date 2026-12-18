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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Three rounds: the second catches what the first pair missed, the third checks that the second found nothing
// new and important. A fourth costs a Hunter and rarely finds anything a third did not.
export const MAX_ROUNDS = 3;
export const IMPORTANCE = ['high', 'medium', 'low'];
const FILE_RE = /^round-([1-9])-([A-Z])\.json$/;

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export const gapsDir = (project) => path.join(project, 'architecture', 'data', 'gaps');

// Every Hunter file, sorted by round and then by letter.
export function loadRounds(project) {
  const dir = gapsDir(project);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => FILE_RE.test(f)).sort().map((f) => {
    const [, round, hunter] = f.match(FILE_RE);
    return { file: f, round: Number(round), hunter, content: readJson(path.join(dir, f)) };
  });
}

export function loadDecisions(project) {
  return readJson(path.join(gapsDir(project), 'decisions.json')) ?? { matches: [], rejected: {} };
}

// Findings that are still claims: every finding the decisions do not reject.
export function acceptedFindings(project) {
  const rejected = loadDecisions(project).rejected ?? {};
  return loadRounds(project).flatMap((r) => (r.content?.findings ?? []).filter((f) => !rejected[f.id]).map((f) => ({ ...f, round: r.round, hunter: r.hunter })));
}

const important = (f) => f.importance === 'high' || f.importance === 'medium';

// Chapman's form of the Lincoln-Petersen estimate, from round 1's two independent Hunters. It counts only high and
// medium findings, because low ones are matters of taste and two Hunters rarely agree on them. It assumes each
// important problem was equally easy to find; hard-to-find problems make the true number higher, so it is a floor.
export function estimate(project) {
  const accepted = acceptedFindings(project).filter((f) => f.round === 1 && important(f));
  const a = accepted.filter((f) => f.hunter === 'A');
  const b = accepted.filter((f) => f.hunter === 'B');
  const ids = new Set(accepted.map((f) => f.id));
  const pairs = (loadDecisions(project).matches ?? []).filter((m) => ids.has(m.a) && ids.has(m.b));
  const m = new Set(pairs.map((x) => x.a)).size;
  const n1 = a.length;
  const n2 = b.length;
  const total = ((n1 + 1) * (n2 + 1)) / (m + 1) - 1;
  const found = n1 + n2 - m;
  const hidden = Math.max(0, Math.round(total - found));
  const later = acceptedFindings(project).filter((f) => f.round > 1 && important(f)).length;
  const sentence = `Two Gap Hunters working independently found ${n1} and ${n2} important gaps, ${m} of them the same; by the overlap estimate, about ${hidden} important problems are still unfound${later ? `, and later rounds found ${later} more` : ''}.`;
  return { n1, n2, m, total: Number(total.toFixed(1)), found, hidden, later, sentence };
}

// ---------- the check for step 1.8b ----------

export async function gapProblems(project, { verificationProblems } = {}) {
  const problems = [];
  const rounds = loadRounds(project);
  const decisions = loadDecisions(project);
  const byRound = new Map();
  for (const r of rounds) {
    if (!byRound.has(r.round)) byRound.set(r.round, []);
    byRound.get(r.round).push(r);
  }
  if (!rounds.some((r) => r.file === 'round-1-A.json') || !rounds.some((r) => r.file === 'round-1-B.json')) {
    return ['Round 1 needs two independent Gap Hunters: architecture/data/gaps/round-1-A.json and round-1-B.json.'];
  }
  const ids = new Set();
  for (const r of rounds) {
    if (!r.content || !Array.isArray(r.content.findings)) {
      problems.push(`gaps/${r.file}: must hold a "findings" list (empty if the Hunter found nothing).`);
      continue;
    }
    if (r.round > 1 && r.hunter !== 'A') problems.push(`gaps/${r.file}: rounds after the first have one Hunter, named A.`);
    for (const f of r.content.findings) {
      const want = new RegExp(`^GAP-${r.round}${r.hunter}-[0-9]+$`);
      if (!want.test(f.id ?? '')) problems.push(`gaps/${r.file}: "${f.id}" should look like GAP-${r.round}${r.hunter}-1.`);
      if (ids.has(f.id)) problems.push(`gaps/${r.file}: ${f.id} is used twice.`);
      ids.add(f.id);
      if (!IMPORTANCE.includes(f.importance)) problems.push(`gaps/${r.file}: ${f.id} importance must be high, medium or low.`);
      if (!String(f.title ?? '').trim() || !String(f.what ?? '').trim()) problems.push(`gaps/${r.file}: ${f.id} needs a title and a "what".`);
      if (!(f.evidence ?? []).some((e) => e.type === 'code')) problems.push(`gaps/${r.file}: ${f.id} has no file and line as proof.`);
    }
  }
  const last = Math.max(...byRound.keys());
  for (let n = 1; n <= last; n += 1) if (!byRound.has(n)) problems.push(`Round ${n} is missing, but round ${last} exists.`);
  if (last > MAX_ROUNDS) problems.push(`There are ${last} rounds; at most ${MAX_ROUNDS}.`);

  // Every rejection says why; a rejection by the Verifier must match a recorded "not supported" verdict.
  const verdicts = readJson(path.join(project, 'architecture', 'data', 'verification.json'))?.verdicts ?? {};
  for (const [id, r] of Object.entries(decisions.rejected ?? {})) {
    if (!ids.has(id)) problems.push(`decisions.json: rejects ${id}, which no Hunter reported.`);
    if (!String(r.why ?? '').trim()) problems.push(`decisions.json: the rejection of ${id} has no reason.`);
    if (r.by === 'verifier' && verdicts[id]?.verdict !== 'not_supported') problems.push(`decisions.json: ${id} is rejected "by verifier", but the Verifier did not say not supported.`);
    if (r.by === 'already_covered' && !String(r.covered_by ?? '').trim()) problems.push(`decisions.json: ${id} is "already covered", but covered_by names no claim.`);
    if (!['verifier', 'already_covered'].includes(r.by)) problems.push(`decisions.json: ${id} must be rejected by "verifier" or "already_covered".`);
  }
  for (const m of decisions.matches ?? []) {
    if (!/^GAP-1A-/.test(m.a ?? '') || !/^GAP-1B-/.test(m.b ?? '')) problems.push(`decisions.json: a match pairs a round 1 Hunter A finding with a Hunter B one, not ${m.a} and ${m.b}.`);
    if (!String(m.why ?? '').trim()) problems.push(`decisions.json: the match ${m.a} = ${m.b} has no reason.`);
  }

  // Each accepted finding must be judged "supported" before the next round can be decided.
  if (verificationProblems) {
    const accepted = new Set(acceptedFindings(project).map((f) => f.id));
    problems.push(...verificationProblems(project).filter((x) => accepted.has(x.split(':')[0])));
  }
  if (problems.length) return problems;

  const highIn = (n) => acceptedFindings(project).filter((f) => f.round === n && f.importance === 'high');
  if (highIn(last).length && last < MAX_ROUNDS) {
    problems.push(`Round ${last} found ${highIn(last).length} high-importance gaps (${highIn(last).map((f) => f.id).join(', ')}). Run gaps.js list, then round ${last + 1} with one new Gap Hunter.`);
  }
  return problems;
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
