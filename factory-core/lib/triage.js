// `factory triage <goal.md>`: Step 2 of docs/plans/factory-triage-plan.md. A
// script, not an agent: the lane follows from the goal's fields and one
// `factory impact` on the goal's own impact targets, so the same goal always
// gets the same lane.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { impact } from './impact.js';
import { classify, isWithin, loadSections } from './sections.js';
import { parse } from './intake/check.js';

const NAMES = ['Trivial', 'Local', 'Cross-section', 'Structural'];
// What each lane runs, from "Software factory: how it works", Step 2.
const RUNS = [
  ['one specialist', 'gate', 'automated checks'],
  ['short plan', 'one specialist', 'gate', 'one reviewer'],
  ['plan and frozen contract', 'research', 'specialists in order', 'gate', 'routed reviewers'],
  ['research comparing options', 'architecture decision', 'full plan', 'specialists', 'gate', 'full review'],
];
const DEFAULT_REVIEWERS = { auth: 'security', payments: 'security', secrets: 'security', migrations: 'data' };
// Tests and docs go with the code they cover: never a section of their own in the count.
const UNCOUNTED = ['quality', 'knowledge'];
// A repo path a field names: `src/a.ts`, src/a.ts:12 (the line is dropped).
// A Security and privacy row about who may do what or personal data (auth), what a customer pays for (payments), or a change to stored data (migrations).
const ROW_TAGS = {
  auth: /\b(?:auth|authentication|authori[sz]ation|permissions?|sessions?|roles?|rbac|login|logout|passwords?|pii|personal data)\b/i,
  payments: /\b(?:payments?|billing|plans?|entitlements?|subscriptions?|paywall|pricing|stripe)\b/i,
  migrations: /\b(?:migrations?|backfill(?:ed|s)?)\b/i,
};
// The row's verdict, not its keywords: a value that says the behaviour is not touched adds no tag.
const NO_CHANGE = /^(?:none|no change|unchanged|not changed)\b|\b(?:not (?:touched|changed|affected)|untouched|unchanged|touches no|no risk tag|leaves (?:\w+ ){0,3}alone)\b/i;
// A [verified] row is a fact read in the code (zi-start: "the code shows the change does not touch it"), so "still" or "stays" is a verdict there too; in a decided row it may describe the change.
const KEPT = /\b(?:still|stays?|remains?)\b/i;
export const PATH = /[\w@.-]+(?:\/[\w@.[\]-]+)+\.\w+/g;
// A field's text without its [verified: …] or [decided: …] tag and what follows it.
export const untagged = (t) => t.split(/\s\[(?:verified|decided|proposed|open|accepted):/)[0];

/** The lane for a goal ({ changeType, compatibility, contractChanged, files, sections: what it touches, rowTags: [{ tag, row }] from Security and privacy }) and its impact answer. `prev`: an earlier lane, never lowered. */
export function decide(goal, r, reviewers, prev = null) {
  // A contract is crossed only when the goal changes it: a target that merely lives in a contract file keeps its promise.
  const changes = goal.contractChanged || goal.compatibility === 'breaking';
  const crossed = new Set(changes ? r.contracts.filter((c) => c.consumed_by_sections.length).map((c) => c.contract) : []);
  const n = goal.sections.length;
  // Intake already asked whether the change touches auth or payments: its answer is risk evidence too.
  const rowTags = goal.rowTags ?? [];
  const tags = [...new Set([...Object.keys(r.risk_tags), ...rowTags.map((x) => x.tag)])].sort();
  // The table: the first row with a condition that holds; each condition that holds is a reason.
  const rows = [
    [3, [
      [goal.changeType === 'migration', 'change type is migration'],
      [crossed.size >= 2, `${crossed.size} contracts crossed`],
      [r.outside_consumers.length > 0, `${r.outside_consumers.length} outside consumer(s) affected`],
      [n >= 3, `${n} sections touched`],
    ]],
    [2, [
      [crossed.size === 1, `contract ${[...crossed][0]} crossed`],
      [goal.compatibility === 'breaking', 'compatibility is breaking: a contract changes'],
      [n === 2, '2 sections touched'],
      [tags.length > 0, `risk tag(s): ${tags.join(', ')}`],
    ]],
    [0, [[goal.files.length === 1 && n <= 1 && !r.contracts.length, 'one file, one section, no contract, no risk tag']]],
  ];
  let lane = 1;
  let reasons = [`${goal.files.length} file(s) in ${goal.sections.join(', ') || 'no counted section'}${r.contracts.length ? `, a contract ${changes ? 'no other section consumes' : 'it does not change'}` : ''}`];
  for (const [l, conds] of rows) {
    const fired = conds.filter(([holds]) => holds).map(([, why]) => why);
    if (fired.length) {
      [lane, reasons] = [l, fired];
      break;
    }
  }
  // Applied after the table, in the plan's order.
  // Partial is normal on a real repo: it only stops a change from being trivial, so a reviewer always sees it.
  if (r.status === 'partial' && lane === 0) {
    lane = 1;
    reasons.push('impact is partial: not trivial');
  }
  // A file no section owns has no card and no risk rules: nothing says it is safe.
  if (goal.sections.includes('(no section)') && lane < 2) {
    lane = 2;
    reasons.push('a file no section owns: lane 2 or higher');
  }
  for (const tag of goal.untouchedTags ?? []) reasons.push(`card risk tag ${tag} only on files the change does not touch: not counted`);
  if (r.status === 'unknown' && lane < 2) {
    lane = 2;
    reasons.push('impact is unknown: lane 2 or higher');
  }
  for (const x of rowTags) reasons.push(`Security and privacy names a${x.tag === 'auth' ? 'n' : ''} ${x.tag} change: ${x.row}`);
  const forced = tags.map((tag) => ({ tag, reviewer: reviewers[tag] ?? null }));
  for (const f of forced) reasons.push(`risk tag ${f.tag}: lane 2 or higher${f.reviewer ? `, reviewer ${f.reviewer}` : ' (no reviewer in risk_reviewers)'}`);
  if (prev !== null && prev > lane) {
    lane = prev;
    reasons.push(`previous triage was lane ${prev}: never downgraded`);
  }
  return { lane, lane_name: NAMES[lane], reasons, runs: RUNS[lane], reviewers: { routed: goal.sections, forced_by_risk: forced }, impact_status: r.status };
}

/** The goal's sections and lines, its impact targets, whether it is breaking, and the repo paths its Contract and Implementation rows name. */
export function readGoal(root, goalPath) {
  const { sections, lines } = parse(readFileSync(goalPath, 'utf8'));
  const fields = [...sections.values()].flatMap((s) => s.fields);
  const targets = [...new Set(fields.flatMap((f) => f.tags)
    .filter((t) => t.kind === 'verified' && /^factory\s+impact\s/.test(t.value))
    .flatMap((t) => t.value.split(/\s+/).slice(2).filter((w) => !w.startsWith('-'))))].sort();
  if (!targets.length) throw new Error(`${goalPath} has no [verified: factory impact …] tag to take targets from`);
  const named = [...new Set([...(sections.get('Contract')?.fields ?? []), ...fields.filter((f) => /^Implementation:/i.test(f.text))].flatMap((f) => f.text.match(PATH) ?? []).filter((p) => existsSync(join(root, p))))].sort();
  // Only the Compatibility field's own value says breaking; "not breaking" or "Breaking: no" does not.
  const breaking = (sections.get('Compatibility')?.fields ?? []).some((f) => /^(?:Class:\s*breaking|Breaking:\s*(?:yes|accepted|true))\b/i.test(f.text));
  // A Contract row that adds, removes or renames changes the contract's surface; `change` keeps the shape (a retype only when breaking, as locate reads it).
  const contractChanged = (sections.get('Contract')?.fields ?? []).some((f) => /^(?:add|remove)|→/i.test(f.cells?.change ?? ''));
  return { sections, lines, fields, targets, named, breaking, contractChanged };
}

/** Triage of the goal file at `goalPath`; `prevPath`: an earlier triage.json; `r`: the impact of its targets, when already run; `also`: locate's Should change files. Throws on anything it cannot read. */
export function triage(root, goalPath, prevPath = null, r = null, also = []) {
  const { sections, fields, targets, named, breaking, contractChanged } = readGoal(root, goalPath);
  const value = (re) => fields.map((f) => re.exec(f.text)?.[1].toLowerCase()).find(Boolean) ?? null;
  let prev = null;
  if (prevPath) {
    try {
      prev = JSON.parse(readFileSync(prevPath, 'utf8')).lane;
    } catch (e) {
      throw new Error(`--prev ${prevPath} cannot be read: ${e.message}`);
    }
    if (![0, 1, 2, 3].includes(prev)) throw new Error(`--prev ${prevPath} holds no lane 0-3`);
  }
  const tree = loadSections(root);
  const files = [...new Set([...targets, ...named])].sort();
  // A file no section owns is reported as "(no section)", never dropped from the count.
  const touched = [...new Set(files.map((f) => classify(tree, f).section ?? '(no section)').filter((s) => !UNCOUNTED.some((u) => isWithin(s, u))))].sort();
  const all = (sections.get('Security and privacy')?.fields ?? []).map((f) => {
    const t = untagged(f.text);
    const v = t.includes(':') ? t.slice(t.indexOf(':') + 1).trim() : t;
    const verified = f.tags[0]?.kind === 'verified';
    return { key: t.split(':')[0].trim(), v, verified, kept: NO_CHANGE.test(v) || (verified && KEPT.test(v)) };
  });
  const names = (x, re) => re.test(`${x.key} ${x.v}`);
  const rows = all.filter((x) => !x.kept);
  // The first row that names each tag, in ROW_TAGS order.
  const rowTags = Object.entries(ROW_TAGS).map(([tag, re]) => ({ tag, row: rows.find((x) => names(x, re))?.key })).filter((x) => x.row);
  // A card tag counts on what the change touches: a target or a file the goal names always, a Should change file unless a verified row says the tag's behaviour is not touched.
  const cleared = (tag) => all.some((x) => x.kept && x.verified && (x.key.toLowerCase() === tag || (ROW_TAGS[tag] && names(x, ROW_TAGS[tag]))));
  const impacted = r ?? impact(root, targets);
  const kept = Object.entries(impacted.risk_tags).filter(([tag, fs]) => fs.some((f) => files.includes(f) || (also.includes(f) && !cleared(tag))));
  const untouchedTags = Object.keys(impacted.risk_tags).filter((tag) => !kept.some(([k]) => k === tag));
  const goal = { changeType: value(/^Change type:\s*(\w+)/i), compatibility: breaking ? 'breaking' : 'additive', contractChanged, files, sections: touched, rowTags, untouchedTags };
  return decide(goal, { ...impacted, risk_tags: Object.fromEntries(kept) }, { ...DEFAULT_REVIEWERS, ...tree.riskReviewers }, prev);
}

export function formatTriage(t) {
  const reviewers = t.reviewers.forced_by_risk.map((f) => `${f.reviewer ?? 'none'} (${f.tag})`);
  return [
    `Lane ${t.lane} · ${t.lane_name} (impact ${t.impact_status})`,
    ...t.reasons.map((x) => `  because ${x}`),
    `Runs: ${t.runs.join(', ')}`,
    `Reviewers: sections ${t.reviewers.routed.join(', ') || 'none'}; risk ${reviewers.join(', ') || 'none'}`,
  ].join('\n');
}
