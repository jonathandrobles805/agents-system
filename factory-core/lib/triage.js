// `factory triage <goal.md>`: Step 2 of docs/plans/factory-triage-plan.md. A
// script, not an agent: the lane follows from the goal's fields and one
// `factory impact` on the goal's own impact targets, so the same goal always
// gets the same lane.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { riskRulesFor } from './cards.js';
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
// A new entry point (Implementation rows, added Contract names) that is reached without login: a token, a signed or magic link, public, a webhook.
const ENTRY = /route|endpoint|url|link|page|webhook/i;
const NO_LOGIN = /\b(?:no login|without (?:a )?(?:login|logging in|signing in|an account)|unauthenticated|anonymous|tokens?|signed|one-time|magic links?|public|webhooks?)\b/i;
// A card rule a person accepted, or one init proposed from what the file does, means the file itself defines or enforces the tag.
// Code that reads a secret, by content not path: a private key, a key file, a vault read.
const SECRET_READ = /private[_-]?key|BEGIN [A-Z ]*PRIVATE KEY|\bid_(?:rsa|ed25519|ecdsa)\b|\.(?:pem|p12|pfx)\b|\bvault[_-]?(?:key|token|secret)|\bvault\.(?:read|get|kv)/i;
// A Contract row's type or name that other code or clients call: a public contract.
const PUBLIC = /\b(?:route|endpoint|api|event|webhook|topic|queue|graphql|rpc|procedure|message)s?\b|^`?(?:GET|POST|PUT|PATCH|DELETE)\s/i;
const ENFORCES = (r) => r.status !== 'proposed' || /defines or enforces|declares/i.test(r.evidence ?? '');
export const PATH = /[\w@.-]+(?:\/[\w@.[\]-]+)+\.\w+/g;
// A field's text without its [verified: …] or [decided: …] tag and what follows it.
export const untagged = (t) => t.split(/\s\[(?:verified|decided|proposed|open|accepted):/)[0];

/** The lane for a goal ({ changeType, compatibility, contractChanged, files, sections: what it touches, rowTags: [{ tag, reason }] the goal's rows add, notes: reasons about card tags }) and its impact answer. `prev`: an earlier lane, never lowered. */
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
      [Boolean(goal.migration), `Compatibility declares a schema migration: ${goal.migration}`],
      [(goal.declaredContracts ?? []).length > 0, `the Contract table declares a new or changed contract: ${(goal.declaredContracts ?? []).join(', ')}`],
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
  reasons.push(...(goal.notes ?? []));
  if (r.status === 'unknown' && lane < 2) {
    lane = 2;
    reasons.push('impact is unknown: lane 2 or higher');
  }
  for (const x of rowTags) reasons.push(x.reason);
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
  // A decided Migration row that is not "none" declares a schema migration.
  const migration = (sections.get('Compatibility')?.fields ?? []).map((f) => /^Migration:\s*(.*)$/i.exec(untagged(f.text))?.[1].trim()).find((v) => v && !NO_CHANGE.test(v) && !/^no\b/i.test(v)) ?? null;
  return { sections, lines, fields, targets, named, breaking, contractChanged, migration };
}

/** Triage of the goal file at `goalPath`; `prevPath`: an earlier triage.json; `r`: the impact of its targets, when already run. Throws on anything it cannot read. */
export function triage(root, goalPath, prevPath = null, r = null) {
  const { sections, fields, targets, named, breaking, contractChanged, migration } = readGoal(root, goalPath);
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
  // The sections the Domain field names count too, when sections.json has them.
  const domain = (value(/^Domain:\s*(.+)$/i) ?? '').split(/[,;/]|\band\b/).map((d) => untagged(` ${d}`).trim()).filter((d) => tree.nodes.has(d));
  const touched = [...new Set([...files.map((f) => classify(tree, f).section ?? '(no section)'), ...domain].filter((s) => !UNCOUNTED.some((u) => isWithin(s, u))))].sort();
  const all = (sections.get('Security and privacy')?.fields ?? []).map((f) => {
    const t = untagged(f.text);
    const v = t.includes(':') ? t.slice(t.indexOf(':') + 1).trim() : t;
    const verified = f.tags[0]?.kind === 'verified';
    return { key: t.split(':')[0].trim(), v, verified, kept: NO_CHANGE.test(v) || (verified && KEPT.test(v)) };
  });
  const names = (x, re) => re.test(`${x.key} ${x.v}`);
  const rows = all.filter((x) => !x.kept);
  // The first row that names each tag, in ROW_TAGS order.
  const rowTags = Object.entries(ROW_TAGS).map(([tag, re]) => [tag, rows.find((x) => names(x, re))?.key]).filter(([, row]) => row)
    .map(([tag, row]) => ({ tag, reason: `Security and privacy names a${tag === 'auth' ? 'n' : ''} ${tag} change: ${row}` }));
  const secretFile = files.find((f) => { try { return SECRET_READ.test(readFileSync(join(root, f), 'utf8')); } catch { return false; } });
  if (secretFile) rowTags.push({ tag: 'secrets', reason: `${secretFile} reads a secret (private key, key file or vault)` });
  const impl = fields.filter((f) => /^Implementation:/i.test(f.text)).map((f) => untagged(f.text).replace(/^Implementation:\s*/i, ''));
  const added = (sections.get('Contract')?.fields ?? []).filter((f) => /^add/i.test(f.cells?.change ?? '')).map((f) => f.cells.name.replace(/`/g, ''));
  const open = [...rows.map((x) => x.key === x.v ? x.v : `${x.key}: ${x.v}`), ...impl].find((t) => NO_LOGIN.test(t));
  if (open && [...impl, ...added].some((t) => ENTRY.test(t))) rowTags.push({ tag: 'auth', reason: `the goal adds an entry point reached without login: ${open}` });
  // A card tag counts on the files the change touches. A verified "not touched" row overrides it there, unless the file itself defines or enforces the tag: then the row looks wrong, and the conflict is reported.
  const clearedBy = (tag) => all.find((x) => x.kept && x.verified && (x.key.toLowerCase() === tag || (ROW_TAGS[tag] && names(x, ROW_TAGS[tag]))))?.key;
  const impacted = r ?? impact(root, targets);
  const notes = [];
  const kept = Object.entries(impacted.risk_tags).filter(([tag, fs]) => {
    const on = fs.filter((f) => files.includes(f));
    const row = clearedBy(tag);
    if (!on.length) {
      notes.push(`card risk tag ${tag} only on files the change does not touch: not counted`);
      return false;
    }
    if (!row) return true;
    const enforcing = on.filter((f) => riskRulesFor(root, tree, classify(tree, f).section, f).some((x) => x.tags.includes(tag) && ENFORCES(x)));
    notes.push(enforcing.length
      ? `Security and privacy row "${row}" says ${tag} is not touched, but ${enforcing.join(', ')} defines or enforces it (card rule, not a proposed guess): ${tag} kept; check that row`
      : `card risk tag ${tag} on ${on.join(', ')}: overridden by the verified Security and privacy row "${row}"`);
    return enforcing.length > 0;
  });
  // Contract rows that add, remove or rename a public contract (a route, event, API…), not an internal function.
  const declaredContracts = (sections.get('Contract')?.fields ?? []).filter((f) => /^(?:add|remove)|→/i.test(f.cells?.change ?? '') && PUBLIC.test(`${f.cells?.type ?? ''} ${f.cells?.name ?? ''}`)).map((f) => (f.cells?.name ?? '').replace(/`/g, ''));
  const goal = { declaredContracts, changeType: value(/^Change type:\s*(\w+)/i), compatibility: breaking ? 'breaking' : 'additive', contractChanged, migration, files, sections: touched, rowTags, notes };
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
