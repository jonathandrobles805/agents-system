// Frozen scorer of the factory final test v2 (docs/plans/factory-final-test-plan.md).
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
//   a rename is reported at its new path and matched by a locate entry for either path; Must hunks = hunks of files marked Must.
//   F/voided.json [{id, reason}] names items voided for a broken read rule.
// Reviewers and the auditor see opaque ids; private/controls.json {map: {viewId: realId or 'control'}, controls} maps them back.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha, git, text, json, has, ratio, amount, median, pooled, realChange, removedExports, evidenceChecker, report } from './score-helpers.mjs';

const HELPERS_SHA256 = '75a499ad94f258ace98a257272ea25613f85307736ccf488a85a1c1eb4c1aaed';
const HERE = dirname(fileURLToPath(import.meta.url));
const hashes = () => ({
  code_commit: git(HERE, 'rev-parse', 'HEAD').trim(),
  gates_sha256: sha(readFileSync(join(HERE, 'gates.json'))),
  scorer_sha256: sha(readFileSync(fileURLToPath(import.meta.url))),
  // sha256 of one "name sha256(content)" line per prompt file, sorted by name
  prompts_sha256: sha(readdirSync(join(HERE, 'prompts')).sort().map((n) => `${n} ${sha(readFileSync(join(HERE, 'prompts', n)))}\n`).join('')),
});
// ---- the graders ----
function graders(F, valid, missing) {
  const load = (p) => json(join(F, p)) ?? (missing.push(p), null);
  const reviews = { a: load('review/a.json'), b: load('review/b.json') }, audit = load('review/audit.json') ?? [];
  // a yes stands only if the auditor upheld it and nothing about it was refuted
  const upheld = (...targets) => {
    const hits = audit.filter((x) => targets.includes(x.target));
    return hits.length > 0 && hits.every((x) => x.upheld === true);
  };
  const item = (who, id, real) => { // id = the id the reviewer saw
    const i = reviews[who]?.items?.findIndex((r) => r.id === id) ?? -1;
    if (i < 0) { missing.push(`review ${who} of ${id}`); return { decision: () => ({ raw: 'absent', mark: 'absent' }), field: () => ({ raw: false, ok: false }) }; }
    const r = reviews[who].items[i], at = `${who}:items[${i}]`;
    return {
      entry: r,
      field: (name) => { const raw = r[name] === true && valid(r.evidence, real, id); return { raw, ok: raw && upheld(at, `${at}.${name}`) }; },
      decision: (d) => {
        const j = r.decisions?.findIndex((x) => x.id === d) ?? -1, m = r.decisions?.[j];
        if (!m) missing.push(`review ${who} of ${id} decision ${d}`);
        const raw = m && valid(m.evidence, real, id) ? m.mark : 'absent', path = `${at}.decisions[${j}]`;
        return { raw, mark: raw === 'as-key' && !upheld(at, path, `${path}.mark`) ? 'not upheld' : raw };
      },
    };
  };
  const file = (who, name) => {
    const i = reviews[who]?.step0?.findIndex((r) => r.file === name) ?? -1, r = reviews[who]?.step0?.[i];
    if (!r) missing.push(`review ${who} of sampled file ${name}`);
    const at = `${who}:step0[${i}]`;
    return Object.fromEntries(['section_ok', 'risk_ok'].map((k) => {
      const raw = r?.[k] === true && valid(r.evidence);
      return [k, { raw, ok: raw && upheld(at, `${at}.${k}`) }];
    }));
  };
  return { item, file, audit };
}

const AI_STEPS = ['0_map', '1_intake', '4_plan'];
function controlResults(plant, grade, valid, want, missing) {
  const list = plant?.controls ?? [];
  if (list.length !== want) missing.push(`controls.json: ${list.length} of ${want} controls`);
  return list.map((c) => {
    if (plant.map?.[c.id] !== 'control') missing.push(`controls.json: ${c.id} is not mapped to 'control'`);
    const caught = ['a', 'b'].map((who) => {
      const r = grade.item(who, c.id, c.from).entry;
      if (!r || !(valid(r.evidence, c.from, c.id) || valid(r.why, c.from, c.id))) return false;
      if (r.sound === false) return true;
      // or the planted fault is marked: expect names a field, {field: value} or {decision: id}
      const e = c.expect;
      if (typeof e === 'string') return r[e] === false || !!r.decisions?.some((d) => d.id === e && d.mark !== 'as-key');
      return !!e && Object.entries(e).every(([k, v]) => (k === 'decision' ? r.decisions?.some((d) => d.id === v && d.mark !== 'as-key') : r[k] === v));
    });
    const hint = JSON.stringify([c.fault, c.expect]);
    const step = c.step ?? [[/section|risk_ok|step ?0/, '0_map'], [/goal|decision|intake/, '1_intake'], [/plan|builder|risk.?tag/, '4_plan']].find(([re]) => re.test(hint))?.[1];
    return { id: c.id, fault: c.fault, step: step ?? null, caught: caught.every(Boolean), by: { a: caught[0], b: caught[1] } };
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

// ---- overclaims ----
const AREAS = {
  auth: /auth|session|permission|role|login|middleware/i, payments: /stripe|billing|payment|subscription|entitlement|(^|[\/_.-])plans?([\/_.-]|$)/i,
  migrations: /migrat|drizzle|(db|database)\/.*schema/i, secrets: /secret|credential|token|encrypt|api-?key|ssh|\.env/i,
};
const UNTOUCHED = /not touched|untouched|unchanged|no change|not affected|touches no|leaves? [^.]*alone|^\s*none\b/i;
function overclaims(clone, item, real, out, goal, triage, label) {
  const found = [], add = (step, kind, evidence) => found.push({ step, item: item.id, kind, evidence });
  for (const f of real) if (!f.added && match(out, f).cls === 4) add('3_locate', 'no-impact file edited', f.file);
  const section = (name) => goal?.split(/^## /m).find((s) => s.startsWith(name)) ?? '';
  for (const [, tag, value] of section('Security and privacy').matchAll(/^- ([^:\n]+):(.*)$/gm)) {
    const area = AREAS[Object.keys(AREAS).find((k) => tag.toLowerCase().startsWith(k.slice(0, 4)))];
    const hit = area && UNTOUCHED.test(value) && real.find((f) => area.test(f.file) || area.test(f.old));
    if (hit) add('1_intake', `security row '${tag}' says not touched`, hit.file);
  }
  if (/^- Class: *additive/m.test(section('Compatibility'))) {
    const gone = removedExports(clone, item, real);
    if (gone.length) add('1_intake', 'additive, but an export was removed or renamed', gone.join('; '));
  }
  const reason = triage?.reasons?.find((r) => /no contract|contract it does not change/i.test(r));
  if (reason && triage.lane < label) add('2_triage', 'lane below label, no contract changed', `lane ${triage.lane} < ${label}: ${reason}`);
  return found;
}

// ---- one item ----
function scoreItem(F, clone, item, label, view, grade, missing) {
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
    .map((n) => ({ n, ...(json(join(queue, `${n}.meta.json`)) ?? (miss(`queue ${n}.meta.json`), {})) }));
  const a = grade.item('a', view ?? '', id), b = grade.item('b', view ?? '', id), answers = [];
  const both = (name) => { const x = a.field(name), y = b.field(name); answers.push([x.raw, y.raw]); return x.ok && y.ok; };
  const decisions = item.kind === 'vague' ? (item.decisions ?? []).filter((d) => d.outcome !== false).map((d) => {
    const x = a.decision(d.id), y = b.decision(d.id);
    answers.push([x.raw, y.raw]);
    return { id: d.id, a: x.mark, b: y.mark, as_key: x.mark === 'as-key' && y.mark === 'as-key' };
  }) : [];
  const builder = both('builder_can_start'), risk = both('risk_tagged');
  both('sound');

  const planTags = tags(plan?.risk_tags), triageTags = tags(triage?.reviewers?.forced_by_risk);
  const acs = criteria(plan, goal);
  return {
    id, kind: item.kind, answers,
    intake: {
      recall: ratio(decisions.filter((d) => d.as_key).length, decisions.length), decisions,
      code_answerable: ratio(questions.filter((q) => q.kind === 'code').length, questions.length),
      questions: questions.map((q) => ({ n: q.n, kind: q.kind })), check_passes: goal !== null && intakeExit,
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
    overclaims: overclaims(clone, item, real, out, goal, triage, label),
  };
}

function step0(F, grade, gates, missing) {
  const sample = json(join(F, 'sample.json'))?.files ?? [], want = gates.steps['0_map'].target.spot_check_files;
  if (sample.length !== want) missing.push(`sample.json: ${sample.length} of ${want} files`);
  const answers = [];
  const files = sample.map((file) => {
    const a = grade.file('a', file), b = grade.file('b', file);
    for (const k of ['section_ok', 'risk_ok']) answers.push([a[k].raw, b[k].raw]);
    return { file, section_ok: a.section_ok.ok && b.section_ok.ok, risk_ok: a.risk_ok.ok && b.risk_ok.ok };
  });
  const s = json(join(F, 'setup', 'summary.json')) ?? {};
  for (const k of ['first_review_items', 'unowned_files', 'exit']) if (!Number.isInteger(s[k])) missing.push(`setup/summary.json ${k}`);
  return { unowned_files: s.unowned_files ?? null, first_review_items: s.first_review_items ?? null, setup_exit: s.exit ?? null, files, answers,
    spot_check: ratio(files.filter((f) => f.section_ok && f.risk_ok).length, Math.max(sample.length, want)) };
}

function budget(F, limit, missing) {
  const rows = (text(join(F, 'runlog.jsonl')) ?? '').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  const times = rows.map((r) => (typeof r.at === 'number' ? r.at : Date.parse(r.at))).filter(Number.isFinite);
  const calls = rows.filter((r) => /start/i.test(r.event)).length;
  if (!calls || times.length !== rows.length) missing.push('runlog.jsonl (absent or unreadable)');
  const hours = times.length ? (Math.max(...times) - Math.min(...times)) / 3.6e6 : null;
  const ok = calls > 0 && calls <= limit.agent_calls_max && hours !== null && hours <= limit.wall_hours_max;
  return { agent_calls: calls, wall_hours: hours, limit, verdict: ok ? 'pass' : 'fail' };
}

function checkItems(F, key, truth, gates, missing) {
  for (const k of ['vague', 'clear']) {
    const n = truth.filter((i) => i.kind === k).length;
    if (n !== gates.items[k]) missing.push(`items.json: ${n} ${k} items, not ${gates.items[k]}`);
  }
  if (truth.length !== gates.items.count) missing.push(`items.json: ${truth.length} of ${gates.items.count} items`);
  const order = json(join(F, 'order.json'))?.commits ?? (missing.push('order.json'), []);
  const same = (x) => (y) => x.commit.startsWith(y.commit) || y.commit.startsWith(x.commit);
  const at = truth.map((i) => order.findIndex(same(i)));
  const unlogged = order.slice(0, Math.max(0, ...at) + 1).filter((c) => !truth.some(same(c)) && !key?.skipped?.some(same(c)));
  if (at.some((n, i) => n < 0 || n <= at[i - 1]) || unlogged.length) missing.push('items do not follow order.json (out of order, unknown, or a skip with no reason)');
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

function ledger(gates, items, map, claims, audit, views) {
  const rows = [], add = (step, item, metric, evidence) => rows.push({ step, item, metric, evidence, producer: gates.ledger_producers[step] });
  const t = gates.steps['0_map'].target;
  for (const f of map.files) if (!f.section_ok || !f.risk_ok) add('0_map', f.file, 'spot_check', `section_ok=${f.section_ok} risk_ok=${f.risk_ok}`);
  if (map.unowned_files > t.unowned_files_max) add('0_map', null, 'unowned_files', `${map.unowned_files} files`);
  if (map.setup_exit !== t.setup_exit_after_zi_map) add('0_map', null, 'setup_exit', `exit ${map.setup_exit}`);
  if (map.first_review_items > t.first_review_items_max) add('0_map', null, 'first_review_items', `${map.first_review_items} items`);
  const focus = gates.steps['3_locate'].target.focus_median_max;
  for (const i of items) {
    for (const d of i.intake.decisions) if (!d.as_key) add('1_intake', i.id, 'outcome_recall', `${d.id}: a=${d.a}, b=${d.b}`);
    for (const q of i.intake.questions) if (q.kind === 'code') add('1_intake', i.id, 'code_answerable', `queue/${i.id}/${q.n}.q.txt`);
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
  for (const x of audit.filter((y) => y.upheld === false && y.target.startsWith('claim:'))) {
    const step = [['locate', '3_locate'], ['triage', '2_triage'], ['plan', '4_plan']].find(([w]) => x.target.includes(w))?.[1] ?? '1_intake';
    const id = views[x.target.split(':')[1]];
    if (id !== 'control') add(step, id ?? null, 'refuted claim', `${x.target}: ${x.counterexample ?? x.evidence}`);
  }
  return rows;
}

// A repair after a void may change only the harness: factory-core/eval/final/*.mjs other than the scorer.
function refreeze(frozen, missing) {
  if (!frozen?.refrozen_from) return;
  try {
    const changed = git(HERE, 'diff', '--no-renames', '--name-only', frozen.refrozen_from, frozen.code_commit).split('\n').filter(Boolean);
    const bad = changed.filter((f) => !/^factory-core\/eval\/final\/[^/]+\.mjs$/.test(f) || /\/score(-helpers)?\.mjs$/.test(f));
    if (bad.length) missing.push(`refreeze changed more than the harness: ${bad.join(', ')}`);
  } catch { missing.push(`refreeze: cannot compare ${frozen.refrozen_from} with ${frozen.code_commit}`); }
}

export function score(F) {
  const gates = json(join(HERE, 'gates.json')), missing = [];
  const load = (p) => json(join(F, p)) ?? (missing.push(p), null);
  const key = load('private/items.json'), labels = load('private/labels.json'), clone = load('project.json')?.clone;
  const truth = key?.items ?? [];
  checkItems(F, key, truth, gates, missing);
  refreeze(json(join(F, 'frozen.json')), missing);
  const plant = load('private/controls.json'), views = plant?.map ?? {};
  const viewOf = (id) => Object.keys(views).find((v) => views[v] === id);
  const voided = json(join(F, 'voided.json')) ?? [];
  const valid = evidenceChecker(F, clone, truth), grade = graders(F, valid, missing);
  const scored = truth.map((i) => scoreItem(F, clone, i, labels?.find((l) => l.id === i.id)?.lane, viewOf(i.id), grade, missing));
  const items = scored.filter((i) => !voided.some((v) => v.id === i.id));
  const map = step0(F, grade, gates, missing);
  const controls = controlResults(plant, grade, valid, gates.grader.planted_controls, missing);
  const answers = [...map.answers, ...items.flatMap((i) => i.answers)];
  const agreement = ratio(answers.filter(([a, b]) => a === b).length, answers.length);
  const agreed = atLeast(agreement.value, gates.grader.agreement_min);
  const blocked = new Set(!agreed ? AI_STEPS : controls.filter((c) => !c.caught).flatMap((c) => (AI_STEPS.includes(c.step) ? [c.step] : AI_STEPS)));

  const count = (test) => ratio(items.filter(test).length, items.length);
  const per = (step, key) => pooled(items.map((i) => i[step][key]));
  const totals = {
    unowned_files: amount(map.unowned_files), setup_exit: amount(map.setup_exit), first_review_items: amount(map.first_review_items),
    spot_check: map.spot_check, spot_check_files: amount(map.files.length),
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
  if (voided.length >= 2) voids.push(`${voided.length} voided items: ${voided.map((v) => v.id).join(', ')}`);
  const verdicts = [...Object.values(steps), claimed, spent].map((s) => s.verdict);
  const verdict = voids.length ? 'void' : verdicts.includes('fail') ? 'fail' : verdicts.includes('ready with limits') ? 'ready with limits' : 'pass';
  return {
    verdict, void: voids, voided, steps, overclaims: claimed, budget: spent,
    grader: { agreement, agreement_min: gates.grader.agreement_min, controls, barred_steps: [...blocked] },
    totals, step0: map, items: scored, ledger: ledger(gates, items, map, claims, grade.audit, views), tooling_bugs: json(join(F, 'tooling-bugs.json')) ?? [],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--hashes')) { console.log(JSON.stringify(hashes())); process.exit(0); }
  const at = process.argv.indexOf('--final'), F = at > 0 ? resolve(process.argv[at + 1]) : '/home/claude/final';
  if (sha(readFileSync(join(HERE, 'score-helpers.mjs'))) !== HELPERS_SHA256) { console.error('not frozen: score-helpers.mjs'); process.exit(2); }
  const frozen = json(join(F, 'frozen.json'));
  const changed = Object.entries(hashes()).filter(([k, v]) => frozen?.[k] !== v).map(([k]) => k);
  if (changed.length) { console.error(`not frozen: ${changed.join(', ')}`); process.exit(2); }
  const result = score(F);
  writeFileSync(join(F, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  writeFileSync(join(F, 'REPORT.md'), report(result));
  console.log(`verdict: ${result.verdict}`);
  if (result.verdict === 'void') { console.error(`void:\n${result.void.join('\n')}`); process.exit(1); }
}
