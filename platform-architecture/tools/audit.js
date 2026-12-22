#!/usr/bin/env node
// audit.js: draws the audit sample and computes the score, so the agent that ran the skill does neither.
//
//   node tools/audit.js sample --project DIR --out DIR --planted FILE [--n 30] [--kind behaviour --all-effects --others 30] [--ids FILE]
//   node tools/audit.js score  --project DIR --out DIR A.json B.json [C.json]
//                                [--owner-allows-same-model]   with --writer-model NAME --auditor-model NAME
//   node tools/audit.js plants    --project DIR --out DIR --planted FILE [--old-claims]              unlabelled, for a checker
//   node tools/audit.js plants-ok --project DIR --out DIR --planted FILE [--old-claims] CHECK.json   are the traps fair?
//   node tools/audit.js doctor  --project OLD --out DIR --ids FILE --parts A,B    can this run folder be used? No agents needed
//   node tools/audit.js interview --project OLD --out COPY --product NAME         the owner's words, without the old judgments
//   node tools/audit.js research  --project COPY --out DIR                        check what the Researcher wrote
//   node tools/audit.js misses-list --project COPY --out DIR                      what the Miss Hunters found, for the judges
//   node tools/audit.js misses  --project COPY --out DIR                          was a high problem missed?
//   node tools/audit.js old     --project OLD --out DIR --parts AREA-a,AREA-b     the old findings, for the meaning check
//   node tools/audit.js kept    --project NEW --out DIR                           what is still true and matters, beside the new claims
//   node tools/audit.js meaning --project NEW --out DIR                           did anything important get lost?
//
// sample: the order comes from a hash of all the claims, so nobody picks a seed. Writes packets.json (for the auditors:
//         no real ids, no verdicts) and KEY.json (never shown to an auditor).
// planted FILE: {"false": [{part, scope, claim, evidence}], "true": [...]}, ten of each. scope is left out with --ids.
// score: needs two auditors; a third for the claims they disagree on. Prints and saves score.json.
// Exit code of score: 0 = pass, 1 = fail, 2 = the audit is void or incomplete.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { collectClaims, makePacket, parseAnswer, verificationProblems } from '../zi-platform/scripts/verify_claims.js';
import { SCOPES } from '../zi-platform/scripts/scope.js';

const PLANTED = 10;
const PLANTED_EFFECTS = 3;
const MAX_VOID_PLANTS = 2;
// How many of the medium findings must keep their meaning. Every high one must. The owner may change it before a run.
const MEDIUM_KEPT = 0.8;
// One true claim called wrong can be a fair disagreement. Two show an auditor too strict to trust.
const MAX_FALSE_ALARMS = 1;
const PASS_RATE = 0.95;

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`); };
const sha = (v) => crypto.createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
const argv = process.argv.slice(2);
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const stop = (message) => { console.log(message); process.exit(2); };

// The planted claims, written the way real ones are.
function plantedRows(project, planted, ids, all) {
  const rows = [];
  const areas = path.join(project, 'architecture', 'data', 'areas');
  const planFile = path.join(project, 'architecture', 'data', 'reading-plan.json');
  const filesOf = (part) => {
    const file = fs.existsSync(areas) ? fs.readdirSync(areas).filter((f) => f.startsWith('AREA-')).map((f) => readJson(path.join(areas, f))).find((a) => a.parts.some((p) => p.id === part)) : null;
    return file && fs.existsSync(planFile) ? readJson(planFile).parts.find((p) => p.id === file.area)?.files : null;
  };
  // A planted claim is given the same opening as a real one, or an auditor could tell them apart.
  for (const k of ['false', 'true']) {
    planted[k].forEach((x, i) => {
      const where = `planted ${k} ${i + 1}`;
      if (!/^PART-/.test(x.part ?? '') || (x.scope && !SCOPES[x.scope])) stop(`${where}: needs "part".`);
      for (const e of x.evidence ?? []) {
        const f = path.join(project, String(e.file));
        const line = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n')[e.line - 1] : undefined;
        if (e.type !== 'code' || !e.quote || !line?.includes(e.quote)) stop(`${where}: its quote is not at ${e.file}:${e.line}.`);
      }
      if (!x.evidence?.length) stop(`${where}: no evidence.`);
      const facts = (x.follows_from ?? []).map((id) => all.find((c) => c.id === id && c.kind.startsWith('behaviour')) ?? stop(`${where}: follows_from names ${id}, which is not a fact here.`));
      const context = facts.length ? [{ type: 'context', follows_from: facts.map((f) => ({ id: f.id, fact: f.claim })) }] : [];
      const searches = (x.searches ?? []).map((s) => ({ type: 'search', text: s.text, hits: s.hits }));
      const files = !ids && x.scope === 'part' ? filesOf(x.part) ?? stop(`${where}: ${x.part} is in no part that was read.`) : null;
      const reach = files ? [{ type: 'context', files_of_this_part: files }] : [];
      rows.push({ id: `planted-${k}-${i}`, type: k, group: null, claim: `${x.part}${x.scope ? ` (${SCOPES[x.scope]})` : ''}: ${x.claim}${x.consequence ? ` Consequence: ${x.consequence}` : ''}`, evidence: [...context, ...makePacket(project, { id: 'x', kind: 'x', claim: x.claim, evidence: x.evidence }).evidence, ...searches, ...reach] });
    });
  }
  return rows;
}

// A trap must be fair. A planter once wrote "the search matches titles" as false because it also matches names; it is
// true, and two good auditors were thrown out for saying so. A checker that does not know the labels judges each one.
const plantOrder = (rows, seed) => [...rows].sort((a, b) => (sha(seed + a.id) < sha(seed + b.id) ? -1 : 1)).map((r, i) => ({ ...r, n: `P${String(i + 1).padStart(2, '0')}` }));
function readPlants(project) {
  const file = opt('--planted') ?? stop('Add --planted FILE.');
  const planted = readJson(file);
  for (const k of ['false', 'true']) if (planted[k]?.length !== PLANTED) stop(`The planted file needs ${PLANTED} "${k}" claims.`);
  const seed = sha(planted);
  return { seed, rows: plantOrder(plantedRows(project, planted, argv.includes('--old-claims'), collectClaims(project)), seed) };
}
function plants(project, out) {
  const { rows } = readPlants(project);
  writeJson(path.join(out, 'plant-check.json'), rows.map(({ n, claim, evidence }) => ({ id: n, claim, evidence })));
  console.log(`${rows.length} claims in plant-check.json, with no labels.`);
}
function plantsOk(project, out, files) {
  const { seed, rows } = readPlants(project);
  const key = { rows: rows.map((r) => ({ id: r.n, claim: r.claim, sources: ['code'] })) };
  const { map, problems } = readAuditor(project, files[0] ?? stop('Add the checker\'s answer file.'), key, false);
  if (problems.length) stop(`INCOMPLETE:\n${problems.join('\n')}`);
  const unfair = rows.filter((r) => map.get(r.n).verdict !== (r.type === 'false' ? 'wrong' : 'correct'));
  if (unfair.length) {
    unfair.forEach((r) => console.log(`REPLACE  ${r.id}: planted as ${r.type}, but the checker says ${map.get(r.n).verdict}: ${map.get(r.n).reason}`));
    stop(`${unfair.length} planted claims are not clear enough. The planter replaces them, and all are checked again.`);
  }
  writeJson(path.join(out, 'plants-ok.json'), { planted: seed });
  console.log('All planted claims are fair.');
}

function sample(project, out) {
  if (fs.existsSync(path.join(out, 'KEY.json'))) stop('A sample was already drawn here. It is drawn once; a second draw would be choosing.');
  const all = collectClaims(project).filter((c) => c.id !== 'SUMMARY');
  const seed = sha(all.map((c) => [c.id, c.hash]));
  const group = (c) => (c.kind.startsWith('behaviour') ? 'behaviour' : c.kind.startsWith('effect') ? 'effect' : 'other');
  const order = (list) => [...list].sort((a, b) => (sha(seed + a.id) < sha(seed + b.id) ? -1 : 1));
  const ids = opt('--ids') ? new Set(readJson(opt('--ids'))) : null;
  const pool = all.filter((c) => (ids ? ids.has(c.id) : !opt('--kind') || c.kind.startsWith(opt('--kind'))));
  if (ids && pool.length !== ids.size) stop(`Only ${pool.length} of the ${ids.size} ids are claims in this project.`);
  // Whole findings are fewer than bare facts. In a pilot, all of them are judged when there are 15 to 30.
  const wanted = Number(opt('--n') ?? 30);
  const n = ids ? pool.length : argv.includes('--pilot') && pool.length >= 15 ? Math.min(pool.length, wanted) : wanted;
  if (pool.length < n) stop(`Only ${pool.length} claims to draw from; ${n} are needed.`);
  const effects = argv.includes('--all-effects') ? all.filter((c) => group(c) === 'effect') : [];
  if (argv.includes('--all-effects') && !effects.length) stop('There are no effects to judge. The facts have no meaning attached; the run is not ready to be scored.');
  // Every other kind of claim: 7 of the first 16 failures were not behaviour claims. The kinds take turns, so a large
  // easy kind cannot fill the sample. The owner's topics repeat the owner's words and are left out.
  const others = [];
  if (opt('--others')) {
    const kindOf = (c) => c.kind.replace(/ \(.*/, '');
    const byKind = new Map();
    for (const c of order(all.filter((x) => group(x) === 'other' && kindOf(x) !== 'owner topic'))) byKind.set(kindOf(c), [...(byKind.get(kindOf(c)) ?? []), c]);
    while (others.length < Number(opt('--others')) && [...byKind.values()].some((l) => l.length)) for (const l of byKind.values()) if (l.length && others.length < Number(opt('--others'))) others.push(l.shift());
    const least = argv.includes('--pilot') ? 10 : 20;
    if (others.length < least) stop(`Only ${others.length} claims of other kinds; at least ${least} are needed.`);
    console.log(`Other kinds: ${[...new Set(others.map(kindOf))].map((k) => `${k} ${others.filter((c) => kindOf(c) === k).length}`).join(', ')}`);
  }
  // Old records are judged as they were. A new one must have every claim verified first.
  if (!ids) {
    const open = verificationProblems(project);
    if (open.length) stop(`${open.length} claims are still open, for example ${open[0]}`);
  }
  const planted = readJson(opt('--planted') ?? stop('Add --planted FILE.'));
  for (const k of ['false', 'true']) if (planted[k]?.length !== PLANTED) stop(`The planted file needs ${PLANTED} "${k}" claims.`);
  // Real findings carry a consequence, so half of the planted ones must, or an auditor could tell them apart.
  if (!ids && pool.some((c) => c.claim.includes(' Consequence: '))) for (const k of ['false', 'true']) if (planted[k].filter((x) => x.consequence).length < PLANTED / 2) stop(`At least ${PLANTED / 2} of the planted "${k}" claims need a "consequence".`);
  const okFile = path.join(out, 'plants-ok.json');
  if (!fs.existsSync(okFile) || readJson(okFile).planted !== sha(planted)) stop('These planted claims have not been checked. Run plants, then plants-ok.');
  const drawn = order(pool).slice(0, n);
  const rows = [...drawn, ...effects.filter((e) => !drawn.includes(e)), ...others.filter((e) => !drawn.includes(e))].map((c) => ({ id: c.id, type: 'real', group: group(c), claim: c.claim, evidence: c.evidence }));
  if (effects.length) {
    for (const k of ['false', 'true']) if (planted[k].filter((x) => x.follows_from?.length).length < PLANTED_EFFECTS) stop(`At least ${PLANTED_EFFECTS} of the planted "${k}" claims must be effects, with "follows_from". Otherwise nobody tests the auditors on effects.`);
  }
  rows.push(...plantedRows(project, planted, Boolean(ids) || argv.includes('--old-claims'), all));
  const mixed = order(rows).map((r, i) => ({ n: `C${String(i + 1).padStart(3, '0')}`, ...r }));
  writeJson(path.join(out, 'packets.json'), mixed.map(({ n: id, claim, evidence }) => ({ id, claim, evidence })));
  writeJson(path.join(out, 'KEY.json'), { seed, claims_total: all.length, needs: [...(argv.includes('--kind') ? [opt('--kind')] : []), ...(effects.length ? ['effect'] : []), ...(others.length ? ['other'] : [])], rows: mixed.map(({ n: id, id: real, type, group: g, claim, evidence }) => ({ id, real, type, group: g, claim, sources: [...new Set(evidence.map((e) => e.type))] })) });
  console.log(`${n} claims of ${pool.length}, ${rows.length - n - 2 * PLANTED} more effects and other claims, and ${2 * PLANTED} planted ones, in packets.json. Seed ${seed.slice(0, 12)}. Never give KEY.json to an auditor.`);
}

function readAuditor(project, file, key, partial) {
  const map = new Map(parseAnswer(fs.readFileSync(file, 'utf8')).map((a) => [a.id, a]));
  const problems = [];
  for (const row of key.rows) {
    const a = map.get(row.id);
    if (!a) { if (!partial) problems.push(`${row.id}: no verdict`); continue; }
    if (!['correct', 'wrong'].includes(a.verdict)) problems.push(`${row.id}: the verdict must be correct or wrong`);
    if (!String(a.reason ?? '').trim()) problems.push(`${row.id}: no reason`);
    if (a.verdict === 'wrong' && (!a.failing_words || !row.claim.includes(a.failing_words))) problems.push(`${row.id}: "wrong" must copy the exact failing_words from the claim`);
    const m = String(a.decided_by ?? '').match(/^([^:]+):(\d+)$/);
    // "owner", "web" and "search" are proof just for claims that rest on them; anything about code needs a line.
    const other = row.sources.includes('code') ? [] : [...['owner', 'web'].filter((x) => row.sources.includes(x)), ...(row.sources.includes('owner') || row.sources.includes('web') ? [] : ['search'])];
    if (!m) { if (!other.includes(a.decided_by)) problems.push(`${row.id}: decided_by must be file:line${other.map((x) => ` or "${x}"`).join('')}`); continue; }
    const f = path.resolve(project, m[1]);
    const line = f.startsWith(path.resolve(project) + path.sep) && fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n')[m[2] - 1] : undefined;
    if (line === undefined || String(a.quote ?? '').trim().length < 4 || !line.includes(a.quote)) problems.push(`${row.id}: the quote is not at ${a.decided_by}`);
  }
  return { map, problems };
}

function score(project, out, files) {
  const key = readJson(path.join(out, 'KEY.json'));
  const models = [opt('--writer-model'), opt('--auditor-model')];
  if (models.includes(null)) stop('Add --writer-model and --auditor-model, the real names of the models used.');
  // Two auditors may be two models, named with a comma. One of them must differ from the writers.
  const names = (x) => x.toLowerCase().split(',').map((y) => y.trim());
  const same = names(models[1]).every((x) => names(models[0]).includes(x));
  if (same && !argv.includes('--owner-allows-same-model')) stop('VOID: the auditors are the same model as the writers, so they may share its mistakes. Use another model, or ask the owner.');
  if (files.length < 2) stop('Two auditors are needed.');
  if (new Set(files.map((f) => sha(fs.readFileSync(f, 'utf8')))).size !== files.length) stop('VOID: two auditors gave the same file.');
  const [a, b, c] = files.map((f, i) => readAuditor(project, f, key, i === 2));
  const bad = [a, b, c].flatMap((x, i) => (x?.problems ?? []).map((p) => `auditor ${i + 1}, ${p}`));
  if (bad.length) stop(`INCOMPLETE:\n${bad.join('\n')}`);
  // A planted claim shown to be unfair after the draw is left out for everyone, with its proof on record.
  const voidFile = path.join(out, 'void-plants.json');
  const voided = fs.existsSync(voidFile) ? readJson(voidFile) : [];
  const plantedIds = new Set(key.rows.filter((r) => r.type !== 'real').map((r) => r.id));
  if (voided.length > MAX_VOID_PLANTS || voided.some((v) => !plantedIds.has(v.id) || !String(v.reason ?? '').trim() || !v.by)) stop(`void-plants.json: at most ${MAX_VOID_PLANTS}, each a planted id with "reason" and "by".`);
  const left = new Set(voided.map((v) => v.id));
  if (left.size) console.log(`Left out as unfair traps: ${[...left].join(', ')}`);
  const voids = [a, b].flatMap((x, i) => {
    const missed = key.rows.filter((r) => r.type === 'false' && !left.has(r.id) && x.map.get(r.id).verdict === 'correct');
    const alarms = key.rows.filter((r) => r.type === 'true' && !left.has(r.id) && x.map.get(r.id).verdict === 'wrong');
    return [...(missed.length ? [`VOID: auditor ${i + 1} passed ${missed.length} planted false claims (${missed.map((r) => r.id).join(', ')}).`] : []), ...(alarms.length > MAX_FALSE_ALARMS ? [`VOID: auditor ${i + 1} failed ${alarms.length} planted true claims (${alarms.map((r) => r.id).join(', ')}).`] : [])];
  });
  if (voids.length) stop(`${voids.join('\n')}\nAuditors not named here are valid. Use a new auditor for each one that is.`);
  const real = key.rows.filter((r) => r.type === 'real');
  const split = real.filter((r) => a.map.get(r.id).verdict !== b.map.get(r.id).verdict);
  const open = split.filter((r) => !c?.map.has(r.id));
  if (open.length) stop(`INCOMPLETE: a third auditor must judge ${open.map((r) => r.id).join(', ')}. Do not say that others disagreed.`);
  const final = (r) => (split.includes(r) ? c : a).map.get(r.id);
  const count = (rows) => ({ correct: rows.filter((r) => final(r).verdict === 'correct').length, total: rows.length });
  const all = count(real);
  const beh = count(real.filter((r) => r.group === 'behaviour'));
  const effect = count(real.filter((r) => r.group === 'effect'));
  const other = count(real.filter((r) => r.group === 'other'));
  const needs = key.needs ?? [];
  const ok = (x, name) => (x.total ? x.correct / x.total >= PASS_RATE : !needs.includes(name));
  const result = { pass: ok(all, 'all') && ok(beh, 'behaviour') && ok(effect, 'effect') && (!needs.includes('other') || ok(other, 'other')), models, same_model: same, void_plants: voided, all, behaviour: beh, effect, other, disagreements: split.length, seed: key.seed, wrong: real.filter((r) => final(r).verdict === 'wrong').map((r) => ({ ...final(r), id: r.real, packet: r.id })), files: files.map((f) => ({ file: path.basename(f), sha256: sha(fs.readFileSync(f, 'utf8')) })) };
  writeJson(path.join(out, 'score.json'), result);
  const pct = (x) => (x.total ? `${x.correct}/${x.total} = ${(100 * x.correct / x.total).toFixed(1)}%` : 'none');
  console.log(`${result.pass ? 'PASS' : 'FAIL'}  all ${pct(all)}; behaviour ${pct(beh)}; effects ${pct(effect)}; other kinds ${pct(other)}; ${split.length} settled by the third auditor`);
  process.exit(result.pass ? 0 : 1);
}

// ---------- the meaning check ----------

// The old findings about the files of these parts: behaviour answers, problems and gap findings.
function old(project, out) {
  const parts = String(opt('--parts') ?? stop('Add --parts AREA-a,AREA-b.')).split(',');
  const plan = readJson(path.join(project, 'architecture', 'data', 'reading-plan.json')).parts.filter((p) => parts.includes(p.id));
  if (plan.length !== parts.length) stop('A part is not in reading-plan.json.');
  const inside = new Set(plan.flatMap((p) => p.files));
  const only = opt('--only')?.split(',');
  const rows = collectClaims(project).filter((c) => (!only || only.includes(c.id.split('-')[0])) && (c.kind.startsWith('behaviour') ? parts.includes(c.area) : c.kind === 'problem' || c.kind.startsWith('gap finding')) && c.raw.some((e) => inside.has(e.file)));
  if (!rows.length) stop('There are no old findings for these parts.');
  writeJson(path.join(out, 'old-findings.json'), rows.map((c) => ({ id: c.id, finding: c.claim, evidence: c.raw.filter((e) => e.type === 'code') })));
  console.log(`${rows.length} old findings in old-findings.json.`);
}

const LEVELS = ['high', 'medium', 'low'];
// Two agents judge the old findings apart. A finding stays in the check if either calls it true, at the higher
// importance: one agent waving findings away cannot make the check pass.
function judgedOld(out) {
  const rows = readJson(path.join(out, 'old-findings.json'));
  const texts = ['old-judged-1.json', 'old-judged-2.json'].map((f) => (fs.existsSync(path.join(out, f)) ? fs.readFileSync(path.join(out, f), 'utf8') : stop(`INCOMPLETE: ${f} is missing.`)));
  if (texts[0] === texts[1]) stop('VOID: the two agents gave the same file.');
  const judges = texts.map((t) => new Map(parseAnswer(t).map((a) => [a.id, a])));
  judges.forEach((answers, k) => {
    const bad = rows.filter((r) => { const a = answers.get(r.id); return !a || typeof a.true !== 'boolean' || !LEVELS.includes(a.importance) || !String(a.meaning ?? '').trim() || !String(a.reason ?? '').trim(); });
    if (bad.length) stop(`INCOMPLETE: old-judged-${k + 1}.json needs true, importance, meaning and reason for ${bad.map((r) => r.id).join(', ')}`);
  });
  const kept = rows.flatMap((r) => {
    const yes = judges.map((x) => x.get(r.id)).filter((a) => a.true).sort((a, b) => LEVELS.indexOf(a.importance) - LEVELS.indexOf(b.importance));
    return yes.length && yes[0].importance !== 'low' ? [{ ...r, ...yes[0] }] : [];
  });
  if (!kept.length) stop('INCOMPLETE: no old finding is true and matters, so there is nothing to check. Tell the owner.');
  return kept;
}
const newClaims = (project) => collectClaims(project).filter((c) => /^(behaviour|effect|gap finding|problem)/.test(c.kind));

function kept(project, out) {
  const rows = judgedOld(out);
  writeJson(path.join(out, 'meaning.json'), { old: rows.map(({ id, meaning, importance }) => ({ id, meaning, importance })), new: newClaims(project).map((c) => ({ id: c.id, claim: c.claim })) });
  console.log(`${rows.length} old findings are true and matter. They are in meaning.json beside the new claims.`);
}

function meaning(project, out) {
  const rows = judgedOld(out);
  const ids = new Set(newClaims(project).map((c) => c.id));
  const answers = new Map(parseAnswer(fs.readFileSync(path.join(out, 'meaning-judged.json'), 'utf8')).map((a) => [a.id, a]));
  const bad = rows.filter((r) => { const a = answers.get(r.id); return !a || !['kept', 'partly', 'lost'].includes(a.verdict) || (a.verdict !== 'lost' && (!a.new_ids?.length || a.new_ids.some((x) => !ids.has(x)))) || (a.verdict !== 'kept' && !a.missing); });
  if (bad.length) stop(`INCOMPLETE: meaning-judged.json needs a verdict, real new_ids, and what is missing, for ${bad.map((r) => r.id).join(', ')}`);
  const gone = rows.filter((r) => answers.get(r.id).verdict !== 'kept').map((r) => ({ id: r.id, importance: r.importance, meaning: r.meaning, ...answers.get(r.id) }));
  const high = gone.filter((r) => r.importance === 'high');
  const medium = rows.filter((r) => r.importance === 'medium').length;
  const mediumKept = medium - (gone.length - high.length);
  // Two different failures. "Partly": the finding is there without its point, which is lost meaning. "Lost": another
  // Reader did not report it at all, which is coverage. Two careful Readers never report the same medium findings, so
  // meaning is judged on the ones both reported, and coverage is shown beside it.
  const mediumSeen = medium - gone.filter((r) => r.importance === 'medium' && r.verdict === 'lost').length;
  const pass = !high.length && (!medium || (mediumSeen > 0 && mediumKept / mediumSeen >= MEDIUM_KEPT));
  writeJson(path.join(out, 'meaning-score.json'), { pass, medium: { kept: mediumKept, reported: mediumSeen, total: medium }, important: rows.length, kept: rows.length - gone.length, not_kept: gone });
  gone.forEach((r) => console.log(`${r.verdict.toUpperCase()}  ${r.id} (${r.importance}): ${r.meaning} Missing: ${r.missing}`));
  console.log(`${pass ? 'PASS' : 'FAIL'}  high ${rows.length - medium - high.length}/${rows.length - medium}; medium kept ${mediumKept} of the ${mediumSeen} reported (at least ${100 * MEDIUM_KEPT}% needed); coverage ${mediumSeen}/${medium}`);
  process.exit(pass ? 0 : 1);
}

// ---------- can a saved run be used? ----------

function doctor(project) {
  const problems = [];
  const need = ['map.json', 'scan.json', 'today.json', 'data/reading-plan.json', 'data/phase-1.json', 'data/verification.json'];
  for (const f of need) if (!fs.existsSync(path.join(project, 'architecture', f))) problems.push(`architecture/${f} is missing`);
  if (problems.length) stop(`NOT USABLE:\n${problems.join('\n')}`);
  const claims = collectClaims(project);
  const have = new Set(claims.map((c) => c.id));
  const ids = readJson(opt('--ids') ?? stop('Add --ids FILE.'));
  for (const id of ids) if (!have.has(id)) problems.push(`${id} is not a claim here`);
  if (new Set(ids).size !== 30) problems.push(`${new Set(ids).size} different ids, not 30`);
  const plan = readJson(path.join(project, 'architecture', 'data', 'reading-plan.json')).parts;
  for (const id of String(opt('--parts') ?? '').split(',')) {
    const part = plan.find((p) => p.id === id);
    if (!part) { problems.push(`${id} is not in reading-plan.json. The parts are: ${plan.map((p) => p.id).join(', ')}`); continue; }
    const gone = part.files.filter((f) => !fs.existsSync(path.join(project, f)));
    if (gone.length) problems.push(`${id}: ${gone.length} of its files are not in the project, for example ${gone[0]}`);
    console.log(`${id}: ${part.files.length} files, ${claims.filter((c) => c.area === id && c.kind.startsWith('behaviour')).length} old behaviour claims`);
  }
  const stale = claims.flatMap((c) => (c.raw ?? []).filter((e) => e.type === 'code').map((e) => ({ c, e }))).filter(({ e }) => !fs.existsSync(path.join(project, e.file)));
  if (stale.length) problems.push(`${stale.length} citations name a file that is not here, for example ${stale[0].e.file}. Is the code at the audited commit?`);
  console.log(`${claims.length} claims; the sample holds ${Object.entries(ids.reduce((n, id) => { const k = id.split('-')[0]; return { ...n, [k]: (n[k] ?? 0) + 1 }; }, {})).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  if (problems.length) stop(`NOT USABLE:\n${problems.join('\n')}`);
  console.log('USABLE');
}

// The owner's words as they were said. How the old run judged them is left out, because that is judged again.
function interview(project, copy) {
  const data = readJson(path.join(project, 'architecture', 'data', 'phase-1.json'));
  const product = (data.reference_platforms ?? []).filter((r) => r.name.toLowerCase() === String(opt('--product')).toLowerCase());
  if (!product.length) stop(`The owner named: ${(data.reference_platforms ?? []).map((r) => r.name).join(', ')}. Add --product with one of them.`);
  const answers = data.owner_answers.map(({ clarity, clarity_reason, ...a }) => a);
  const topics = Object.fromEntries(Object.entries(data.topics ?? {}).filter(([, t]) => t.status === 'answered'));
  writeJson(path.join(copy, 'architecture', 'data', 'phase-1.json'), { project: data.project, owner_answers: answers, topics, reference_platforms: product, wishes: [], facts: [], open_questions: [], problems: [] });
  console.log(`${answers.length} owner answers and ${product[0].name} written to ${copy}.`);
}

async function research(project) {
  const { paths, researchProblems } = await import('../zi-platform/scripts/runner.js');
  const problems = await researchProblems(paths(project), readJson(path.join(project, 'architecture', 'data', 'phase-1.json')));
  problems.forEach((x) => console.log(`FAIL  ${x}`));
  console.log(problems.length ? `${problems.length} problems.` : 'PASS  research');
  process.exit(problems.length ? 1 : 0);
}

// ---------- was anything important missed? ----------

function missesList(project, out) {
  const rows = [];
  ['miss-1.json', 'miss-2.json', 'known-missed.json'].forEach((f, i) => {
    const file = path.join(out, f);
    if (!fs.existsSync(file)) stop(`${f} is missing.${i === 2 ? ' Write [] if the old report lists none for these parts.' : ''}`);
    const list = readJson(file);
    if (!Array.isArray(list)) stop(`${f} must be a list.`);
    list.forEach((x, n) => {
      const line = fs.existsSync(path.join(project, String(x.file))) ? fs.readFileSync(path.join(project, x.file), 'utf8').split('\n')[x.line - 1] : undefined;
      if (!x.title || !x.what || !x.quote || !line?.includes(x.quote)) stop(`${f}, item ${n + 1}: needs title, what, file, line, and a quote that is on that line.`);
      rows.push({ id: `M${i + 1}-${n + 1}`, title: x.title, what: x.what, file: x.file, line: x.line, quote: x.quote });
    });
  });
  writeJson(path.join(out, 'miss-list.json'), { found: rows, record: newClaims(project).map((c) => ({ id: c.id, claim: c.claim })) });
  console.log(`${rows.length} candidates in miss-list.json, beside the record.`);
}

function misses(project, out) {
  const { found } = readJson(path.join(out, 'miss-list.json'));
  const ids = new Set(newClaims(project).map((c) => c.id));
  const read = (n) => { const f = path.join(out, `miss-judged-${n}.json`); return fs.existsSync(f) ? new Map(parseAnswer(fs.readFileSync(f, 'utf8')).map((a) => [a.id, a])) : null; };
  const [a, b, c] = [1, 2, 3].map(read);
  if (!a || !b) stop('INCOMPLETE: miss-judged-1.json and miss-judged-2.json are needed.');
  const check = (x, id) => { const v = x.get(id); return v && typeof v.true === 'boolean' && LEVELS.includes(v.importance) && Array.isArray(v.covered_by) && v.covered_by.every((y) => ids.has(y)) && String(v.reason ?? '').trim(); };
  const bad = found.filter((r) => !check(a, r.id) || !check(b, r.id) || (c?.has(r.id) && !check(c, r.id)));
  if (bad.length) stop(`INCOMPLETE: each judge needs true, importance, covered_by (real ids, or []) and reason for ${bad.map((r) => r.id).join(', ')}`);
  const missed = (x, id) => { const v = x.get(id); return v.true && v.importance === 'high' && !v.covered_by.length; };
  const split = found.filter((r) => missed(a, r.id) !== missed(b, r.id));
  const open = split.filter((r) => !c?.has(r.id));
  if (open.length) stop(`INCOMPLETE: a third judge must settle ${open.map((r) => r.id).join(', ')}, in miss-judged-3.json. Do not say that others disagreed.`);
  const high = found.filter((r) => missed(split.includes(r) ? c : a, r.id));
  writeJson(path.join(out, 'miss-score.json'), { pass: !high.length, candidates: found.length, high_missed: high });
  high.forEach((r) => console.log(`MISSED  ${r.id} ${r.title} (${r.file}:${r.line})`));
  console.log(`${high.length ? 'FAIL' : 'PASS'}  ${high.length} high problems missed, of ${found.length} candidates`);
  process.exit(high.length ? 1 : 0);
}

const project = path.resolve(opt('--project') ?? stop('Add --project DIR.'));
const out = path.resolve(opt('--out') ?? stop('Add --out DIR.'));
const flags = new Set(['--project', '--out', '--planted', '--n', '--kind', '--ids', '--parts', '--others', '--product', '--writer-model', '--auditor-model', '--only']);
const files = argv.slice(1).filter((x, i, l) => !flags.has(x) && !flags.has(l[i - 1]) && !['--all-effects', '--old-claims', '--pilot', '--owner-allows-same-model'].includes(x));
if (argv[0] === 'sample') sample(project, out);
else if (argv[0] === 'score') score(project, out, files);
else if (argv[0] === 'old') old(project, out);
else if (argv[0] === 'kept') kept(project, out);
else if (argv[0] === 'meaning') meaning(project, out);
else if (argv[0] === 'plants') plants(project, out);
else if (argv[0] === 'plants-ok') plantsOk(project, out, files);
else if (argv[0] === 'doctor') doctor(project);
else if (argv[0] === 'interview') interview(project, out);
else if (argv[0] === 'research') await research(project);
else if (argv[0] === 'misses-list') missesList(project, out);
else if (argv[0] === 'misses') misses(project, out);
else stop('Commands: doctor, interview, research, sample, score, old, kept, meaning, misses-list, misses');
