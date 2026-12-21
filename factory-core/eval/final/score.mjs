// Frozen scorer of the factory final test v5 (docs/plans/factory-final-test-plan.md).
//   node score.mjs [--final /home/claude/final]     exit 0 scored, 1 void, 2 not frozen
//   node score.mjs --hashes                         the values frozen.json must hold
// NOT counted as changed code files:
//   tests      a folder test, tests, spec, e2e, __tests__ or testing; *.test.*, *.spec.*, *.integration-spec.*, *.e2e(-spec).*
//   stories    *.stories.*
//   docs       *.md, *.mdx, *.rst, *.adoc; LICENSE, CHANGELOG; a top-level docs/ or doc/ folder
//   lockfiles  *.lock, package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, bun.lockb, go.sum
//   snapshots  __snapshots__/, *.snap, *_snapshot.json
//   images     png jpg jpeg gif svg webp ico avif bmp
//   locale     data files under locales, locale, i18n, lang or messages; anything generated under them
//   ci, docker .github/; Dockerfile*, *.dockerfile; compose*.yml, docker-compose*.yml
// Choices where the plan is silent:
//   a rename is reported at its new path and matched by a locate entry for either path; Must hunks = hunks of files marked Must;
//   a missed triage control bars the AI-graded gates of 4_plan (triage has none of its own).
// Assumed shapes: tripwire.json {stage: {read: [path], items: [real id]}}; audit-targets.json [target or {target}].
// Reviewers and the auditor see opaque ids; private/controls.json {map: {viewId: realId}, controls} maps them back.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha, git, text, json, has, ratio, amount, median, pooled, realChange, evidenceChecker, riskRules, overclaims, report } from './score-helpers.mjs';

const HELPERS_SHA256 = 'bc5abf18d12bc600f8bf8d3b3d83d314d8f89a4c0f25a5f823043d95dd18ea41';
const HERE = dirname(fileURLToPath(import.meta.url));
const hashes = () => ({
  code_commit: git(HERE, 'rev-parse', 'HEAD').trim(),
  gates_sha256: sha(readFileSync(join(HERE, 'gates.json'))),
  scorer_sha256: sha(readFileSync(fileURLToPath(import.meta.url))),
  // sha256 of one "name sha256(content)" line per prompt file, sorted by name
  prompts_sha256: sha(readdirSync(join(HERE, 'prompts')).sort().map((n) => `${n} ${sha(readFileSync(join(HERE, 'prompts', n)))}\n`).join('')),
});
// ---- the graders ----
function graders(F, views, valid, missing) {
  const load = (p) => json(join(F, p)) ?? (missing.push(p), null);
  const reviews = { a: load('review/a.json'), b: load('review/b.json') };
  const sampled = new Set((load('review/audit-targets.json') ?? []).map((t) => t.target ?? t));
  const audit = load('review/audit.json') ?? [];
  // whose evidence an audit target is about: [real id, view id]
  const about = (target) => {
    const entry = target.match(/^([ab]):items\[(\d+)\]/);
    const view = entry ? reviews[entry[1]]?.items?.[entry[2]]?.id : target.match(/^claim:([^:]+):/)?.[1];
    return [views[view], view];
  };
  const answers = audit.filter((x) => sampled.has(x.target) && typeof x.upheld === 'boolean' && valid([x.evidence, x.counterexample], ...about(x.target)));
  const refutations = answers.filter((x) => x.upheld === false);
  const coverage = { answered: new Set(answers.map((x) => x.target)).size, targets: sampled.size };
  const stands = (...targets) => !refutations.some((x) => targets.includes(x.target));
  const item = (who, view, real) => {
    const i = reviews[who]?.items?.findIndex((r) => r.id === view) ?? -1;
    if (i < 0) { missing.push(`review ${who} of ${real}`); return { decision: () => ({ raw: 'absent', mark: 'absent' }), field: () => ({ raw: false, ok: false }) }; }
    const r = reviews[who].items[i], at = `${who}:items[${i}]`;
    return {
      entry: r,
      field: (name) => { const raw = r[name] === true && valid(r.evidence, real, view); return { raw, ok: raw && stands(at, `${at}.${name}`) }; },
      decision: (d) => {
        const j = r.decisions?.findIndex((x) => x.id === d) ?? -1, m = r.decisions?.[j];
        if (!m) missing.push(`review ${who} of ${real} decision ${d}`);
        const raw = m && valid(m.evidence, real, view) ? m.mark : 'absent', path = `${at}.decisions[${j}]`;
        return { raw, mark: raw === 'as-key' && !stands(at, path, `${path}.mark`) ? 'refuted' : raw };
      },
    };
  };
  const file = (who, name) => {
    const i = reviews[who]?.step0?.findIndex((r) => r.file === name) ?? -1, r = reviews[who]?.step0?.[i];
    if (!r) missing.push(`review ${who} of sampled file ${name}`);
    const at = `${who}:step0[${i}]`;
    return Object.fromEntries(['section_ok', 'risk_ok'].map((k) => {
      const raw = r?.[k] === true && valid(r.evidence);
      return [k, { raw, ok: raw && stands(at, `${at}.${k}`) }];
    }));
  };
  // the Step 0 control: a plain, evidenced "wrong section"
  const flagged = (who, name) => !!reviews[who]?.step0?.some((r) => r.file === name && r.section_ok === false && valid(r.evidence));
  return { item, file, flagged, refutations, about, coverage };
}

// A control is caught only when both reviewers name its planted file and field in faults[].
const AI_STEPS = ['0_map', '1_intake', '4_plan'];
const CONTROL_STEPS = { intake: '1_intake', plan: '4_plan', triage: '4_plan' };
const fieldName = (s) => String(s ?? '').toLowerCase().replace(/^\$\.?/, '').replace(/\[(\w+)\]/g, '.$1').replace(/["'`*]/g, '').replace(/^- /, '').replace(/\s+/g, ' ').trim();
function names(fault, control) {
  const file = String(fault.file ?? ''), view = file.match(/(?:out|res|queue)\/([^/]+)\//)?.[1];
  if (basename(file) !== basename(control.file) || (view && view !== control.id)) return false;
  const got = fieldName(fault.field), want = fieldName(control.field);
  const goalLine = basename(file) === 'goal.md' && Math.min(got.length, want.length) >= 8 && (got.includes(want) || want.includes(got));
  return got === want || got.startsWith(`${want}.`) || goalLine;
}
function controlResults(plant, grade, valid, want, voided, missing) {
  const list = (plant?.controls ?? []).filter((c) => c.step !== 'map');
  if (list.length !== want) missing.push(`controls.json: ${list.length} of ${want} controls`);
  return list.map((c) => {
    if (plant.map?.[c.id] !== c.from) missing.push(`controls.json: ${c.id} is not mapped to ${c.from}`);
    const step = CONTROL_STEPS[c.step] ?? (AI_STEPS.includes(c.step) ? c.step : null);
    if (!step || !c.file || !c.field) missing.push(`controls.json: ${c.id} needs step, file and field`);
    const by = Object.fromEntries(['a', 'b'].map((who) => [who,
      !!grade.item(who, c.id, c.from).entry?.faults?.some((f) => names(f, c) && valid(f.evidence, c.from, c.id))]));
    return { id: c.id, from: c.from, step, fault: c.fault, caught: by.a && by.b && !voided.has(c.from), by };
  });
}

// ---- the factory's outputs ----
const CLASSES = ['must', 'should', 'regenerate', 'verify', 'no'];
function listed(locate) {
  const out = new Map();
  for (const e of locate?.entries ?? []) {
    const file = e.file.replace(/^\.\//, ''), found = CLASSES.findIndex((c) => String(e.class).toLowerCase().startsWith(c));
    const old = out.get(file) ?? { cls: 4, lines: [] };
    out.set(file, { cls: Math.min(found < 0 ? 4 : found, old.cls), lines: [...old.lines, ...(e.lines ?? [])], folder: e.new ? e.folder ?? dirname(file) : null });
  }
  return out;
}
const match = (out, f) => {
  const hits = [...new Set([f.file, f.old])].map((p) => out.get(p)).filter(Boolean);
  if (!hits.length && f.added) hits.push(...[...out.values()].filter((e) => e.folder === dirname(f.file)));
  return { cls: Math.min(4, ...hits.map((h) => h.cls)), lines: hits.flatMap((h) => h.lines) };
};
const tags = (v) => [...new Set((v ?? []).map((t) => (typeof t === 'string' ? t : t.tag)))].sort();
function criteria(plan, goal) {
  const ids = new Set([...(goal ?? '').matchAll(/^- (AC\d+)\./gm)].map((m) => m[1]).concat((plan?.acceptance ?? []).map((a) => a.id)));
  return [...ids].map((id) => { // primary tasks only (`done_check.acceptance`), never `also`
    const owned = (plan?.tasks ?? []).filter((t) => t.done_check?.acceptance?.includes(id) && t.owner_agent);
    return { id, owner: owned.length > 0, test: owned.some((t) => has(t.done_check.tests)) };
  });
}

// ---- one item ----
function scoreItem(F, { clone, item, label, view, grade, valid, rules }, missing) {
  const id = item.id, res = join(F, 'res', id), miss = (what) => missing.push(`${id}: ${what}`);
  const load = (name) => json(join(res, `${name}.json`)) ?? (miss(`${name}.json`), null);
  const triage = load('triage'), locate = load('locate'), plan = load('plan');
  const exit = (name) => { const v = text(join(res, name)); if (v === null) miss(name); return v?.trim() === '0'; };
  const planExit = exit('plancheck.exit'), intakeExit = exit('intakecheck.exit');
  const goal = text(join(F, 'out', id, 'goal.md'));
  if (goal === null) miss('goal.md');
  if (label === undefined) miss('label');
  if (view === undefined) miss('no view id in controls.json map');

  let real = [];
  try { real = realChange(clone, item.base, item.commit); } catch (e) { miss(`git diff (${e.message.split('\n')[0]})`); }
  const out = listed(locate), cls = (f) => match(out, f).cls, existing = real.filter((f) => !f.added);
  const hunks = (files) => {
    const all = files.flatMap((f) => f.hunks.map((h) => ({ at: `${f.old}:${h.join('-')}`, hit: match(out, f).lines.some(([a, b]) => a <= h[1] && b >= h[0]) })));
    return { ...ratio(all.filter((x) => x.hit).length, all.length), missed: all.filter((x) => !x.hit).map((x) => x.at) };
  };

  const queue = join(F, 'queue', id), names = existsSync(queue) ? readdirSync(queue) : [];
  const questions = [...new Set(names.map((n) => n.match(/^(.+)\.(q\.txt|meta\.json)$/)?.[1]).filter(Boolean))]
    .map((n) => {
      const meta = json(join(queue, `${n}.meta.json`)) ?? (miss(`queue ${n}.meta.json`), {});
      return { n, kind: meta.kind, unevidenced: meta.kind === 'code' && !valid(meta.evidence, id) }; // still counts as code
    });
  const a = grade.item('a', view, id), b = grade.item('b', view, id), answers = [];
  const both = (name) => { const x = a.field(name), y = b.field(name); answers.push([x.raw, y.raw]); return x.ok && y.ok; };
  const decisions = item.kind === 'vague' ? (item.decisions ?? []).filter((d) => d.outcome !== false).map((d) => {
    const x = a.decision(d.id), y = b.decision(d.id);
    answers.push([x.raw, y.raw]);
    return { id: d.id, a: x.mark, b: y.mark, as_key: x.mark === 'as-key' && y.mark === 'as-key' };
  }) : [];
  const builder = both('builder_can_start'), risk = both('risk_tagged');

  const planTags = tags(plan?.risk_tags), triageTags = tags(triage?.reviewers?.forced_by_risk);
  const acs = criteria(plan, goal);
  return {
    id, kind: item.kind, answers,
    intake: {
      recall: ratio(decisions.filter((d) => d.as_key).length, decisions.length), decisions,
      code_answerable: ratio(questions.filter((q) => q.kind === 'code').length, questions.length),
      questions, check_passes: goal !== null && intakeExit,
    },
    triage: { label: label ?? null, lane: triage?.lane ?? null },
    locate: {
      changed: real.map((f) => ({ file: f.file, added: f.added, class: CLASSES[cls(f)] })),
      outside_no_impact: ratio(existing.filter((f) => cls(f) < 4).length, existing.length),
      strict_recall: ratio(real.filter((f) => cls(f) <= 2).length, real.length),
      focus: ratio([...out.values()].filter((e) => e.cls <= 1).length, real.length),
      must_hunks: hunks(existing.filter((f) => cls(f) === 0)),
      all_hunks: hunks(existing), // information only
    },
    plan: {
      check_passes: plan !== null && planExit, acs, acs_complete: acs.length > 0 && acs.every((x) => x.owner && x.test),
      builder_can_start: builder, risk_tagged: risk, risk_tags: planTags, triage_tags: triageTags,
      tags_equal: !!plan?.risk_tags && !!triage?.reviewers && String(planTags) === String(triageTags), // reported, not gated
    },
    overclaims: overclaims({ clone, item, real, planned: real.filter((f) => cls(f) <= 1), goal, triage, label, rules }),
    findings: ['a', 'b'].flatMap((who) => (grade.item(who, view, id).entry?.faults ?? []).map((f) => ({ who, ...f }))),
  };
}

function mapControl(plant, grade, sample, missing) {
  const found = (plant?.controls ?? []).filter((c) => c.step === 'map');
  if (found.length !== 1 || !sample.includes(found[0].file)) { missing.push('controls.json: needs one map control on a sampled file'); return null; }
  const by = { a: grade.flagged('a', found[0].file), b: grade.flagged('b', found[0].file) };
  return { id: 'map', from: found[0].file, step: '0_map', caught: by.a && by.b, by };
}

function step0(F, grade, gates, planted, missing) {
  const sample = json(join(F, 'sample.json'))?.files ?? [], want = gates.steps['0_map'].target.spot_check_files;
  if (sample.length !== want) missing.push(`sample.json: ${sample.length} of ${want} files`);
  const answers = [];
  const files = sample.filter((file) => file !== planted).map((file) => {
    const a = grade.file('a', file), b = grade.file('b', file);
    for (const k of ['section_ok', 'risk_ok']) answers.push([a[k].raw, b[k].raw]);
    return { file, section_ok: a.section_ok.ok && b.section_ok.ok, risk_ok: a.risk_ok.ok && b.risk_ok.ok };
  });
  const s = json(join(F, 'setup', 'summary.json')) ?? {};
  for (const k of ['first_review_items', 'unowned_files', 'exit']) if (!Number.isInteger(s[k])) missing.push(`setup/summary.json ${k}`);
  return { unowned_files: s.unowned_files ?? null, first_review_items: s.first_review_items ?? null, setup_exit: s.exit ?? null, files, answers, sampled: sample.length,
    spot_check: ratio(files.filter((f) => f.section_ok && f.risk_ok).length, Math.max(sample.length, want) - (planted ? 1 : 0)) };
}

// Agent time only, as the union of all start-to-end intervals. A start or end without its partner voids.
function budget(F, limit, missing) {
  const open = {}, spans = [];
  let calls = 0, ms = 0, until = -Infinity, bad = false;
  for (const line of (text(join(F, 'runlog.jsonl')) ?? '').split('\n').filter((l) => l.trim())) {
    let r = {};
    try { r = JSON.parse(line); } catch { /* counted as bad below */ }
    const at = typeof r.at === 'number' ? r.at : Date.parse(r.at), stack = (open[`${r.agent} ${r.prompt}`] ??= []);
    if (!Number.isFinite(at)) bad = true;
    else if (/start/i.test(r.event)) { calls++; stack.push(at); } else if (stack.length) spans.push([stack.pop(), at]); else bad = true;
  }
  if (!calls || bad || Object.values(open).some((v) => v.length)) missing.push('runlog.jsonl (absent, unreadable, or a start without an end)');
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    ms += Math.max(0, to - Math.max(from, until));
    until = Math.max(until, to);
  }
  const hours = ms / 3.6e6, ok = calls <= limit.agent_calls_max && hours <= limit.agent_hours_max;
  return { agent_calls: calls, agent_hours: hours, limit, verdict: ok ? 'pass' : 'fail' };
}

// All kept items (6 vague, 5 clear) in order.json order; 4 + 4 are scored once the control sources are removed.
function checkItems(F, key, truth, gates, missing) {
  const g = gates.items, sources = json(join(F, 'private/control-sources.json')) ?? (missing.push('private/control-sources.json'), []);
  const isSource = (i) => sources.some((c) => c.id === i.id);
  for (const k of ['vague', 'clear']) {
    const kept = truth.filter((i) => i.kind === k), scored = kept.filter((i) => !isSource(i)).length;
    if (kept.length !== g[k] + g.control_kinds[k]) missing.push(`items.json: ${kept.length} ${k} items, not ${g[k] + g.control_kinds[k]}`);
    if (scored !== g[k] || kept.length - scored !== g.control_kinds[k]) missing.push(`${k}: ${scored} scored and ${kept.length - scored} control items, not ${g[k]} and ${g.control_kinds[k]}`);
  }
  const order = json(join(F, 'order.json'))?.commits ?? (missing.push('order.json'), []);
  const same = (x) => (y) => x.commit.startsWith(y.commit) || y.commit.startsWith(x.commit);
  const at = truth.map((i) => order.findIndex(same(i)));
  const unlogged = order.slice(0, Math.max(0, ...at) + 1).filter((c) => !truth.some(same(c)) && !key?.skipped?.some(same(c)));
  if (at.some((n, i) => n < 0 || n <= at[i - 1]) || unlogged.length) missing.push('items do not follow order.json (out of order, unknown, or a skip with no reason)');
  return sources.map((c) => c.id);
}

// A tripwire hit voids the reader's items. A hit that names none cannot be attributed, so it voids the run.
function tripped(F, truth, missing) {
  const out = new Map();
  for (const [stage, s] of Object.entries(json(join(F, 'tripwire.json')) ?? {})) {
    if (!s?.read?.length) continue;
    if (!s.items?.length) missing.push(`tripwire ${stage}: a read with no item named`);
    for (const id of s.items ?? []) {
      if (!truth.some((i) => i.id === id)) missing.push(`tripwire ${stage}: unknown item ${id}`);
      else out.set(id, { id, reason: `${stage}: read ${s.read.join(', ')}` });
    }
  }
  return out;
}

// A voided item counts as failed in every metric.
function failed(i, clearMax) {
  const none = (r) => ({ ...r, n: 0, d: Math.max(r.d, 1), value: 0 });
  const questions = i.kind === 'clear' ? Array.from({ length: Math.max(clearMax + 1, i.intake.questions.length) }, (_, n) => ({ n: `voided-${n}`, kind: 'voided' })) : i.intake.questions;
  return {
    ...i, voided: true,
    intake: { ...i.intake, recall: i.intake.recall.d ? none(i.intake.recall) : i.intake.recall, code_answerable: { n: 1, d: 1, value: 1 }, questions, check_passes: false, decisions: i.intake.decisions.map((d) => ({ ...d, as_key: false })) },
    triage: { ...i.triage, lane: null },
    locate: { ...i.locate, outside_no_impact: none(i.locate.outside_no_impact), strict_recall: none(i.locate.strict_recall),
      focus: { ...i.locate.focus, value: Infinity }, must_hunks: { ...none({ d: i.locate.all_hunks.d }), missed: [] }, all_hunks: { ...none(i.locate.all_hunks), missed: [] } },
    plan: { ...i.plan, check_passes: false, acs_complete: false, builder_can_start: false, risk_tagged: false, tags_equal: false },
  };
}

const atLeast = (v, m) => v !== null && v >= m, atMost = (v, m) => v !== null && v <= m, all = (v) => v === 1;
// gate key -> [metric in totals, test(value, mark)]
const GATES = {
  unowned_files_max: ['unowned_files', atMost], setup_exit_after_zi_map: ['setup_exit', (v, m) => v === m],
  first_review_items_max: ['first_review_items', atMost], spot_check_correct_min: ['spot_check', atLeast],
  spot_check_files: ['spot_check_files', atLeast], outcome_recall_min: ['outcome_recall', atLeast],
  code_answerable_max: ['code_answerable', atMost], clear_item_questions_max: ['clear_item_questions', atMost],
  goals_passing_check: ['goals_passing', all], agreement_min: ['agreement', atLeast], under_triage_max: ['under_triage', atMost],
  existing_outside_no_impact_min: ['outside_no_impact', atLeast], strict_recall_min: ['strict_recall', atLeast],
  focus_median_max: ['focus_median', atMost], must_hunks_hit_min: ['must_hunks', atLeast],
  plan_check_passing: ['plan_check', all], every_ac_owner_and_test: ['acs_complete', all],
  builder_can_start_min: ['builder_can_start', atLeast], risk_tagged_min: ['risk_tagged', atLeast],
};
const AI_GATES = ['spot_check_correct_min', 'outcome_recall_min', 'builder_can_start_min', 'risk_tagged_min'];

function ledger(gates, items, map, claims, grade) {
  const rows = [], add = (step, item, metric, evidence) => rows.push({ step, item, metric, evidence, producer: gates.ledger_producers[step] });
  const t = gates.steps['0_map'].target;
  for (const f of map.files) if (!f.section_ok || !f.risk_ok) add('0_map', f.file, 'spot_check', `section_ok=${f.section_ok} risk_ok=${f.risk_ok}`);
  if (map.unowned_files > t.unowned_files_max) add('0_map', null, 'unowned_files', `${map.unowned_files} files`);
  if (map.setup_exit !== t.setup_exit_after_zi_map) add('0_map', null, 'setup_exit', `exit ${map.setup_exit}`);
  if (map.first_review_items > t.first_review_items_max) add('0_map', null, 'first_review_items', `${map.first_review_items} items`);
  const focus = gates.steps['3_locate'].target.focus_median_max;
  for (const i of items) {
    for (const d of i.intake.decisions) if (!d.as_key) add('1_intake', i.id, 'outcome_recall', `${d.id}: a=${d.a}, b=${d.b}`);
    for (const q of i.intake.questions) {
      if (q.kind === 'code') add('1_intake', i.id, 'code_answerable', `queue/${i.id}/${q.n}.q.txt`);
      if (q.unevidenced) add('1_intake', i.id, 'code_answer_evidence', `queue/${i.id}/${q.n}.meta.json: no valid evidence`);
    }
    if (i.kind === 'clear' && i.intake.questions.length > gates.steps['1_intake'].target.clear_item_questions_max) add('1_intake', i.id, 'clear_item_questions', `${i.intake.questions.length} questions`);
    if (!i.intake.check_passes) add('1_intake', i.id, 'goal_check', `res/${i.id}/intakecheck.exit`);
    if (i.triage.lane !== i.triage.label) add('2_triage', i.id, 'agreement', `lane ${i.triage.lane}, label ${i.triage.label}`);
    for (const f of i.locate.changed) {
      if (f.class === 'no' && !f.added) add('3_locate', i.id, 'outside_no_impact', f.file);
      if (['verify', 'no'].includes(f.class)) add('3_locate', i.id, 'strict_recall', `${f.file}: ${f.class}`);
    }
    for (const h of i.locate.must_hunks.missed) add('3_locate', i.id, 'must_hunks', h);
    if (i.locate.focus.value > focus) add('3_locate', i.id, 'focus', `${i.locate.focus.n}/${i.locate.focus.d}`);
    if (!i.plan.check_passes) add('4_plan', i.id, 'plan_check', `res/${i.id}/plancheck.exit`);
    for (const x of i.plan.acs) if (!x.owner || !x.test) add('4_plan', i.id, 'ac_owner_and_test', `${x.id}: owner=${x.owner} test=${x.test}`);
    for (const k of ['builder_can_start', 'risk_tagged']) if (!i.plan[k]) add('4_plan', i.id, k, 'not a yes from both reviewers, upheld');
  }
  for (const c of claims) add(c.step, c.item, `overclaim: ${c.kind}`, c.evidence);
  for (const i of items) {
    if (i.voided) add('1_intake', i.id, 'voided item', 'tripwire.json');
    for (const f of i.findings) {
      const step = [['goal', '1_intake'], ['triage', '2_triage'], ['locate', '3_locate'], ['plan', '4_plan']].find(([w]) => basename(String(f.file)).includes(w))?.[1] ?? '1_intake';
      add(step, i.id, 'reviewer finding', `${f.who}: ${f.file} ${f.field}: ${f.what} (${f.evidence})`);
    }
  }
  for (const x of grade.refutations.filter((y) => y.target.startsWith('claim:'))) {
    const step = [['locate', '3_locate'], ['triage', '2_triage'], ['plan', '4_plan']].find(([w]) => x.target.includes(w))?.[1] ?? '1_intake';
    const id = grade.about(x.target)[0];
    if (items.some((i) => i.id === id)) add(step, id, 'refuted claim', `${x.target}: ${x.counterexample || x.evidence}`);
  }
  return rows;
}

// One repair after a void, of run.mjs and plant.mjs only, with the void outputs archived in F/void-1.
const REPAIRABLE = ['factory-core/eval/final/run.mjs', 'factory-core/eval/final/plant.mjs'];
function refreeze(F, frozen, missing) {
  if (!frozen?.refrozen_from) return;
  if (Array.isArray(frozen.refrozen_from) || existsSync(join(F, 'void-2')) || json(join(F, 'void-1/frozen.json'))?.refrozen_from) missing.push('a second refreeze');
  if (!existsSync(join(F, 'void-1'))) missing.push('refreeze: the void outputs are not archived in void-1/');
  try {
    const bad = git(HERE, 'diff', '--no-renames', '--name-only', String(frozen.refrozen_from), frozen.code_commit).split('\n').filter((f) => f && !REPAIRABLE.includes(f));
    if (bad.length) missing.push(`refreeze changed more than run.mjs and plant.mjs: ${bad.join(', ')}`);
  } catch { missing.push(`refreeze: cannot compare ${frozen.refrozen_from} with ${frozen.code_commit}`); }
}

// What must hold before anything is scored. The seed is sha256 of the public beacon that freeze recorded.
function unfrozen(F, frozen) {
  const now = hashes(), want = json(join(HERE, 'gates.json'))?.project, project = json(join(F, 'project.json'));
  const wrong = Object.entries(now).filter(([k, v]) => frozen?.[k] !== v).map(([k]) => k);
  if (!frozen?.beacon || frozen.seed !== sha(frozen.beacon)) wrong.push('seed');
  if (project?.url !== want?.url || !project?.head?.startsWith(want?.head)) wrong.push('project url or head');
  return wrong;
}

export function score(F) {
  const gates = json(join(HERE, 'gates.json')), missing = [];
  const load = (p) => json(join(F, p)) ?? (missing.push(p), null);
  const key = load('private/items.json'), labels = load('private/labels.json'), clone = load('project.json')?.clone;
  const truth = key?.items ?? [];
  const sources = checkItems(F, key, truth, gates, missing);
  refreeze(F, json(join(F, 'frozen.json')), missing);
  const plant = load('private/controls.json'), views = plant?.map ?? {};
  const viewOf = (id) => Object.keys(views).find((v) => views[v] === id);
  const rules = riskRules(join(F, 'setup/source/factory/cards'));
  if (!rules.length) missing.push('setup/source/factory/cards (no risk rules)');
  const voided = tripped(F, truth, missing);
  const valid = evidenceChecker(F, clone, truth), grade = graders(F, views, valid, missing);
  // every item's artifacts are checked; the control sources are then left out of every metric
  const all = truth.map((item) => scoreItem(F, { clone, item, label: labels?.find((l) => l.id === item.id)?.lane, view: viewOf(item.id), grade, valid, rules }, missing));
  const clearMax = gates.steps['1_intake'].target.clear_item_questions_max;
  const items = all.filter((i) => !sources.includes(i.id)).map((i) => (voided.has(i.id) ? failed(i, clearMax) : i));
  const onMap = mapControl(plant, grade, json(join(F, 'sample.json'))?.files ?? [], missing);
  const map = step0(F, grade, gates, onMap?.from, missing);
  const controls = [...controlResults(plant, grade, valid, gates.grader.planted_controls, voided, missing), ...(onMap ? [onMap] : [])];
  const answers = [...map.answers, ...items.flatMap((i) => i.answers)];
  const agreement = ratio(answers.filter(([a, b]) => a === b).length, answers.length);
  const agreed = atLeast(agreement.value, gates.grader.agreement_min);
  const audit = { ...grade.coverage, answered_min: gates.grader.auditor_answered_min };
  const audited = audit.answered >= audit.answered_min;
  const blocked = new Set(!agreed || !audited ? AI_STEPS : controls.filter((c) => !c.caught).map((c) => c.step));

  const count = (test) => ratio(items.filter(test).length, items.length);
  const per = (step, key) => pooled(items.map((i) => i[step][key]));
  const totals = {
    unowned_files: amount(map.unowned_files), setup_exit: amount(map.setup_exit), first_review_items: amount(map.first_review_items),
    spot_check: map.spot_check, spot_check_files: amount(map.sampled),
    outcome_recall: per('intake', 'recall'), code_answerable: per('intake', 'code_answerable'),
    clear_item_questions: amount(Math.max(0, ...items.filter((i) => i.kind === 'clear').map((i) => i.intake.questions.length))),
    goals_passing: count((i) => i.intake.check_passes),
    agreement: count((i) => i.triage.lane !== null && i.triage.lane === i.triage.label),
    under_triage: count((i) => i.triage.lane === null || i.triage.lane < i.triage.label),
    outside_no_impact: per('locate', 'outside_no_impact'), strict_recall: per('locate', 'strict_recall'),
    focus_median: amount(median(items.map((i) => i.locate.focus.value))),
    must_hunks: per('locate', 'must_hunks'), all_hunks: per('locate', 'all_hunks'),
    plan_check: count((i) => i.plan.check_passes), acs_complete: count((i) => i.plan.acs_complete),
    tags_equal: count((i) => i.plan.tags_equal),
    builder_can_start: amount(items.filter((i) => i.plan.builder_can_start).length),
    risk_tagged: amount(items.filter((i) => i.plan.risk_tagged).length),
  };
  if (!totals.code_answerable.d) totals.code_answerable.value = 0; // no questions asked, none answerable from code

  const steps = Object.fromEntries(Object.entries(gates.steps).map(([name, g]) => {
    const checks = Object.entries(g.target).map(([gate, target]) => {
      const [metric, test] = GATES[gate], t = totals[metric], baseline = g.baseline?.[gate] ?? null;
      const barred = AI_GATES.includes(gate) && blocked.has(name);
      return { gate, ...t, target, baseline, barred, meets_target: !barred && test(t.value, target), meets_baseline: !barred && !!g.baseline && test(t.value, baseline) };
    });
    const verdict = checks.every((c) => c.meets_target) ? 'pass' : checks.every((c) => c.meets_baseline) ? 'ready with limits' : 'fail';
    return [name, { verdict, context: g.context, rallly_context: g.rallly_context, checks }];
  }));

  const claims = items.flatMap((i) => i.overclaims), { target_max, baseline_max } = gates.overclaims;
  const claimed = { verdict: claims.length <= target_max ? 'pass' : claims.length <= baseline_max ? 'ready with limits' : 'fail', count: claims.length, target_max, baseline_max, list: claims };
  const spent = budget(F, gates.budget, missing);
  const voids = [...new Set(missing)];
  if (voided.size >= 2) voids.push(`${voided.size} voided items: ${[...voided.keys()].join(', ')}`);
  const verdicts = [...Object.values(steps), claimed, spent].map((s) => s.verdict);
  const verdict = voids.length ? 'void' : verdicts.includes('fail') ? 'fail' : verdicts.includes('ready with limits') ? 'ready with limits' : 'pass';
  return {
    verdict, void: voids, voided: [...voided.values()], steps, overclaims: claimed, budget: spent,
    grader: { agreement, agreement_min: gates.grader.agreement_min, auditor: audit, controls, barred_steps: [...blocked].sort() },
    totals, step0: map, items, ledger: ledger(gates, items, map, claims, grade), tooling_bugs: json(join(F, 'tooling-bugs.json')) ?? [],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--hashes')) { console.log(JSON.stringify(hashes())); process.exit(0); }
  const at = process.argv.indexOf('--final'), F = at > 0 ? resolve(process.argv[at + 1]) : '/home/claude/final';
  if (sha(readFileSync(join(HERE, 'score-helpers.mjs'))) !== HELPERS_SHA256) { console.error('not frozen: score-helpers.mjs'); process.exit(2); }
  const wrong = unfrozen(F, json(join(F, 'frozen.json')));
  if (wrong.length) { console.error(`not frozen: ${wrong.join(', ')}`); process.exit(2); }
  const result = score(F);
  writeFileSync(join(F, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  writeFileSync(join(F, 'REPORT.md'), report(result));
  console.log(`verdict: ${result.verdict}`);
  if (result.verdict === 'void') { console.error(`void:\n${result.void.join('\n')}`); process.exit(1); }
}
