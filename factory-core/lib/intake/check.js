// `factory intake check <goal.md>`: the "clear enough" rules C1-C9 of
// docs/plans/factory-intake-plan.md over the goal file grammar (README, "The
// goal file"). A script, not an agent: it only re-runs read-only factory
// commands. Structure rules block; word lists only warn, because word lists
// alone are about half wrong (Smella P 0.48-0.59) while structure checks reach
// 0.89 (Paska, reimplemented here, not copied: it is GPLv3).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMap } from '../map/build.js';
import { loadSections } from '../sections.js';
import { escape } from '../mentions.js';
import { CONSUMERS_MAX, facts, named, unreadCounts } from './facts.js';

const CLI = fileURLToPath(new URL('../../bin/factory.js', import.meta.url));
// Section -> the rule a missing one breaks. The others may be absent.
const REQUIRED = { 'Change type and size': 'C8', Contract: 'C4', Consumers: 'C3', Compatibility: 'C4', 'Security and privacy': 'C5', 'Acceptance criteria': 'C6' };
const TAGGED = new Set([...Object.keys(REQUIRED), 'Data source', 'Glossary', 'Facts looked up', 'Decisions', 'Request']);
// The lists a [decided] tag cites (C9): a person's answer in this conversation, or the request's own words.
// The second group is the answer (D) or the quote (R).
const ENTRIES = { Decisions: ['D', /^D(\d+):\s*\S.*?\s(?:→|->)\s*(\S.*)$/, 'a Decisions entry is "D<n>: <question> → <answer>", with an answer'], Request: ['R', /^R(\d+):\s*"(.*\S.*)"$/, 'a Request entry is R<n>: "<the requester\'s words, quoted>"'] };
// An answer that declines its question settles nothing, unless the entry records the option the person delegated to.
const REFUSED = /not one of my decisions/i;
const DELEGATED = /\bso:\s*\S/;
// Values the agent estimates and the human reviews at approval: the only rows a [proposed] tag may hold.
const PROPOSABLE = /^(?:Change type|Size|One PR|Implementation):/;
// Rows an agent default ([assumed]) may never hold: they are not reversible after merge.
const NOT_ASSUMABLE = /^`?(?:auth|pii|secrets|tenant|Breaking|Migration)`?\s*:/i;
// Questions a request may ask (## Decisions entries): clear, then vague.
const BUDGET = { clear: 1, vague: 5 };
// An open point written as prose, which no tag marks: an agreed goal holds none.
const OPEN_TEXT = /\b(still open|open points?|TBD)\b/i;
const DECIDED = /^([^,]+),\s*\d{4}-\d{2}-\d{2}(?:,\s*([DR]\d+))?$/;
const CHANGE_TYPES = ['feature', 'fix', 'refactor', 'config', 'security', 'migration'];
// The commands C2 may re-run: they only read. Value: the flags each accepts.
const READ_ONLY = { impact: ['--json'], sections: [], cards: [], packs: ['--json'], 'map skips': ['--reason', '--json'], 'intake facts': ['--json', '--change'] };
// A tag's value may hold brackets of its own: file-based routes (`src/api/[id]/route.ts`).
const TAG = /\[(verified|decided|proposed|open|accepted|assumed):\s*((?:[^[\]]|\[[^[\]]*\])*)\]/g;
// A code span (CommonMark): n backticks, text that may hold shorter runs (``a `b` c``), n backticks.
const SPAN = '(?<!`)(`+)(?!`)(.+?)(?<!`)\\1(?!`)';
// A [verified] tag and the text it quotes.
const QUOTED = `\\[verified:\\s*(?:[^[\\]]|\\[[^[\\]]*\\])*\\]\\s*${SPAN}`;
export const ARROW = /→|->/;
export const MAP_ID = /^(route|env|table|event|key|consumer):/;
const ROUTE = /^(?:(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/|route:|event:)/;
// A Consumers row counting the consumers of a section that factory intake facts does not name, and the length past
// which a list is hard to read (a warning; twice that, an error).
const SUMMARY = /^section (.+): (\d+) more\b/;
// Rows a config or migration change must hold in Compatibility (the skill's checklist).
const ROLLOUT_ROWS = ['Rollout', 'Platforms', 'Cleanup'];
// A stored-schema change: whether old data and readers survive it is the owner's call, never bare "additive".
const SCHEMA = /\bmigrations?\b|\b(?:database|db|entity)\b[^.;]*\b(?:columns?|fields?)\b|\b(?:columns?|fields?)\b[^.;]*\b(?:database|db|entity)\b/i;

// ---- the criterion grammar (EARS, Mavin et al. 2009) and its word lists ----
const NUMBER_WORDS = 'zero|one|two|three|four|five|six|seven|eight|nine|ten|once|twice';
const LITERAL = new RegExp(`\`[^\`]+\`|"[^"]+"|“[^”]+”|\\d|\\b(?:null|none|true|false|undefined|empty|${NUMBER_WORDS})\\b`, 'i');
// An amount with its asset (INCOSE R6, R40): a ticker or base unit next to a number.
const AMOUNT = /(?:[$€£]\s?\d[\d.,]*|\d[\d.,]*\s*(?:ETH|BTC|USDC|USDT|DAI|DOT|KSM|TAO|SOL|MATIC|BNB|USD|EUR|GBP|JPY|wei|gwei|plancks?|lamports?|sats?|satoshis?)\b)/;
// A failure condition: what an "If … then" case is for.
const FAILURE = /\b(?:not|no|without|invalid|unknown|missing|fails?|failed|cannot|can't|malformed|unparseable|wrong|rejects?|refuses?|errors?)\b/i;
const WORDS = [
  ['vague word', 'INCOSE R7', /\b(some|several|about|approximately|relevant|sufficient|appropriate|adequate|efficient|effective|flexible|reasonable|normal|typical|timely|various|user-friendly|intuitive|seamless(?:ly)?|robust)\b/gi],
  ['escape clause', 'INCOSE R8', /\b(where possible|if possible|if necessary|as required|as appropriate|as applicable|as needed|if practical|to the extent possible)\b/gi],
  ['open-ended clause', 'INCOSE R9', /(including but not limited to|\betc\.|\band so on\b|\band\/or\b)/gi],
  ['filler', 'INCOSE R10', /\b(be able to|to allow|be capable of|provide for)\b/gi],
  ['option word', 'NASA ARM', /\b(may|optionally)\b/gi],
  ['absolute', 'INCOSE R26', /\b(always|never)\b/gi],
];
const VAGUE_VERB = /\bshall\s+(?:not\s+)?(process|perform|get|handle|manage|support)\b/i;
const NO_FIT = /\b(faster|slower|quicker|better|worse|cheaper|smoother|fast|slow|quick|secure|easy|scalable|responsive|performant|lightweight)\b/i;
const FIT = /\d+(?:\.\d+)?\s*(?:ms|s|sec|seconds?|minutes?|%|percent|p\d\d)\b/i;
const PRONOUN = /^(?:it|they|this|that|these|those|he|she|we)$/i;
const OUTSIDE = /\b(request|input|payload|webhook|message|submits?|sends?|uploads?|enters?|calls?|called)\b/i;

/**
 * One criterion's own problems, without the goal around it: EARS, one
 * "shall", a literal, amounts. `names` (contract row names) and `sectionIds`
 * add the trace rule; leave them out for a criterion read alone.
 */
export function criterionProblems(body, { names = null, sectionIds = [] } = {}) {
  const errors = [];
  const warnings = [];
  const accepted = [...body.matchAll(TAG)].some((m) => m[1] === 'accepted' && m[2].trim());
  const text = body.replace(new RegExp(QUOTED, 'g'), '').replace(TAG, '').trim();
  const part = (k) => new RegExp(`\\b${k}:\\s*(.+?)(?=\\s+(?:Expect|Covers):|$)`).exec(text)?.[1].replace(/\.$/, '').trim() ?? null;
  const expect = part('Expect');
  const covers = part('Covers');
  const sentence = text.split(/\s+(?:Expect|Covers):/)[0].trim();
  const shalls = sentence.match(/\bshall\b/gi)?.length ?? 0;
  const at = sentence.search(/\bshall\b/i);
  const pre = at < 0 ? sentence : sentence.slice(0, at).trim();
  const response = at < 0 ? '' : sentence.slice(at);
  const keyword = /^(while|when|where|if)\b/i.exec(pre)?.[1].toLowerCase() ?? null;
  const comma = pre.lastIndexOf(',');
  let subject = keyword ? (comma < 0 ? '' : pre.slice(comma + 1).trim()) : pre;
  const condition = keyword && comma >= 0 ? pre.slice(0, comma) : '';
  const err = (kind, message) => errors.push({ kind, message });
  if (!shalls) err('ears', 'does not match an EARS pattern (The/When/While/Where/If … then … <subject> shall <response>): it has no "shall"');
  else if (shalls > 1) err('ears', `has ${shalls} "shall": one criterion, one response`);
  else if (keyword && comma < 0) err('ears', `"${keyword[0].toUpperCase()}${keyword.slice(1)} <condition>" needs a comma before the subject`);
  else if (keyword === 'if' && !/^then\b/i.test(subject)) err('ears', '"If" needs ", then" before the subject');
  subject = subject.replace(/^then\s+/i, '');
  if (!errors.length && !subject) err('ears', 'has no subject before "shall"');
  if (shalls && !LITERAL.test(response.replace(/\bshall\b/gi, '')) && !(expect && LITERAL.test(expect))) err('literal', 'names no literal expected value after "shall" (a number, `code`, "text", null, true/false), nor an Expect: part');
  const amount = AMOUNT.exec(sentence);
  if (amount && !/\bdecimals?\b/i.test(text)) err('amount', `an amount (${amount[0]}) must name its asset and decimals`);
  if (names) {
    const named = (n) => new RegExp(`(?:^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(text);
    const unknown = (covers ?? '').split(',').map((c) => c.trim().replace(/^`|`$/g, '')).filter((c) => c && !names.includes(c) && !(c.startsWith('section:') && sectionIds.includes(c.slice(8))));
    for (const c of unknown) err('trace', `Covers names "${c}", which is neither a contract row nor a section id`);
    if (!unknown.length && !names.some(named) && !/\bsection:[\w-]+/.test(covers ?? '')) err('trace', 'names no contract row or section id (a contract name in the text, or Covers: `name`, section:<id>)');
  }
  if (!accepted) {
    for (const [what, src, re] of WORDS) for (const m of new Set([...sentence.matchAll(re)].map((x) => x[1].toLowerCase()))) warnings.push(`${what} "${m}" (${src}): fix it or mark the line [accepted: reason]`);
    const verb = VAGUE_VERB.exec(sentence);
    if (verb) warnings.push(`vague verb "${verb[1]}" after "shall" (Paska): say what it does`);
    const adj = NO_FIT.exec(sentence);
    if (adj && !FIT.test(sentence)) warnings.push(`"${adj[1]}" has no fit criterion (a baseline, a target with a unit, a percentile and the command that measures it) (Volere)`);
    if (PRONOUN.test(subject)) warnings.push(`the subject "${subject}" is a pronoun (INCOSE R24): name the thing`);
    if (/\bshall\s+(?:not\s+)?be\s+\w+ed\b/i.test(response)) warnings.push('passive response (INCOSE R2): say who acts');
    if (/\b(when|if|while|unless)\b/i.test(response)) warnings.push('a condition after the response (Paska): put it before the subject');
    if (/\bamounts?\b/i.test(sentence) && !amount) warnings.push('mentions an amount: name its asset and its decimals');
  }
  return { errors, warnings, keyword, condition, failure: keyword === 'if' || FAILURE.test(condition) };
}

// ---- the goal file ----
// The tagged sections, and the lines with comments blanked (not removed, so line numbers stay true).
// A section's "> " lines are its quote: in ## Request, the request as given.
export function parse(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, '')).split('\n');
  const sections = new Map();
  let cur = null;
  lines.forEach((raw, i) => {
    const h = /^##\s+(.+?)\s*$/.exec(raw);
    if (h) {
      cur = TAGGED.has(h[1]) ? { fields: [], header: null, quote: [] } : null;
      if (cur) sections.set(h[1], cur);
      return;
    }
    if (!cur) return;
    if (/^\s*>/.test(raw)) cur.quote.push(raw.replace(/^\s*>\s?/, ''));
    else if (/^\s*[-*]\s+/.test(raw)) cur.fields.push({ line: i + 1, text: raw.replace(/^\s*[-*]\s+/, '') });
    else if (/^\s*\|/.test(raw)) {
      const cells = raw.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      if (cells.every((c) => /^:?-+:?$/.test(c))) return;
      if (!cur.header) cur.header = cells.map((c) => c.toLowerCase());
      else cur.fields.push({ line: i + 1, text: raw.trim(), cells: Object.fromEntries(cur.header.map((k, n) => [k, cells[n] ?? ''])) });
    } else if (/^\s{2,}\S/.test(raw) && cur.fields.length && !cur.fields.at(-1).cells) cur.fields.at(-1).text += ' ' + raw.trim();
  });
  // A clear request may record that nothing was asked.
  if (sections.has('Decisions')) sections.get('Decisions').fields = sections.get('Decisions').fields.filter((f) => !/^none asked\b/i.test(f.text));
  for (const s of sections.values()) for (const f of s.fields) f.tags = [...f.text.matchAll(TAG)].map((m) => ({ kind: m[1], value: m[2].trim() }));
  return { sections, lines };
}

const tagOf = (f) => f.tags.find((t) => t.kind !== 'accepted') ?? null;
const unquote = (s) => s.trim().replace(/^`|`$/g, '');
const bare = (f) => f.text.replace(TAG, '').trim();
// The text a [verified: path:line] quotes: the code span right after the tag, a contract row's name, or the field's first code span.
const quoteOf = (f) => new RegExp(QUOTED).exec(f.text)?.[2].trim() ?? (f.cells ? unquote(f.cells.name ?? '') : new RegExp(SPAN).exec(bare(f))?.[2].trim()) ?? null;
const sorted = (a) => [...a].sort();
const inRepo = (path) => !!path && !isAbsolute(path) && !normalize(path).startsWith('..');
const linesOf = (abs) => {
  try {
    return readFileSync(abs, 'utf8').split('\n');
  } catch {
    return null;
  }
};
const list = (files, n = 20) => `${files.slice(0, n).join(', ')}${files.length > n ? `, and ${files.length - n} more` : ''}`;

/** Runs C1-C9 on a goal file's text in the repository at `root`. `cache` keeps factory answers across calls on one repository state. */
export function checkGoal(root, text, { cache = new Map() } = {}) {
  const out = { C1: [], C2: [], C3: [], C4: [], C5: [], C6: [], C7: [], C8: [], C9: [] };
  const warnings = [];
  const { sections, lines } = parse(text);
  const fields = (name) => sections.get(name)?.fields ?? [];
  for (const [name, rule] of Object.entries(REQUIRED)) if (!sections.has(name)) out[rule].push(`${rule}: the goal has no "## ${name}" section`);
  // Re-runs a factory command in `root`, in a child process: what the goal cites is what runs.
  const factory = (args) => {
    const key = args.join(' ');
    if (!cache.has(key)) cache.set(key, spawnSync(process.execPath, [CLI, '--repo', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }));
    return cache.get(key);
  };
  const impactOf = (targets) => {
    const r = factory(['impact', ...sorted(new Set(targets)), '--json']);
    try {
      const j = JSON.parse(r.stdout);
      return { ...j, linked: new Set(Object.values(j.impacted ?? {}).flat().map((e) => e.file)) };
    } catch {
      return { error: (r.stdout ?? '').trim().split('\n')[0] || `exit ${r.status}` };
    }
  };

  // C1: one tag per field, nothing open, tags well formed.
  for (const [name, s] of sections) {
    for (const f of s.fields) {
      const main = f.tags.filter((t) => t.kind !== 'accepted');
      const at = `C1 line ${f.line}`;
      if (main.length !== 1) out.C1.push(`${at}: needs exactly one tag ([verified: …], [decided: name, date, D<n>] or [open: …]); it has ${main.length || 'none'}`);
      for (const t of main) {
        if (t.kind === 'proposed' && !(name === 'Change type and size' && PROPOSABLE.test(bare(f)))) out.C1.push(`${at}: [proposed] is only for Change type, Size, One PR and Implementation; this field needs [verified], [decided] or [open]`);
        else if (t.kind === 'proposed' && !/^[^,]*\S[^,]*,\s*\S/.test(t.value)) out.C1.push(`${at}: [proposed: ${t.value}] needs who proposes it and why: [proposed: <who>, <why>]`);
        if (t.kind === 'assumed' && NOT_ASSUMABLE.test(bare(f))) out.C1.push(`${at}: [assumed] is not for auth, pii, secrets, tenant, Breaking or Migration rows: ask, and tag it [decided: name, date, D<n>]`);
        else if (t.kind === 'assumed' && !/^[^,]*\S[^,]*,\s*\S/.test(t.value)) out.C1.push(`${at}: [assumed: ${t.value}] needs the option and why: [assumed: <option>, <why>]`);
        if (t.kind === 'open') out.C1.push(`${at}: still open: ${t.value}`);
        if (t.kind === 'decided' && !DECIDED.test(t.value)) out.C1.push(`${at}: [decided: ${t.value}] needs a name and a date (YYYY-MM-DD)`);
        if (t.kind === 'verified' && !/^factory\s+\S/.test(t.value) && !/^[^\s:]+:\d+(-\d+)?$/.test(t.value)) out.C1.push(`${at}: [verified: ${t.value}] is neither path:line nor factory <command>`);
      }
      if (f.tags.some((t) => t.kind === 'accepted' && !t.value)) out.C1.push(`${at}: [accepted: …] needs a reason`);
      // The request and a logged question are quoted as given, and a verified quote is the code's own text: never edited.
      if (!ENTRIES[name] && /\{\{|\bTBD\b/.test(f.text.replace(new RegExp(QUOTED, 'g'), ''))) out.C1.push(`${at}: holds a placeholder (TBD or {{…}})`);
    }
  }

  // C2: path:line holds its quote; factory commands re-run and give the same answer.
  const consumerPath = (f) => /`([^`]+)`/.exec(bare(f))?.[1] ?? bare(f).split(/\s+/)[0];
  for (const [name, s] of sections) {
    for (const f of s.fields) {
      const t = tagOf(f);
      if (t?.kind !== 'verified') continue;
      const at = `C2 line ${f.line}`;
      const loc = /^([^\s:]+):(\d+)(?:-(\d+))?$/.exec(t.value);
      if (loc) {
        const [, path, a, b = a] = loc;
        const lines = inRepo(path) && existsSync(join(root, path)) ? linesOf(join(root, path)) : null;
        if (!inRepo(path)) out.C2.push(`${at}: ${path} is outside the repository`);
        else if (!existsSync(join(root, path))) out.C2.push(`${at}: ${path} does not exist`);
        else if (!lines) out.C2.push(`${at}: ${path} cannot be read`);
        else {
          const quote = quoteOf(f);
          if (Number(b) > lines.length || Number(a) < 1) out.C2.push(`${at}: ${path} has no line ${b}`);
          else if (!quote) out.C2.push(`${at}: [verified: ${t.value}] quotes nothing: put the text it shows in backticks after the tag`);
          else if (!lines.slice(a - 1, b).some((l) => l.includes(quote))) out.C2.push(`${at}: ${path}:${a === b ? a : `${a}-${b}`} does not hold \`${quote}\``);
        }
        continue;
      }
      const words = t.value.split(/\s+/).slice(1);
      const cmd = Object.keys(READ_ONLY).find((c) => words.slice(0, c.split(' ').length).join(' ') === c);
      const flags = words.filter((w) => w.startsWith('-'));
      if (!cmd || flags.some((x) => !READ_ONLY[cmd].includes(x))) {
        out.C2.push(`${at}: "${t.value}" is not a read-only factory command: only ${Object.keys(READ_ONLY).join(', ').replace(/, (?=[^,]+$)/, ' and ')} are re-run`);
        continue;
      }
      if (cmd === 'impact' && name === 'Consumers' && !/^Impact is\b/i.test(bare(f)) && !SUMMARY.test(bare(f))) {
        const j = impactOf(words.slice(1).filter((w) => !w.startsWith('-')));
        const path = consumerPath(f);
        if (j.error) out.C2.push(`${at}: "${t.value}" failed: ${j.error}`);
        else if (path === 'none' ? j.linked.size : !j.linked.has(path)) out.C2.push(`${at}: "${t.value}" ${path === 'none' ? `links ${j.linked.size} file(s), not none` : `does not list ${path}`}`);
        continue;
      }
      const r = factory(words);
      for (const [, v] of bare(f).matchAll(/`([^`]+)`/g)) if (!(r.stdout ?? '').includes(v)) out.C2.push(`${at}: "${t.value}" does not give \`${v}\``);
    }
  }

  // C3: every file impact links to the contract, or to a target a consumer row cites, is a consumer.
  // The contract is where its names are defined (factory intake facts), whatever the goal seeded impact with.
  const contract = fields('Contract').filter((f) => f.cells);
  const atLine = (f) => /^([^\s:]+):\d+/.exec(tagOf(f)?.kind === 'verified' ? tagOf(f).value : '')?.[1] ?? null;
  const contractFiles = contract.flatMap((f) => atLine(f) ?? []);
  const contractIds = contract.map((f) => unquote(f.cells.name ?? '')).filter((n) => MAP_ID.test(n));
  const existing = contract.filter((f) => f.cells.change !== 'add').map((f) => ({ f, name: unquote(f.cells.name ?? '').split(ARROW)[0].trim() })).filter((x) => x.name && !MAP_ID.test(x.name));
  const defined = [];
  if (existing.length) {
    try {
      const found = new Map(facts(root, existing.map((x) => x.name)).names.map((n) => [n.name, n]));
      // A row verified at a line says where its name lives; else every place facts finds it, so no consumer is dropped.
      for (const { f, name } of existing) {
        const n = found.get(name);
        const fix = 'tag its contract row [verified: path:line] where it is declared';
        if (n.status === 'matched') defined.push(n.matches[0].id);
        else if (atLine(f)) continue;
        else if (n.more) out.C3.push(`C3: \`${name}\` is declared in more than ${n.matches.length} places (factory intake facts): ${fix}`);
        else if (n.status === 'ambiguous') defined.push(...n.matches.map((m) => m.id));
        else warnings.push(`\`${name}\` is in neither the map nor the code (factory intake facts), so which file defines it is unknown: ${fix}`);
      }
    } catch (err) {
      out.C3.push(`C3: factory intake facts failed, so the files that define the contract are unknown (${err.message})`);
    }
  }
  const runs = [];
  if (contractFiles.length || contractIds.length || defined.length) runs.push(sorted(new Set([...contractFiles, ...contractIds, ...defined])));
  const impactTargets = (t) => {
    const words = t?.kind === 'verified' ? t.value.split(/\s+/) : [];
    return words[1] === 'impact' ? JSON.stringify(sorted(new Set(words.slice(2).filter((w) => !w.startsWith('-'))))) : null;
  };
  for (const t of fields('Consumers').map((f) => impactTargets(tagOf(f))).filter(Boolean)) runs.push(JSON.parse(t));
  // A run that counts consumers ("- section <id>: <n> more") may not drop a contract target: fewer targets hide consumers.
  const own = runs.length && (contractFiles.length || contractIds.length || defined.length) ? runs[0] : [];
  for (const r of new Set(fields('Consumers').filter((f) => SUMMARY.test(bare(f))).map((f) => impactTargets(tagOf(f))).filter(Boolean))) {
    const t = JSON.parse(r);
    const dropped = t.some((x) => own.includes(x)) ? own.filter((x) => !t.includes(x)) : [];
    if (dropped.length) out.C3.push(`C3: factory impact ${t.join(' ')} drops contract target${dropped.length > 1 ? 's' : ''} ${list(dropped)}: cite every target in one impact run`);
  }
  const listed = new Set(fields('Consumers').map(consumerPath));
  const reached = [];
  if (sections.has('Consumers') && !runs.length) out.C3.push('C3: nothing to run factory impact on: tag a contract row [verified: path:line], or a consumer [verified: factory impact <file>]');
  for (const targets of new Set(runs.map((r) => JSON.stringify(r)))) {
    const t = JSON.parse(targets);
    const j = impactOf(t);
    const cmd = `factory impact ${t.join(' ')}`;
    if (j.error) {
      out.C3.push(`C3: ${cmd} failed: ${j.error}`);
      continue;
    }
    reached.push({ j, targets: t });
    const counted = new Set();
    const name = named(t, j);
    for (const f of fields('Consumers').filter((x) => SUMMARY.test(bare(x)) && impactTargets(tagOf(x)) === targets)) {
      const [, sec, n] = SUMMARY.exec(bare(f));
      const rest = (j.impacted?.[sec] ?? []).filter((e) => !name(e) && !listed.has(e.file)).map((e) => e.file);
      if (rest.length !== Number(n)) out.C3.push(`C3: "- section ${sec}: ${n} more" [verified: ${cmd}]: impact leaves ${rest.length} file(s) to count in section ${sec}`);
      for (const x of rest) counted.add(x);
    }
    const missing = sorted([...j.linked].filter((f) => !listed.has(f) && !counted.has(f) && !t.includes(f)));
    if (missing.length) out.C3.push(`C3: ${cmd} links ${missing.length} file${missing.length > 1 ? 's' : ''} the Consumers do not list: ${list(missing)}`);
    if (j.status === 'complete') continue;
    // A partial answer is settled by a person's decision, or as a fact: impact's own answer, naming all it could not read.
    const rows = fields('Consumers').filter((f) => new RegExp(`^Impact is ${j.status}\\b`, 'i').test(bare(f)));
    const shown = rows.filter((f) => impactTargets(tagOf(f)) === targets);
    if (rows.some((f) => tagOf(f)?.kind === 'decided')) continue;
    if (!shown.length) {
      out.C3.push(`C3: ${cmd} is ${j.status}: add "- Impact is ${j.status}: <what was confirmed> [decided: name, date, D<n>]", or "- Impact is ${j.status}: <each item it could not read> [verified: ${cmd}]", to Consumers`);
      continue;
    }
    const u = j.unknown;
    // Each kind may be counted instead ("<reason, kind or folder>: <n>", as factory intake facts prints a long list).
    const tallies = unreadCounts(u);
    const says = (k) => tallies[k].every(([x, n]) => shown.some((f) => new RegExp(`(?<![\\w./-])${escape(x)}: ${n}(?!\\d)`).test(f.text)));
    const unread = sorted(new Set([...u.targets.map((x) => x.target), ...Object.keys(tallies).flatMap((k) => (says(k) ? [] : u[k].map((x) => x.file))), ...u.pack_errors.map((p) => p.id), ...u.packs_disabled]));
    const unnamed = unread.filter((x) => !shown.some((f) => f.text.includes(x)));
    if (unnamed.length) out.C3.push(`C3: "- Impact is ${j.status}" [verified: ${cmd}] does not name ${unnamed.length} item${unnamed.length > 1 ? 's' : ''} impact could not read: ${list(unnamed)}`);
  }

  const long = `name what factory intake facts names, and count the rest as "- section <id>: <n> more"`;
  if (fields('Consumers').length > 2 * CONSUMERS_MAX) out.C3.push(`C3: ## Consumers has ${fields('Consumers').length} lines, past ${2 * CONSUMERS_MAX}: ${long}`);
  else if (fields('Consumers').length > CONSUMERS_MAX) warnings.push(`## Consumers has ${fields('Consumers').length} lines: ${long}`);
  const kind = lines.map((l) => /^\s*[-*]\s+Request:\s*(clear|vague)\b/i.exec(l)?.[1].toLowerCase()).find(Boolean);
  const asked = fields('Decisions').length;
  if (kind && asked > BUDGET[kind]) {
    const msg = `the request is ${kind} and ## Decisions has ${asked} entries, past its question budget of ${BUDGET[kind]}: tag reversible defaults [assumed: <option>, <why>] instead of asking`;
    if (asked > BUDGET[kind] + 1) out.C9.push(`C9: ${msg}`);
    else warnings.push(msg);
  }
  if (kind === 'vague' && !asked) warnings.push('the request is marked vague but ## Decisions is empty: walk the decision checklist and ask what the code cannot answer');

  // C4: compatibility from the rule table (AIP-180, Stripe), and a decided row for a break.
  if (sections.has('Contract') && contract.length && !['name', 'change'].every((k) => sections.get('Contract').header?.includes(k))) out.C4.push('C4: the Contract table needs the columns Name, Type, Nullable, Example, Change');
  const breaks = [];
  for (const f of contract) {
    const { name = '', type = '', nullable = '', change = '' } = f.cells;
    const n = unquote(name);
    if (!['add', 'change', 'remove'].includes(change)) out.C4.push(`C4 line ${f.line}: Change must be add, change or remove (got "${change}")`);
    if (change === 'remove') breaks.push(`\`${n}\` is removed`);
    if (ARROW.test(n)) breaks.push(`\`${n}\` is renamed`);
    if (ARROW.test(type)) breaks.push(`\`${n}\` changes type`);
    if (ARROW.test(nullable)) breaks.push(`\`${n}\` changes nullability`);
    if (change === 'add' && nullable === 'required') breaks.push(`\`${n}\` is a new required input`);
    if (change === 'add' && !['yes', 'no', 'required'].includes(nullable)) warnings.push(`line ${f.line}: \`${n}\` is added with no Nullable (yes, no, required): the rule table counts it as optional`);
  }
  const cls = fields('Compatibility').map((f) => /^Class:\s*(\w+)/i.exec(bare(f))?.[1].toLowerCase()).find(Boolean);
  if (sections.has('Compatibility')) {
    if (!['additive', 'breaking'].includes(cls)) out.C4.push('C4: Compatibility needs "- Class: additive" or "- Class: breaking"');
    if (breaks.length && cls === 'additive') out.C4.push(`C4: the rule table (AIP-180) makes this change breaking (${breaks.join('; ')}), but Compatibility says additive`);
    if ((breaks.length || cls === 'breaking') && !fields('Compatibility').some((f) => /^Breaking:/i.test(bare(f)) && tagOf(f)?.kind === 'decided')) out.C4.push('C4: a breaking change needs "- Breaking: <accepted or not, and how it is versioned> [decided: name, date]" in Compatibility');
    // The factory's own verdict on a change the goal cites: against it, "additive" needs a reason read in the code.
    const verdict = (t) => /Compatibility of .+?: (\w+) \(|"verdict":\s*"(\w+)"/.exec(factory(t.value.split(/\s+/).slice(1)).stdout ?? '')?.slice(1).find(Boolean);
    const cited = [...sections.values()].flatMap((x) => x.fields).map(tagOf).find((t) => t?.kind === 'verified' && /^factory intake facts\b.*\s--change\s/.test(t.value) && verdict(t) === 'breaking');
    const kept = fields('Compatibility').some((f) => /^Compatible:\s*\S/i.test(bare(f)) && atLine(f));
    if (cited && cls === 'additive' && !kept) out.C4.push(`C4: ${cited.value} classes this change breaking, but Compatibility says additive: accept the break ("- Class: breaking" and "- Breaking: <accepted, and how it is versioned> [decided: name, date, D<n>]"), or say how compatibility is kept ("- Compatible: <how> [verified: path:line] \`quote\`")`);
    const change = fields('Change type and size').map((f) => /^Change type:\s*(\w+)/i.exec(bare(f))?.[1]).find(Boolean);
    const missing = ROLLOUT_ROWS.filter((k) => !fields('Compatibility').some((f) => new RegExp(`^${k}:\\s*\\S`, 'i').test(bare(f))));
    const schema = [
      ['Change type', change === 'migration'],
      ['Contract', contract.some((f) => f.cells.change !== 'remove' && SCHEMA.test(f.cells.type ?? ''))],
      ['Implementation', fields('Change type and size').some((f) => /^Implementation:/.test(bare(f)) && SCHEMA.test(bare(f)))],
    ].filter(([, hit]) => hit).map(([where]) => where);
    if (schema.length && !fields('Compatibility').some((f) => /^(?:Migration|Breaking):/i.test(bare(f)) && tagOf(f)?.kind === 'decided')) out.C4.push(`C4: the goal adds a database column, entity field or migration (${schema.join(', ')}): add "- Migration: <accepted as breaking or not, and how existing data is migrated> [decided: name, date, D<n>]" (or a decided "- Breaking:" row) to Compatibility`);
    if (['config', 'migration'].includes(change) && missing.length) out.C4.push(`C4: a config or migration change needs ${ROLLOUT_ROWS.map((k) => `"- ${k}: …"`).join(', ').replace(/, (?=[^,]+$)/, ' and ')} in Compatibility, each asked or read in the code (missing: ${missing.join(', ')})`);
  }

  // C5: a security row per risk tag on a section the change reaches:
  // a target's, or a direct dependent's (two hops reach a security section from almost anywhere).
  // A row is a decision, or a fact when the code shows the change does not touch the risky behaviour.
  const security = fields('Security and privacy');
  const keys = new Set(security.map((f) => /^`?([\w-]+)`?\s*:/.exec(bare(f))?.[1]).filter(Boolean));
  const risks = new Map();
  for (const { j, targets } of reached) {
    const near = new Set([...targets, ...Object.values(j.impacted ?? {}).flat().filter((e) => e.direct).map((e) => e.file)]);
    for (const [tag, files] of Object.entries(j.risk_tags ?? {})) for (const file of files) if (near.has(file)) risks.set(tag, new Set([...(risks.get(tag) ?? []), file]));
  }
  for (const [tag, files] of [...risks].sort()) if (!keys.has(tag)) out.C5.push(`C5: risk tag "${tag}" (${list(sorted(files))}) is on a reached section: add "- ${tag}: <decision> [decided: name, date, D<n>]", or the fact that the change does not touch it [verified: …], to Security and privacy`);

  // C6: 1 to 7 criteria in EARS, traced and testable; outside input has a failure case.
  const acs = fields('Acceptance criteria');
  const names = contract.map((f) => unquote(f.cells.name ?? ''));
  let sectionIds = [];
  try {
    sectionIds = [...loadSections(root).nodes.keys()];
  } catch (err) {
    out.C6.push(`C6: the sections cannot be read, so no section:<id> resolves (${err.message})`);
  }
  const parsed = [];
  for (const f of acs) {
    const m = /^AC(\d+)\.\s+(.*)$/.exec(f.text);
    if (!m) {
      out.C6.push(`C6 line ${f.line}: not a criterion: write "AC<n>. <EARS sentence>"`);
      continue;
    }
    const p = criterionProblems(m[2], { names, sectionIds });
    parsed.push({ id: `AC${m[1]}`, text: m[2], ...p });
    out.C6.push(...p.errors.map((e) => `C6 AC${m[1]}: ${e.message}`));
    warnings.push(...p.warnings.map((w) => `AC${m[1]}: ${w}`));
  }
  if (sections.has('Acceptance criteria') && (acs.length < 1 || acs.length > 7)) out.C6.unshift(`C6: ${acs.length} acceptance criteria; a goal has 1 to 7${acs.length > 7 ? ' (more means more than one PR: split it)' : ''}`);
  const routes = names.filter((n) => ROUTE.test(n));
  for (const a of parsed) {
    if (a.keyword === 'if' || a.failure) continue;
    const route = routes.find((r) => a.condition.includes(r) || (!a.keyword && a.text.split(/\bshall\b/i)[0].includes(r)));
    if (route && !parsed.some((b) => b.failure && b.text.includes(route))) out.C6.push(`C6 ${a.id}: takes outside input (\`${route}\`) but no "If … then" criterion on it says what happens when that input is wrong`);
    else if (!route && a.keyword === 'when' && OUTSIDE.test(a.condition) && !parsed.some((b) => b.failure)) warnings.push(`${a.id}: the condition looks like outside input, and no criterion says what happens when it is wrong`);
  }

  // C7: glossary terms resolve to a map id or are new.
  const glossary = fields('Glossary');
  let nodes = null;
  for (const f of glossary) {
    const m = /^([^:]+):\s*(.*)$/.exec(bare(f));
    const value = m ? unquote(/`([^`]+)`/.exec(m[2])?.[1] ?? m[2].split(/\s+/)[0]) : '';
    if (value === 'new') continue;
    try {
      nodes ??= readMap(root).nodes;
    } catch (err) {
      out.C7.push(`C7: ${err.message}`);
      break;
    }
    if (!m || !(nodes[value] || (inRepo(value) && existsSync(join(root, value))))) out.C7.push(`C7 line ${f.line}: "${m?.[1].trim() ?? bare(f)}" maps to "${value}", which is not in the map (a file, or an id like route:/x, table:x, env:X) and is not marked new`);
  }

  // C8: one PR, a known change type.
  if (sections.has('Change type and size')) {
    const get = (k) => fields('Change type and size').map((f) => new RegExp(`^${k}:\\s*(.+)$`, 'i').exec(bare(f))?.[1].trim()).find(Boolean);
    if (!CHANGE_TYPES.includes(get('Change type')?.split(/\s/)[0])) out.C8.push(`C8: Change type must be one of ${CHANGE_TYPES.join(', ')}`);
    const size = get('Size');
    if (size && !/^[SML]\b/.test(size)) out.C8.push(`C8: Size must be S, M or L (got "${size}")`);
    const pr = get('One PR');
    if (!pr) out.C8.push('C8: "- One PR: yes" is missing (a goal is one PR)');
    else if (!/^yes\b/i.test(pr)) out.C8.push(`C8: One PR is "${pr}": a goal is one PR; split it and check each part`);
  }

  // C9: a [decided] tag cites the answer behind it, a Decisions entry or a Request quote, given by the person it names.
  // R lines quote the request as given, word for word (whitespace aside), so a paraphrase cannot pass as the requester's words.
  const words = (x) => x.replace(/\s+/g, ' ').trim();
  const request = words(sections.get('Request')?.quote.join(' ') ?? '');
  if (!request && fields('Request').length) out.C9.push('C9: ## Request has R<n> lines but not the request as given: put it first, word for word, as "> " lines');
  const entries = new Map();
  for (const [name, [prefix, shape, usage]] of Object.entries(ENTRIES)) {
    for (const f of fields(name)) {
      const [, id, said] = shape.exec(bare(f)) ?? [];
      const t = tagOf(f);
      const by = t?.kind === 'decided' && DECIDED.exec(t.value)?.[1].trim();
      if (!id) out.C9.push(`C9 line ${f.line}: ${usage}`);
      else if (!by) out.C9.push(`C9 line ${f.line}: ${prefix}${id} is what a person said: tag it [decided: name, date]`);
      else if (entries.has(prefix + id)) out.C9.push(`C9 line ${f.line}: ${prefix}${id} is numbered twice`);
      else {
        entries.set(prefix + id, { by, refused: prefix === 'D' && REFUSED.test(said) && !DELEGATED.test(said) });
        if (prefix === 'R' && request && !request.includes(words(said))) out.C9.push(`C9 line ${f.line}: R${id} is not the request's words: "${said}" is not in the request as given`);
      }
    }
  }
  for (const [name, s] of sections) {
    if (ENTRIES[name]) continue;
    for (const f of s.fields) {
      const t = tagOf(f);
      const [, by, cite] = (t?.kind === 'decided' && DECIDED.exec(t.value)) || [];
      if (!by) continue;
      if (!cite) out.C9.push(`C9 line ${f.line}: [decided: ${t.value}] cites no decision: add the D<n> of its ## Decisions entry, or the R<n> of the ## Request line that states it`);
      else if (!entries.has(cite)) out.C9.push(`C9 line ${f.line}: cites ${cite}, which is not in ## ${cite[0] === 'D' ? 'Decisions' : 'Request'}`);
      else if (entries.get(cite).by !== by.trim()) out.C9.push(`C9 line ${f.line}: cites ${cite}, which ${entries.get(cite).by} decided, not ${by.trim()}`);
      else if (entries.get(cite).refused) out.C9.push(`C9 line ${f.line}: cites ${cite}, whose answer declines the question ("not one of my decisions") and records no "so: <option>": ask again in other words, or leave the field [open]`);
    }
  }
  // An agreed goal leaves nothing open outside the tags either. The request is the requester's words, a logged
  // question is quoted as asked (only its answer counts), and what is not in this goal is not open.
  if (lines.some((l) => /^\s*[-*]\s+Status:\s*agreed\b/i.test(l))) {
    let heading = null;
    lines.forEach((l, i) => {
      const h = /^#+\s+(.+?)\s*$/.exec(l);
      if (h) heading = h[1];
      const said = heading === 'Decisions' ? l.split(ARROW).slice(1).join(' ') : l;
      const m = !h && !['Request', 'Not in this goal'].includes(heading) && OPEN_TEXT.exec(said);
      if (m) out.C9.push(`C9 line ${i + 1}: the goal is agreed, but "${m[1]}" is left here: settle it (a decision, or a fact), or set Status: draft and tag the field [open]`);
    });
  }
  return { errors: Object.values(out).flat(), warnings };
}
