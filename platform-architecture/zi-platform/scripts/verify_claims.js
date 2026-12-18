#!/usr/bin/env node
// verify_claims.js: has every claim been judged true by a Verifier that did not write it?
//
//   node verify_claims.js prepare        write batches of claims that still need a verdict, to architecture/verify/
//   node verify_claims.js record FILE    store the Verifier's answer for one batch (a JSON array, as agents/verifier.md asks)
//   node verify_claims.js status         list claims with no verdict, or with a verdict other than "supported"
//   node verify_claims.js run-cli        on the owner's machine: run each batch through `claude -p` and record it
//
// Every command takes --project DIR (default: the current folder).
// A verdict belongs to the exact packet it judged. If the claim or its evidence changes, the verdict no longer counts.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acceptedFindings } from './gaps.js';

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
  return { a, today: path.join(a, 'today.json'), data: path.join(a, 'data', 'phase-1.json'), map: path.join(a, 'map.json'), scan: path.join(a, 'scan.json'), verdicts: path.join(a, 'data', 'verification.json'), dir: path.join(a, 'verify') };
}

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
    if (e.type === 'context') return e;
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

export function collectClaims(project) {
  const p = arch(project);
  const today = readJson(p.today);
  const data = readJson(p.data);
  const map = readJson(p.map);
  const scan = readJson(p.scan);
  const ctx = { map, scan, withheld: withheldLines(map), answers: new Map((data?.owner_answers ?? []).map((a) => [a.id, a])) };
  const claims = [];
  // Two claims can share a natural id, such as two connections between the same parts (one reads, one writes).
  // Each gets its own id, so every claim has its own verdict and none is skipped.
  const used = new Map();
  const add = (id, kind, claim, evidence) => {
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    claims.push({ id: n === 1 ? id : `${id}#${n}`, kind, claim, evidence: describeEvidence(project, evidence, ctx) });
  };

  if (today) {
    for (const x of today.parts) add(x.id, 'part', `${x.name} (${x.kind}) exists. Its job: ${x.job}`, x.evidence);
    for (const x of today.connections) add(`CONN-${x.from}-${x.to}`, 'connection', `${x.from} ${x.kind} ${x.to}${x.what ? `: ${x.what}` : ''}`, x.evidence);
    for (const x of today.data) add(`DATA-${x.name}`, 'data', `${x.kind} "${x.name}"${x.fields?.length ? ` has fields: ${x.fields.join(', ')}` : ''}${x.private ? '. It holds private data' : ''}`, x.evidence);
    today.hosting.forEach((x, i) => add(`HOST-${i + 1}`, 'hosting', x.what, x.evidence));
    for (const action of today.key_actions) {
      action.steps.forEach((s, i) => add(`${action.id}.${i + 1}`, `workflow step (${action.type ?? 'workflow'}: ${action.name})`, `${s.part}: ${s.what}`, s.evidence));
    }
    for (const w of today.workflows_absent ?? []) add(`WFABS-${w.type}`, 'absent workflow', `This project has no ${w.type.replaceAll('_', ' ')} workflow. ${w.reason}`, w.evidence);
    for (const b of today.behaviour ?? []) add(b.id, `behaviour (${b.kind.replaceAll('_', ' ')}${b.none ? ', none' : ''}${b.unknown ? ', unknown' : ''})`, `${b.part}: ${b.statement}`, b.evidence);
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
      claims.push({ id: 'SUMMARY', kind: 'summary', claim: data.summary, evidence: [{ type: 'context', problems_found: serious, still_unknown: unknown }] });
    }
  }
  for (const c of claims) c.hash = sha({ kind: c.kind, claim: c.claim, evidence: c.evidence });
  return claims;
}

// ---------- verdicts ----------

function loadVerdicts(project) {
  return readJson(arch(project).verdicts) ?? { verdicts: {} };
}

export function verificationProblems(project) {
  const store = loadVerdicts(project).verdicts;
  const problems = [];
  for (const c of collectClaims(project)) {
    const v = store[c.id];
    if (!v || v.hash !== c.hash) problems.push(`${c.id}: not verified for its current wording and evidence. Run: verify_claims.js prepare`);
    else if (v.verdict !== 'supported') problems.push(`${c.id}: the Verifier said ${v.verdict.replace('_', ' ')}: ${v.reason}`);
  }
  return problems;
}

function prepare(project) {
  const p = arch(project);
  const store = loadVerdicts(project).verdicts;
  const pending = collectClaims(project).filter((c) => store[c.id]?.hash !== c.hash);
  fs.rmSync(p.dir, { recursive: true, force: true });
  const batches = [];
  for (let i = 0; i < pending.length; i += BATCH_SIZE) batches.push(pending.slice(i, i + BATCH_SIZE));
  batches.forEach((b, i) => writeJson(path.join(p.dir, `batch-${String(i + 1).padStart(2, '0')}.json`), { project: path.resolve(project), packets: b }));
  if (!batches.length) {
    console.log('Every claim already has a verdict for its current wording and evidence.');
    return 0;
  }
  console.log(`${pending.length} claims need a verdict, in ${batches.length} batches in architecture/verify/.`);
  console.log(`For each batch, start one fresh agent with the instructions in ${path.join(SKILL_DIR, 'agents', 'verifier.md')}, the batch file and the project folder.`);
  console.log('Save its JSON answer to a file, then run: verify_claims.js record FILE');
  console.log('Or, where the claude command is signed in, run: verify_claims.js run-cli');
  return 0;
}

export function parseAnswer(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end < start) throw new Error('no JSON array found in the answer');
  const list = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(list)) throw new Error('the answer is not a list');
  return list;
}

function record(project, file) {
  const answer = parseAnswer(fs.readFileSync(file, 'utf8'));
  const claims = new Map(collectClaims(project).map((c) => [c.id, c]));
  const store = loadVerdicts(project);
  const problems = [];
  let stored = 0;
  for (const item of answer) {
    const c = claims.get(item?.id);
    if (!c) problems.push(`${item?.id}: no such claim now. Run prepare again.`);
    else if (!VERDICTS.includes(item.verdict)) problems.push(`${item.id}: "${item.verdict}" is not one of ${VERDICTS.join(', ')}`);
    else if (!String(item.reason ?? '').trim()) problems.push(`${item.id}: the verdict has no reason`);
    else {
      store.verdicts[item.id] = { hash: c.hash, verdict: item.verdict, reason: item.reason, decided_by: item.decided_by ?? null, at: new Date().toISOString() };
      stored += 1;
    }
  }
  writeJson(arch(project).verdicts, store);
  problems.forEach((x) => console.log(`SKIPPED  ${x}`));
  console.log(`Recorded ${stored} verdicts.`);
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
function runCli(project) {
  const dir = arch(project).dir;
  if (!fs.existsSync(dir)) return console.log('Run prepare first.'), 1;
  const instructions = fs.readFileSync(path.join(SKILL_DIR, 'agents', 'verifier.md'), 'utf8');
  let failed = 0;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const batch = path.join(dir, name);
    const prompt = `Judge every packet in this batch file: ${batch}\nThe project folder is: ${path.resolve(project)}\nReply with only the JSON array.`;
    const result = spawnSync('claude', ['-p', prompt, '--append-system-prompt', instructions, '--allowedTools', 'Read', 'Grep', 'Glob', 'WebFetch', '--disallowedTools', 'Bash', 'Edit', 'Write', 'Read(./architecture/**)', '--output-format', 'text'], { cwd: project, encoding: 'utf8', maxBuffer: 20_000_000 });
    if (result.status !== 0) {
      console.log(`${name}: the claude command failed: ${(result.stderr || result.stdout).trim().split('\n')[0]}`);
      failed += 1;
      continue;
    }
    const out = path.join(dir, `${name}.answer.txt`);
    fs.writeFileSync(out, result.stdout);
    failed += record(project, out);
  }
  return failed ? 1 : 0;
}

function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--project');
  const project = path.resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const args = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--project');
  switch (args[0]) {
    case 'prepare': return prepare(project);
    case 'record': return args[1] ? record(project, args[1]) : (console.log('Give the answer file: record FILE'), 2);
    case 'status': return status(project);
    case 'run-cli': return runCli(project);
    default:
      console.log('Commands: prepare, record FILE, status, run-cli. Add --project DIR for another folder.');
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
