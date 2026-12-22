#!/usr/bin/env node
// verify_claims.js: has every claim been judged true by a Verifier that did not write it?
//
//   node verify_claims.js prepare        write batches of claims that still need a verdict, to architecture/verify/
//   node verify_claims.js record FILE --agent ID   store the answer of one Verifier (a JSON array, as agents/verifier.md
//                                        asks). ID names that one fresh agent: its verdict on a claim counts once
//   node verify_claims.js status         list claims with no verdict, or with a verdict other than "supported"
//   node verify_claims.js run-cli        on the owner's machine: run each batch through `claude -p` and record it
//
// Options: --area AREA-ID (prepare only that part's claims, as soon as its Reader finishes), --model fast|strong
// (prepare and record: the first pass runs on a faster model; only claims it disputes go to the strongest model).
//
// Only an import with no description is checked by script alone. Everything with a written sentence goes to the
// Verifier: a script can confirm that a quote is on its line, not that the sentence beside it is true.
//
// A verdict must be checkable. "supported" on code names a real line with its quote, and the searches made to find a
// counterexample; both are run again here. The answer file is kept, and the stored verdicts must match it. This
// catches invented lines, invented searches and edited records. It cannot prove that a separate agent wrote the
// answer file: on a run that is scored, the audit is what tests that.
//
// Every command takes --project DIR (default: the current folder).
// A verdict belongs to the exact packet it judged. If the claim or its evidence changes, the verdict no longer counts.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acceptedFindings, estimate } from './gaps_data.js';
import { isEnvFile, isEnvTemplate } from './inspect_project.js';
import { SCOPES, searchProject } from './scope.js';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Fifteen lines either side shows the surrounding function or block, which is usually what decides a claim.
const CONTEXT_LINES = 15;
// Ten claims per fresh Verifier keeps each context small, at about a tenth of the cost of one agent per claim.
const BATCH_SIZE = 10;
export const VERDICTS = ['supported', 'partly', 'not_supported'];

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
const sha = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function arch(project) {
  const a = path.join(project, 'architecture');
  return { a, today: path.join(a, 'today.json'), data: path.join(a, 'data', 'phase-1.json'), map: path.join(a, 'map.json'), scan: path.join(a, 'scan.json'), verdicts: path.join(a, 'data', 'verification.json'), fixes: path.join(a, 'data', 'citation-fixes.json'), answers: path.join(a, 'data', 'verifier-answers'), areas: path.join(a, 'data', 'areas'), dir: path.join(a, 'verify') };
}

// What a script can settle alone: an import whose claim is only "A imports B". A part's job, and what a connection
// carries, are sentences someone wrote. They used to pass here because their quote was on its line, so a false job
// was accepted with no Verifier (linkding's PART-data-folder failed its audit that way). Now they are judged.
// Parts, imports and data stores still pass this script gate first: every quote, and every data field, must be there.
export const GATED_KINDS = new Set(['part', 'connection (imports)', 'data']);
export const isScriptClaim = (c) => c.kind === 'connection (imports)' && !c.prose;
// The map read the imports itself. A cited line that is not one of them proves nothing about an import.
const importsAt = (map, evidence) => (evidence ?? []).some((e) => e.type === 'code' && map?.files?.find((f) => f.path === e.file)?.imports?.some((i) => i.line === e.line));
export const MODELS = ['fast', 'strong'];

// ---------- building packets ----------

function withheldLines(map) {
  const out = new Map();
  for (const w of map?.withheld ?? []) out.set(`${w.file}:${w.line}`, true);
  return out;
}

function codeExcerpt(project, e, map, withheld) {
  const entry = map?.files?.find((f) => f.path === e.file);
  // In a real run every cited file must be in the map and readable. Test fixtures have no map, so they read directly.
  if (map && (!entry || entry.not_read || entry.language === 'env')) return { type: 'code', file: e.file, line: e.line, excerpt: '[not shown: this file is not readable or not citable]' };
  if (!fs.existsSync(path.join(project, e.file))) return { type: 'code', file: e.file, line: e.line, excerpt: '[not shown: this file does not exist]' };
  const lines = fs.readFileSync(path.join(project, e.file), 'utf8').split('\n');
  const from = Math.max(1, e.line - CONTEXT_LINES);
  const to = Math.min(lines.length, e.line + CONTEXT_LINES);
  const out = [];
  for (let n = from; n <= to; n += 1) {
    const text = withheld.has(`${e.file}:${n}`) ? '[withheld: a secret scanner flagged this line]' : lines[n - 1];
    out.push(`${n === e.line ? '>' : ' '}${String(n).padStart(5)}  ${text}`);
  }
  return { type: 'code', file: e.file, line: e.line, quote: e.quote, excerpt: out.join('\n') };
}

function describeEvidence(project, list, ctx) {
  return (list ?? []).map((e) => {
    if (e.type === 'code') return codeExcerpt(project, e, ctx.map, ctx.withheld);
    if (e.type === 'owner') {
      const a = ctx.answers.get(e.answer);
      return { type: 'owner', answer: e.answer, question: a?.question ?? '[missing]', owner_said: a?.answer ?? '[missing]' };
    }
    if (e.type === 'web') return { type: 'web', url: e.url, quote: e.quote, check: 'Open this page and confirm the quote is on it and says what the claim needs.' };
    if (e.type === 'context' || e.type === 'search') return e;
    if (e.type === 'scan') {
      const section = ctx.scan?.catalog?.[e.category];
      return { type: 'scan', category: e.category, searched_for: section?.searched ?? '[missing]', hits: section?.hits?.length ?? 0 };
    }
    return { type: e.type ?? 'unknown' };
  });
}

// One packet, built the same way as in a real run. The regression suite uses this for its fixtures.
export function makePacket(project, item, { map = null, scan = null, answers = [] } = {}) {
  const ctx = { map, scan, withheld: withheldLines(map), answers: new Map(answers.map((a) => [a.id, a])) };
  const packet = { id: item.id, kind: item.kind, claim: item.claim, evidence: describeEvidence(project, item.evidence, ctx) };
  packet.hash = sha({ kind: packet.kind, claim: packet.claim, evidence: packet.evidence });
  return packet;
}

// Before the merge there is no today.json. What the finished Readers wrote is still claims, so none goes unjudged.
function partsSoFar(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith('AREA-') && f.endsWith('.json')).sort() : [];
  if (!files.length) return null;
  const areas = files.map((f) => readJson(path.join(dir, f)));
  const all = (key) => areas.flatMap((a) => a[key] ?? []);
  const parts = new Map();
  for (const x of all('parts')) parts.set(x.id, parts.has(x.id) ? { ...parts.get(x.id), evidence: [...(parts.get(x.id).evidence ?? []), ...(x.evidence ?? [])] } : x);
  const data = new Map();
  for (const d of all('data')) if (!data.has(`${d.store}/${d.name}`)) data.set(`${d.store}/${d.name}`, d);
  return { parts: [...parts.values()], connections: all('connections'), data: [...data.values()], hosting: all('hosting'), key_actions: [] };
}

export function collectClaims(project) {
  const p = arch(project);
  const today = readJson(p.today) ?? partsSoFar(p.areas);
  const data = readJson(p.data);
  const map = readJson(p.map);
  const scan = readJson(p.scan);
  const ctx = { map, scan, withheld: withheldLines(map), answers: new Map((data?.owner_answers ?? []).map((a) => [a.id, a])) };
  const claims = [];
  // Two claims can share a natural id, such as two connections between the same parts (one reads, one writes).
  // Each gets its own id, so every claim has its own verdict and none is skipped.
  const used = new Map();
  // Citations the Verifier corrected: its decided_by line, applied when the quote matched (record, below).
  const fixes = readJson(p.fixes) ?? {};
  const add = (id, kind, claim, evidence, extra = {}) => {
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    const fullId = n === 1 ? id : `${id}#${n}`;
    const raw = [...(evidence ?? []), ...(fixes[fullId] ?? [])];
    claims.push({ id: fullId, kind, claim, evidence: describeEvidence(project, raw, ctx), raw, ...extra });
  };

  if (today) {
    for (const x of today.parts) add(x.id, 'part', `${x.name} (${x.kind}) exists. Its job: ${x.job}`, x.evidence);
    for (const x of today.connections) add(`CONN-${x.from}-${x.to}`, x.kind === 'imports' ? 'connection (imports)' : 'connection', `${x.from} ${x.kind} ${x.to}${x.what ? `: ${x.what}` : ''}`, x.evidence, { prose: Boolean(x.what) || !importsAt(map, x.evidence) });
    for (const x of today.data) add(`DATA-${x.name}`, 'data', `${x.kind} "${x.name}"${x.fields?.length ? ` has fields: ${x.fields.join(', ')}` : ''}${x.private ? '. It holds private data' : ''}`, x.evidence, { fields: x.fields ?? [] });
    today.hosting.forEach((x, i) => add(`HOST-${i + 1}`, 'hosting', x.what, x.evidence));
    for (const action of today.key_actions) {
      action.steps.forEach((s, i) => add(`${action.id}.${i + 1}`, `workflow step (${action.type ?? 'workflow'}: ${action.name})`, `${s.part}: ${s.what}`, s.evidence));
    }
    for (const w of today.workflows_absent ?? []) add(`WFABS-${w.type}`, 'absent workflow', `This project has no ${w.type.replaceAll('_', ' ')} workflow. ${w.reason}`, w.evidence);
  }
  // Behaviour answers come from each part's own file, so a part can be verified as soon as its Reader finishes. The
  // merge copies them into today.json unchanged, so their ids and verdicts carry over.
  // "In this part of the code" can be judged just by someone who knows which files that is.
  const plan = readJson(path.join(p.a, 'data', 'reading-plan.json'));
  const partFiles = (x, area) => {
    const found = x.scope === 'part' ? plan?.parts.find((y) => y.id === area)?.files : null;
    return found ? [{ type: 'context', files_of_this_part: found }] : [];
  };
  const behaviour = (b, area) => add(b.id, `behaviour (${b.kind.replaceAll('_', ' ')}${b.none ? ', none' : ''}${b.unknown ? ', unknown' : ''})`, `${b.part}${SCOPES[b.scope] ? ` (${SCOPES[b.scope]})` : ''}: ${b.statement}${b.consequence ? ` Consequence: ${b.consequence}` : ''}`, [...b.evidence, ...(b.searches ?? []).map((s) => ({ type: 'search', text: s.text, hits: s.hits })), ...partFiles(b, area)], { area });
  // Read for the record of the first pilot; no Reader writes effects now. An effect is judged against its facts, so its packet carries their words and their code. A changed fact changes
  // the packet, and the effect is judged again.
  const effect = (e, area) => {
    const facts = (e.follows_from ?? []).map((id) => claims.find((c) => c.id === id)).filter(Boolean);
    const code = facts.flatMap((f) => f.raw).filter((x) => x.type === 'code');
    const unique = [...new Map(code.map((x) => [`${x.file}:${x.line}`, x])).values()];
    add(e.id, `effect (${e.importance})`, `${e.part} (${SCOPES[e.scope]}): ${e.statement}`, [{ type: 'context', follows_from: facts.map((f) => ({ id: f.id, fact: f.claim })) }, ...unique, ...partFiles(e, area)], { area, facts: e.follows_from });
  };
  if (fs.existsSync(p.areas)) {
    for (const f of fs.readdirSync(p.areas).filter((x) => x.startsWith('AREA-') && x.endsWith('.json')).sort()) {
      const area = readJson(path.join(p.areas, f));
      for (const b of area.behaviour ?? []) behaviour(b, area.area);
      for (const e of area.effects ?? []) effect(e, area.area);
    }
  } else if (today) {
    for (const b of today.behaviour ?? []) behaviour(b, null);
    for (const e of today.effects ?? []) effect(e, null);
  }
  // What the Researchers read about the products the owner likes.
  const researchDir = path.join(arch(project).a, 'data', 'research');
  if (fs.existsSync(researchDir)) {
    for (const f of fs.readdirSync(researchDir).filter((x) => x.endsWith('.json')).sort()) {
      const res = readJson(path.join(researchDir, f));
      const who = res.platform;
      for (const w of res.workflows ?? []) w.steps.forEach((s, i) => add(`${w.id}.${i + 1}`, `reference workflow step (${who}: ${w.name})`, `In ${who}: ${s.what}`, s.evidence));
      for (const d of res.differences ?? []) add(d.id, `reference difference (${who})`, `${who} differs from what the owner needs: ${d.difference}`, [...d.evidence, ...d.owner_need]);
      for (const x of res.seen ?? []) add(x.id, `reference seen (${who})`, `${who}: ${x.statement}`, x.evidence);
      for (const g of res.guesses ?? []) add(g.id, `reference guess (${who})`, `A guess about how ${who} is built: ${g.statement} Why: ${g.why}`, g.evidence);
    }
  }
  // Whether each owner answer is clear is a judgment too: a wrong "clear" would skip a needed follow-up.
  if (data) {
    const all = (data.owner_answers ?? []).map((a) => ({ id: a.id, question: a.question, answer: a.answer }));
    for (const a of data.owner_answers ?? []) {
      if (!a.clarity) continue;
      add(`CLARITY-${a.id}`, `answer clarity (${a.clarity})`, `The owner's answer ${a.id} is ${a.clarity}${a.clarity_reason ? `: ${a.clarity_reason}` : ''}.`, [{ type: 'owner', answer: a.id, quote: a.answer.slice(0, 40) }, { type: 'context', other_answers: all.filter((x) => x.id !== a.id) }]);
    }
  }
  // Each Gap Hunter finding that is not rejected is a claim like any other.
  for (const f of acceptedFindings(project)) add(f.id, `gap finding (${f.importance})`, `${f.title}. ${f.what}`, f.evidence);
  if (data) {
    for (const [name, t] of Object.entries(data.topics ?? {})) add(`TOPIC-${name}`, `owner topic (${t.status})`, `${name.replaceAll('_', ' ')}: ${t.answer}`, t.evidence);
    for (const x of data.facts ?? []) add(x.id, 'fact', x.statement, x.evidence);
    for (const x of data.open_questions ?? []) add(x.id, `open question (${x.kind}, ${x.status})`, x.statement, [...(x.evidence ?? []), ...(x.resolution ? [x.resolution] : [])]);
    for (const x of data.problems ?? []) add(x.id, 'problem', `${x.title}. Effect: ${x.effect}`, x.evidence);
    for (const [id, c] of Object.entries(data.catalog ?? {})) add(`CAT-${id}`, `catalog entry (${c.status})`, `${id.replaceAll('_', ' ')}: ${c.status}. ${c.summary ?? ''}`, c.evidence);
    for (const [id, c] of Object.entries(data.coverage ?? {})) add(`COV-${id}`, `coverage check (${c.status})`, `${id.replaceAll('_', ' ')}: ${c.summary ?? ''}`, c.evidence);
    if (data.summary) {
      const serious = (data.problems ?? []).map((x) => x.title);
      const unknown = (data.open_questions ?? []).filter((q) => q.status === 'unknown').map((q) => q.statement);
      // The summary must cover what the owner wants and carry the overlap estimate (step 1.10), so the packet must
      // show both: the owner's own words and topic answers (the Verifier may not read architecture/), and the
      // estimate's inputs, so the required sentence can be checked against them. Until the packet carried these,
      // Verifiers judged required content unsupported (flaskbb scored run, bug 4).
      const ownerWords = (data.owner_answers ?? []).map((a) => ({ id: a.id, question: a.question, answer: a.answer }));
      const topics = Object.fromEntries(Object.entries(data.topics ?? {}).map(([name, t]) => [name, t.answer]));
      const est = estimate(project);
      claims.push({
        id: 'SUMMARY',
        kind: 'summary',
        claim: data.summary,
        evidence: [{ type: 'context', problems_found: serious, still_unknown: unknown, owner_answers: ownerWords, owner_topics: topics, gap_estimate: { n1: est.n1, n2: est.n2, m: est.m, hidden: est.hidden, later: est.later } }],
      });
    }
  }
  for (const c of claims) c.hash = sha({ kind: c.kind, claim: c.claim, evidence: c.evidence });
  return claims;
}

// ---------- claims a script checks ----------

const fileCache = new Map();
function lines(project, file) {
  const key = path.join(project, file);
  if (!fileCache.has(key)) {
    try {
      fileCache.set(key, fs.readFileSync(key, 'utf8').split('\n'));
    } catch {
      fileCache.set(key, null);
    }
  }
  return fileCache.get(key);
}

const squash = (text) => String(text).replace(/\s+/g, ' ').trim();

// The same rules check_proof.js applies to a quote, plus, for data, that every field is in a cited file.
export function scriptVerdict(project, claim, map = null) {
  const code = claim.raw.filter((e) => e.type === 'code');
  if (!code.length) return { verdict: 'not_supported', reason: 'No file and line to check.' };
  const withheld = withheldLines(map);
  for (const e of code) {
    const text = lines(project, e.file);
    if (!text) return { verdict: 'not_supported', reason: `${e.file} cannot be read.` };
    if (withheld.has(`${e.file}:${e.line}`)) return { verdict: 'not_supported', reason: `${e.file}:${e.line} is withheld as a secret.` };
    const near = text.slice(Math.max(0, e.line - 3), e.line + 2).join('\n');
    if (!squash(near).includes(squash(e.quote))) return { verdict: 'not_supported', reason: `${e.file}:${e.line} does not contain "${e.quote}".` };
  }
  if (claim.kind === 'data') {
    const files = [...new Set(code.map((e) => e.file))].map((f) => (lines(project, f) ?? []).join('\n'));
    const missing = (claim.fields ?? []).filter((field) => !files.some((t) => t.includes(field)));
    if (missing.length) return { verdict: 'not_supported', reason: `Fields not in any cited file: ${missing.join(', ')}.` };
  }
  return { verdict: 'supported', reason: 'Checked by script: every cited line has its quote' + (claim.kind === 'data' ? ', and every field is in a cited file.' : '.') };
}

// ---------- verdicts ----------

function loadVerdicts(project) {
  return readJson(arch(project).verdicts) ?? { verdicts: {} };
}

// A claim closes when two independent Verifier passes both say "supported" for its exact current wording. The
// flaskbb audit showed why: claims verified once audited at 73% correct; claims ground through repeated rounds
// at 100%. The two verdicts must come from different passes, so prepare sends unjudged claims and once-supported
// claims in separate batches — never the same batch, never the same Verifier.
export const REQUIRED_CONFIRMATIONS = 2;

// Verdicts are kept as a list of independent entries. A store written before this change holds one object per
// claim; it reads as a single entry.
export function entriesOf(record) {
  if (!record) return [];
  if (Array.isArray(record.entries)) return record.entries;
  return [record];
}

// The entries that decide a claim now: those judged on its exact current wording and evidence.
const current = (entries, hash) => entries.filter((e) => e.hash === hash);

// A "no" in any saved answer counts, whether or not it reached verification.json: a verdict skipped for its format,
// or dropped with a deleted record, was still given. It stops counting when the claim is changed.
function savedDissent(project, c) {
  const dir = arch(project).answers;
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().flatMap((f) => {
    const saved = savedAnswer(project, f.replace('.json', ''));
    return (saved?.verdicts ?? []).filter((v) => v?.id === c.id && v.hash === c.hash && VERDICTS.includes(v.verdict) && v.verdict !== 'supported' && !(v.verdict === 'partly' && v.citation_only === true))
      .map((v) => ({ hash: v.hash, verdict: v.verdict, reason: v.reason ?? 'no reason given', said: v.reason, model: saved.model, agent: saved.agent, answer: f.replace('.json', ''), from_answer: true }));
  });
}

export function claimState(c, record, project = null) {
  const stored = current(entriesOf(record), c.hash);
  const entries = [...stored, ...(project ? savedDissent(project, c).filter((d) => !stored.some((e) => e.answer === d.answer && e.verdict === d.verdict)) : [])];
  // One agent counts once, however many times its answer is recorded.
  const supported = [...new Map(entries.filter((e) => e.verdict === 'supported').map((e) => [e.agent, e])).values()];
  // The strongest model decides what the fast one disputed: two of its agents must support the claim.
  const strong = supported.filter((e) => e.model === 'strong').length;
  const dispute = entries.find((e) => e.verdict !== 'supported' && (e.model !== 'fast' || strong < REQUIRED_CONFIRMATIONS));
  return { entries, supported: supported.length, strong, dispute, closed: supported.length >= REQUIRED_CONFIRMATIONS && !dispute };
}

export function verificationProblems(project) {
  const store = loadVerdicts(project).verdicts;
  const map = readJson(arch(project).map);
  const problems = [];
  for (const c of collectClaims(project)) {
    if (isScriptClaim(c)) {
      const v = scriptVerdict(project, c, map);
      if (v.verdict !== 'supported') problems.push(`${c.id}: the script check failed: ${v.reason}`);
      continue;
    }
    if (GATED_KINDS.has(c.kind)) {
      const v = scriptVerdict(project, c, map);
      if (v.verdict !== 'supported') {
        problems.push(`${c.id}: the script check failed: ${v.reason}`);
        continue;
      }
    }
    const state = claimState(c, store[c.id], project);
    const untraced = state.entries.find((e) => !e.from_answer && !traced(project, c, e));
    if (untraced) problems.push(`${c.id}: a stored verdict does not match a saved Verifier answer. Verdicts are recorded from answer files, never written by hand. Remove it and verify the claim again.`);
    else if (!state.entries.length) problems.push(`${c.id}: not verified for its current wording and evidence. Run: verify_claims.js prepare`);
    else if (state.dispute && state.dispute.model === 'fast') problems.push(`${c.id}: the fast Verifier said ${state.dispute.verdict.replace('_', ' ')}; a disputed claim goes to the strongest model. Run: verify_claims.js prepare --model strong`);
    else if (state.dispute) problems.push(`${c.id}: the Verifier said ${state.dispute.verdict.replace('_', ' ')}: ${state.dispute.reason}`);
    else if (!state.closed) problems.push(`${c.id}: one Verifier supports it; a second independent pass must confirm. Run: verify_claims.js prepare`);
  }
  return problems;
}

function prepare(project, { area = null, model = 'fast' } = {}) {
  const p = arch(project);
  const store = loadVerdicts(project).verdicts;
  const claims = collectClaims(project).filter((c) => !isScriptClaim(c) && (!area || c.area === area));
  // fast: every claim with no verdict for its current wording. strong: what the fast pass disputed, plus anything
  // never judged, so a strong pass alone is also complete.
  // Two passes, always in separate batch files so no Verifier ever judges a claim it or its batchmates saw:
  // pass A holds claims with no verdict for their current wording, pass B claims one Verifier already supports —
  // they need a second, independent confirmation before they count as closed.
  // An effect waits for its facts: judged earlier, every corrected fact would send it back.
  const closed = new Set(claims.filter((c) => claimState(c, store[c.id], project).closed).map((c) => c.id));
  const need = claims.filter((c) => {
    if (c.facts?.some((id) => !closed.has(id))) return false;
    const state = claimState(c, store[c.id], project);
    if (state.closed) return false;
    if (state.dispute) return model === 'strong' && state.dispute.model === 'fast';
    return true;
  });
  const passOf = (c) => {
    const s = claimState(c, store[c.id], project);
    return (s.dispute ? s.strong === 1 : s.supported === 1) ? 'B' : 'A';
  };
  const pending = need.map((c) => ({ ...c, pass: passOf(c) }));
  const sub = area ? `${area}-` : '';
  if (!area) fs.rmSync(p.dir, { recursive: true, force: true });
  else if (fs.existsSync(p.dir)) for (const f of fs.readdirSync(p.dir).filter((x) => x.startsWith(sub))) fs.rmSync(path.join(p.dir, f));
  const batches = [];
  for (const pass of ['A', 'B']) {
    const items = pending.filter((x) => x.pass === pass).map(({ raw, fields, prose, facts, area: _a, pass: _p, ...packet }) => packet);
    for (let i = 0; i < items.length; i += BATCH_SIZE) batches.push({ pass, items: items.slice(i, i + BATCH_SIZE) });
  }
  const counts = { A: 0, B: 0 };
  batches.forEach((b) => {
    counts[b.pass] += 1;
    writeJson(path.join(p.dir, `${sub}batch-${b.pass}-${String(counts[b.pass]).padStart(2, '0')}.json`), { project: path.resolve(project), model, pass: b.pass, packets: b.items });
  });
  if (!batches.length) {
    const open = verificationProblems(project).filter((x) => !area || claims.some((c) => x.startsWith(`${c.id}: `)));
    open.forEach((x) => console.log(`OPEN  ${x}`));
    console.log(open.length ? `Nothing new to judge, but ${open.length} claims are still open. Correct or remove them.` : 'Every claim is verified as supported.');
    return open.length ? 1 : 0;
  }
  console.log(`${pending.length} claims need a verdict (${model} model${area ? `, ${area} only` : ''}), in ${batches.length} batches in architecture/verify/. Imports with no description are checked by script and are not in them.`);
  console.log('batch-A files hold unjudged claims; batch-B files hold claims one Verifier already supports. A claim closes only when two independent passes both say supported, so every batch must go to a fresh Verifier that judged no other batch of the same claim.');
  console.log(`For each batch, start one fresh agent with the instructions in ${path.join(SKILL_DIR, 'agents', 'verifier.md')}, the batch file and the project folder.`);
  console.log('Save its JSON answer to a file outside the project (or in architecture/), then run: verify_claims.js record FILE --agent ID, with an ID that names that one agent.');
  console.log('Or, where the claude command is signed in, run: verify_claims.js run-cli');
  return 0;
}

export function parseAnswer(text) {
  // Words around the array may hold brackets of their own, such as app/[id]/page.tsx, so each "[" is tried in turn.
  const end = text.lastIndexOf(']');
  for (let start = text.indexOf('['); start >= 0 && start < end; start = text.indexOf('[', start + 1)) {
    try {
      const list = JSON.parse(text.slice(start, end + 1));
      if (Array.isArray(list)) return list;
    } catch {
      // Not the start of the answer.
    }
  }
  throw new Error('no JSON array found in the answer');
}

// A "partly" whose only fault is the citation, where the Verifier names the line that shows the claim and quotes it:
// the line is added to the claim's evidence if the quote is really there, and the claim counts as supported, with
// no second Verifier round. Anything else about the line (a secret, an env file, architecture/) refuses the fix.
export function citationFix(project, item, map) {
  if (item.verdict !== 'partly' || item.citation_only !== true) return null;
  const m = String(item.decided_by ?? '').match(/^([^:\s][^:]*):(\d+)$/);
  const quote = String(item.quote ?? '');
  if (!m || quote.length < 6) return null;
  const [, file, lineText] = m;
  const line = Number(lineText);
  if (path.isAbsolute(file) || file.split('/').includes('..') || file.startsWith('architecture/') || (isEnvFile(file) && !isEnvTemplate(file))) return null;
  if (withheldLines(map).has(`${file}:${line}`)) return null;
  const text = lines(project, file);
  if (!text || !String(text[line - 1] ?? '').includes(quote)) return null;
  return { type: 'code', file, line, quote };
}

// What is wrong with the proof a Verifier gives for its verdict; null when nothing is.
// Claims that rest just on the owner's words or on a web page are testimony: code cannot prove them, so no code line or
// search is asked for (the adversarial pre-test wrongly rejected an owner's own answer for that reason).
export function verdictProofProblem(project, claim, item, map) {
  const types = new Set(claim.raw?.map((e) => e.type) ?? []);
  const onCode = types.has('code') || types.has('scan');
  const m = String(item.decided_by ?? '').match(/^([^:\s][^:]*):(\d+)$/);
  const supported = item.verdict === 'supported';
  if (item.decided_by && !m) return `"decided_by" must be a file and line, such as src/app.js:42, not "${item.decided_by}".`;
  if (m) {
    const [, file, n] = m;
    if (path.isAbsolute(file) || file.split('/').includes('..') || path.posix.normalize(file).startsWith('architecture/')) return `decided_by ${item.decided_by} is not the project's own code.`;
    if (isEnvFile(file) && !isEnvTemplate(file)) return `decided_by ${item.decided_by} is a .env file.`;
    if (withheldLines(map).has(`${file}:${n}`)) return `decided_by ${item.decided_by} is withheld as a secret.`;
    const text = lines(project, file)?.[Number(n) - 1];
    if (text === undefined) return `decided_by ${item.decided_by} does not exist.`;
    if (supported && onCode && (String(item.quote ?? '').trim().length < 6 || !text.includes(item.quote))) return `"quote" is not on the line decided_by names (${item.decided_by}). Copy at least 6 characters from it.`;
  }
  // A citation-only "partly" becomes "supported" when its line is fixed, so it owes the same searches.
  if ((!supported && item.citation_only !== true) || !onCode) return null;
  if (supported && types.has('code') && !m) return '"supported" needs decided_by, the file and line that shows the claim, and its "quote".';
  if (!Array.isArray(item.searched) || !item.searched.length) return '"supported" needs "searched": the exact texts looked for to find a counterexample, and on how many lines each was found.';
  for (const s of item.searched) {
    if (String(s?.text ?? '').trim().length < 3 || !Number.isInteger(s.found)) return 'each "searched" item needs a "text" of at least 3 characters and "found", a number of lines.';
    // Tools count a little differently, so only the difference that matters is refused: something against nothing.
    const real = searchProject(project, s.text).length;
    if ((real === 0) !== (s.found === 0)) return `"searched" says "${s.text}" is on ${s.found} lines; it is on ${real}.`;
  }
  return null;
}

// Does a stored verdict come from the saved answer it names, unchanged?
const answerCache = new Map();
function savedAnswer(project, name) {
  const file = path.join(arch(project).answers, `${name}.json`);
  if (!/^[0-9a-f]{64}$/.test(String(name)) || !fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  if (!answerCache.has(text)) answerCache.set(text, sha(JSON.parse(text)) === name ? JSON.parse(text) : null);
  return answerCache.get(text);
}
// A repaired citation is the claim the Verifier judged plus one line, and nothing else changed.
const repairedFrom = (c, entry) => {
  const same = JSON.stringify(entry.fix);
  const evidence = (c.evidence ?? []).filter((_, i) => JSON.stringify(c.raw?.[i]) !== same);
  return entry.judged === c.hash || entry.judged === sha({ kind: c.kind, claim: c.claim, evidence });
};
export function traced(project, c, entry) {
  const id = c.id;
  const saved = savedAnswer(project, entry.answer);
  if (!saved || saved.agent !== entry.agent || saved.model !== entry.model) return false;
  return saved.verdicts.some((v) => v.id === id && v.reason === entry.said && (entry.citation_fixed
    ? v.verdict === 'partly' && v.citation_only === true && entry.verdict === 'supported' && v.hash === entry.judged && repairedFrom(c, entry)
    : v.verdict === entry.verdict && v.hash === entry.hash));
}

function record(project, file, { model = 'strong', agent = null } = {}) {
  if (!agent) return console.log('Add --agent ID: the id of the one fresh Verifier that wrote this answer. Two verdicts count as independent only when they come from two agents.'), 2;
  const answer = parseAnswer(fs.readFileSync(file, 'utf8'));
  const p = arch(project);
  // The answer is kept as it was given, named by its content, so every stored verdict can be traced to it.
  const kept = { agent, model, verdicts: answer };
  const answerId = sha(kept);
  writeJson(path.join(p.answers, `${answerId}.json`), kept);
  const map = readJson(p.map);
  const store = loadVerdicts(project);
  const fixes = readJson(p.fixes) ?? {};
  const problems = [];
  let stored = 0;
  let fixed = 0;
  const pendingFixes = [];
  let claims = new Map(collectClaims(project).map((c) => [c.id, c]));
  for (const item of answer) {
    const c = claims.get(item?.id);
    if (!c) problems.push(`${item?.id}: no such claim now. Run prepare again.`);
    else if (!VERDICTS.includes(item.verdict)) problems.push(`${item.id}: "${item.verdict}" is not one of ${VERDICTS.join(', ')}`);
    else if (!String(item.reason ?? '').trim()) problems.push(`${item.id}: the verdict has no reason`);
    // The verdict is stamped with the hash of the packet the Verifier judged, echoed back in its answer. Stamping
    // the claim's hash at record time instead attached verdicts to wording the Verifier never saw whenever a claim
    // was corrected before its verdict was recorded (flaskbb scored run, bug 2).
    else if (!String(item.hash ?? '').trim()) problems.push(`${item.id}: the verdict does not echo the packet "hash" it judged, so nobody can say which wording it decides. Copy "hash" from the packet into the answer.`);
    else if (verdictProofProblem(project, c, item, map)) problems.push(`${item.id}: ${verdictProofProblem(project, c, item, map)}`);
    else {
      // A citation fix changes the claim's hash, so it would wipe out another Verifier's "no". It waits for that first.
      const fix = claimState(c, store.verdicts[item.id], project).dispute ? null : citationFix(project, item, map);
      if (fix) pendingFixes.push({ id: item.id, fix, item });
      const entry = { hash: item.hash, verdict: item.verdict, reason: item.reason, decided_by: item.decided_by ?? null, model, agent, answer: answerId, said: item.reason, searched: item.searched ?? [], at: new Date().toISOString() };
      const entries = entriesOf(store.verdicts[item.id]);
      // The same agent, or the same words, must not count as a second independent pass.
      if (entries.some((e) => e.hash === entry.hash && e.verdict === entry.verdict && (e.agent === agent || (e.reason === entry.reason && e.decided_by === entry.decided_by)))) {
        console.log(`ALREADY RECORDED  ${item.id}: this agent, or this exact verdict, is already recorded; a second pass must be an independent judgment.`);
        continue;
      }
      store.verdicts[item.id] = { entries: [...entries, entry] };
      if (item.hash !== c.hash) console.log(`NOTE  ${item.id}: judged an older wording than the claim has now; it will be verified again for its current wording.`);
      stored += 1;
    }
  }
  if (pendingFixes.length) {
    // The auto-fix upgrades a "partly" to "supported" only when the claim still is exactly what the Verifier judged
    // (the echoed hash is the pre-fix claim's hash). Otherwise the Verifier never saw this wording: the corrected
    // citation is still applied, but the verdict keeps the echoed hash, so the claim is verified again.
    const preFix = new Map([...claims].map(([id, c]) => [id, c.hash]));
    for (const { id, fix } of pendingFixes) fixes[id] = [...(fixes[id] ?? []).filter((e) => JSON.stringify(e) !== JSON.stringify(fix)), fix];
    writeJson(p.fixes, fixes);
    claims = new Map(collectClaims(project).map((c) => [c.id, c]));
    for (const { id, fix, item } of pendingFixes) {
      if (item.hash === preFix.get(id)) {
        // The upgrade replaces the "partly" entry it subsumes (same judgment, citation repaired); any independent
        // verdicts from other passes are kept.
        const entries = entriesOf(store.verdicts[id]).filter((e) => !(e.hash === item.hash && e.verdict === item.verdict && e.decided_by === (item.decided_by ?? null)));
        entries.push({ hash: claims.get(id).hash, verdict: 'supported', reason: `Citation corrected automatically to ${fix.file}:${fix.line}, where the quote was found. The Verifier said: ${item.reason}`, decided_by: item.decided_by, model, agent, answer: answerId, said: item.reason, citation_fixed: true, judged: item.hash, fix, at: new Date().toISOString() });
        store.verdicts[id] = { entries };
        fixed += 1;
      }
    }
  }
  writeJson(p.verdicts, store);
  problems.forEach((x) => console.log(`SKIPPED  ${x}`));
  console.log(`Recorded ${stored} verdicts (${model} model)${fixed ? `; ${fixed} citations corrected automatically and accepted` : ''}.`);
  return problems.length ? 1 : 0;
}

function status(project) {
  const problems = verificationProblems(project);
  problems.forEach((x) => console.log(`OPEN  ${x}`));
  console.log(problems.length ? `${problems.length} claims are not yet verified as supported.` : 'Every claim is verified as supported.');
  return problems.length ? 1 : 0;
}

// The owner's machine, with the claude command signed in. Each batch is a separate process with read-only tools,
// and reading architecture/ is denied, so the Verifier cannot see where the claims came from.
// The models behind "fast" and "strong" for the claude command.
const CLI_MODELS = { fast: 'sonnet', strong: 'opus' };

function runCli(project, { model = 'fast' } = {}) {
  const dir = arch(project).dir;
  if (!fs.existsSync(dir)) return console.log('Run prepare first.'), 1;
  const instructions = fs.readFileSync(path.join(SKILL_DIR, 'agents', 'verifier.md'), 'utf8');
  let failed = 0;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const batch = path.join(dir, name);
    // The batch goes in on standard input. It lies in architecture/verify/, which the Verifier may not read, so naming
    // the file made every real Verifier stop with nothing judged.
    const prompt = `Judge every packet in the batch given on standard input. The project folder is: ${path.resolve(project)}\nReply with only the JSON array.`;
    const result = spawnSync('claude', ['-p', prompt, '--append-system-prompt', instructions, '--allowedTools', 'Read', 'Grep', 'Glob', 'WebFetch', '--disallowedTools', 'Bash', 'Edit', 'Write', 'Read(./architecture/**)', '--output-format', 'json', '--model', CLI_MODELS[model]], { cwd: project, input: fs.readFileSync(batch, 'utf8'), encoding: 'utf8', maxBuffer: 20_000_000 });
    if (result.status !== 0) {
      console.log(`${name}: the claude command failed: ${(result.stderr || result.stdout).trim().split('\n')[0]}`);
      failed += 1;
      continue;
    }
    const out = path.join(dir, `${name}.answer.txt`);
    // Each process is one session, and its id is the agent id.
    let reply;
    try {
      reply = JSON.parse(result.stdout);
      if (!reply.session_id) throw new Error('no session_id');
      parseAnswer(String(reply.result ?? ''));
    } catch (error) {
      console.log(`${name}: the claude command's answer cannot be read: ${error.message}`);
      failed += 1;
      continue;
    }
    fs.writeFileSync(out, reply.result);
    failed += record(project, out, { model, agent: reply.session_id });
  }
  return failed ? 1 : 0;
}

function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--project');
  const project = path.resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const opt = (name) => (argv.indexOf(name) >= 0 ? argv[argv.indexOf(name) + 1] : null);
  const model = opt('--model') ?? undefined;
  if (model && !MODELS.includes(model)) return console.log(`--model must be one of ${MODELS.join(', ')}.`), 2;
  const args = argv.filter((a, i) => !a.startsWith('--') && !['--project', '--area', '--model', '--agent'].includes(argv[i - 1]));
  switch (args[0]) {
    case 'prepare': return prepare(project, { area: opt('--area'), model: model ?? 'fast' });
    case 'record': return args[1] ? record(project, args[1], { model: model ?? 'strong', agent: opt('--agent') }) : (console.log('Give the answer file: record FILE --agent ID'), 2);
    case 'status': return status(project);
    case 'run-cli': return runCli(project, { model: model ?? 'fast' });
    default:
      console.log('Commands: prepare, record FILE, status, run-cli. Add --project DIR for another folder.');
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
