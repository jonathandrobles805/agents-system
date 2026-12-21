// gaps_data.js: the Gap Hunter data layer — rounds, decisions, accepted findings, the estimate and its checks.
//
// This module is a leaf: it imports none of the skill's scripts that import it. verify_claims.js needs
// acceptedFindings to make every accepted finding a claim, and gaps.js needs verify_claims.js for the claims
// list a Hunter starts from. When both lived in gaps.js the two imports formed a circle, and running
// `node gaps.js list` deadlocked on the top-level await (exit 13, "unsettled top-level await"). Keeping the
// data layer here means no script ever imports a script that imports it back.

import fs from 'node:fs';
import path from 'node:path';
import { quotedWordProblems } from './scope.js';

// Three rounds: the second catches what the first pair missed, the third checks that the second found nothing
// new and important. A fourth costs a Hunter and rarely finds anything a third did not.
export const MAX_ROUNDS = 3;
export const IMPORTANCE = ['high', 'medium', 'low'];
const FILE_RE = /^round-([1-9])-([A-Z])\.json$/;

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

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
  // With no shared finding the unfound count is n1*n2 — a number even one missed match would change sharply.
  // Presenting it as a plain point estimate was misleading (flaskbb scored run, bug 5), so the sentence says it.
  const tail = later ? `, and later rounds found ${later} more` : '';
  const sentence = m === 0
    ? `Two Gap Hunters working independently found ${n1} and ${n2} important gaps, none of them the same; with none shared the overlap estimate is fragile: it suggests about ${hidden} important problems are still unfound, but even one missed match would change it sharply${tail}.`
    : `Two Gap Hunters working independently found ${n1} and ${n2} important gaps, ${m} of them the same; by the overlap estimate, about ${hidden} important problems are still unfound${tail}.`;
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
      problems.push(...quotedWordProblems(`gaps/${r.file}: ${f.id}`, `${f.title}. ${f.what}`, f.evidence, ['no', 'none']));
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
    const entries = Array.isArray(verdicts[id]?.entries) ? verdicts[id].entries : verdicts[id] ? [verdicts[id]] : [];
    if (r.by === 'verifier' && !entries.some((e) => e.verdict === 'not_supported')) problems.push(`decisions.json: ${id} is rejected "by verifier", but the Verifier did not say not supported.`);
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
