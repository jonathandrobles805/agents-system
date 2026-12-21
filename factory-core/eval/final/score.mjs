// Frozen scorer of the factory final test (docs/plans/factory-final-test-plan.md).
//   node score.mjs [--final /home/claude/final]     exit 0 scored, 1 something is missing, 2 not frozen
//   node score.mjs --hashes                         the three hashes that frozen.json must hold
// NOT counted as changed code files:
//   tests      a folder test, tests, __tests__, __mocks__, e2e, cypress or fixtures; *.test.* and *.spec.*
//   docs       *.md, *.mdx, *.rst, *.adoc; LICENSE, CHANGELOG; a top-level docs/ or doc/ folder
//   lockfiles  *.lock, package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, bun.lockb, go.sum
//   snapshots  __snapshots__/, *.snap, *_snapshot.json
//   images     png jpg jpeg gif svg webp ico avif bmp
//   locale     json, po, pot, yml, yaml, properties, arb or xliff under locales, locale, i18n, lang or messages
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKIP = [
  /(^|\/)(tests?|__tests__|__mocks__|e2e|cypress|fixtures)\//, /\.(test|spec)\.[^/]+$/,
  /\.(mdx?|rst|adoc)$/i, /(^|\/)(LICENSE|CHANGELOG)[^/]*$/i, /^docs?\//,
  /\.lock$|(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb|go\.sum)$/,
  /(^|\/)__snapshots__\/|\.snap$|_snapshot\.json$/, /\.(png|jpe?g|gif|svg|webp|ico|avif|bmp)$/i,
  /(^|\/)(locales?|i18n|lang|messages)\/.*\.(json|po|pot|ya?ml|properties|arb|xliff)$/i,
];
const isCode = (p) => !SKIP.some((r) => r.test(p));

const sha = (data) => createHash('sha256').update(data).digest('hex');
const hashes = () => ({
  gates_sha256: sha(readFileSync(join(HERE, 'gates.json'))),
  scorer_sha256: sha(readFileSync(fileURLToPath(import.meta.url))),
  // sha256 of one "name sha256(content)" line per prompt file, sorted by name
  prompts_sha256: sha(readdirSync(join(HERE, 'prompts')).sort().map((n) => `${n} ${sha(readFileSync(join(HERE, 'prompts', n)))}\n`).join('')),
});
const text = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null);
const json = (p) => { try { return JSON.parse(text(p)); } catch { return null; } };
const has = (s) => (Array.isArray(s) ? s.some(has) : typeof s === 'string' ? s.trim() !== '' : !!s && Object.values(s).some(has));
const load = (F, p, missing) => json(join(F, p)) ?? (missing.push(p), null);
const exit0 = (p) => text(p)?.trim() === '0';
const ratio = (n, d) => ({ n, d, value: d ? n / d : null });
const sum = (rows, key) => ratio(rows.reduce((a, r) => a + r[key].n, 0), rows.reduce((a, r) => a + r[key].d, 0));
const median = (v) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };

// The real change: files (old path for a rename) and old-side hunks.
function realChange(clone, base, commit) {
  const git = (...a) => execFileSync('git', ['-C', clone, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const parts = git('diff', '--name-status', '-M', '-z', base, commit).split('\0');
  const files = [];
  for (let i = 0; parts[i]; ) {
    const status = parts[i++][0], paths = [parts[i++]];
    if (status === 'R' || status === 'C') paths.push(parts[i++]);
    const added = status === 'A' || status === 'C', file = added ? paths.at(-1) : paths[0];
    if (!isCode(file)) continue;
    const hunks = added ? [] : [...git('diff', '-U0', '-M', '--no-ext-diff', '--no-textconv', base, commit, '--', ...paths)
      .matchAll(/^@@ -(\d+)(?:,(\d+))? \+/gm)].map(([, a, n = '1']) => {
      const start = Math.max(+a, 1);
      return [start, +n === 0 ? start : start + +n - 1];
    });
    files.push({ file, added, hunks });
  }
  return files;
}

const range = (r) => {
  if (typeof r === 'number') return [r, r];
  if (typeof r === 'string') { const [a, b] = r.split('-').map(Number); return [a, b ?? a]; }
  if (Array.isArray(r)) return [r[0], r[1] ?? r[0]];
  return [r.start ?? r.from ?? r.line, r.end ?? r.to ?? r.start ?? r.from ?? r.line];
};
const CLASSES = ['must', 'should', 'regenerate', 'verify', 'no'];
function listed(locate) {
  const out = new Map();
  for (const e of locate?.entries ?? []) {
    const file = e.file.replace(/^\.\//, ''), cls = CLASSES.findIndex((c) => String(e.class).toLowerCase().startsWith(c));
    const old = out.get(file) ?? { cls: 4, lines: [] };
    out.set(file, { cls: cls < 0 ? old.cls : Math.min(cls, old.cls), lines: [...old.lines, ...(e.lines ?? []).map(range)] });
  }
  return out;
}

const tags = (v) => [...new Set(Array.isArray(v) ? v.map((t) => (typeof t === 'string' ? t : t.tag ?? t.risk)) : Object.keys(v ?? {}))].sort();
const acId = (a) => (typeof a === 'string' ? a : a.id ?? a.ac);
function criteria(plan, goal) {
  const tasks = plan?.tasks ?? [], top = plan?.acceptance ?? [];
  const ids = new Set([...(goal ?? '').matchAll(/^- (AC\d+)\./gm)].map((m) => m[1]).concat(top.map(acId)));
  return [...ids].map((id) => { // primary tasks only (`done_check.acceptance`), never `also`
    const owned = tasks.filter((t) => t.done_check?.acceptance?.includes(id) && t.owner_agent);
    return { id, owner: owned.length > 0, test: owned.some((t) => has(t.done_check.tests)) };
  });
}

function scoreItem(F, clone, item, label, review, missing) {
  const id = item.id, res = join(F, 'res', id), miss = (what) => missing.push(`${id}: ${what}`);
  const load = (name) => json(join(res, `${name}.json`)) ?? (miss(`${name}.json`), null);
  const triage = load('triage'), locate = load('locate'), plan = load('plan');
  for (const f of ['plancheck.exit', 'intakecheck.exit']) if (!existsSync(join(res, f))) miss(f);
  const goal = text(join(F, 'out', id, 'goal.md'));
  if (goal === null) miss('goal.md');
  if (!label) miss('label');
  const rev = review?.items?.find((r) => r.id === id);
  if (!rev) miss('review entry');

  let real = [];
  try { real = realChange(clone, item.base, item.commit); } catch (e) { miss(`git diff (${e.message.split('\n')[0]})`); }
  const out = listed(locate), cls = (f) => out.get(f)?.cls ?? 4;
  const existing = real.filter((f) => !f.added);
  const hunks = (files) => {
    const all = files.flatMap((f) => f.hunks.map((h) => ({ file: f.file, h, hit: (out.get(f.file)?.lines ?? []).some(([a, b]) => a <= h[1] && b >= h[0]) })));
    return { ...ratio(all.filter((x) => x.hit).length, all.length), missed: all.filter((x) => !x.hit).map((x) => `${x.file}:${x.h.join('-')}`) };
  };
  const mustShould = [...out.values()].filter((e) => e.cls <= 1).length;

  const questions = existsSync(join(F, 'queue', id))
    ? readdirSync(join(F, 'queue', id)).filter((n) => n.endsWith('.meta.json')).map((n) => json(join(F, 'queue', id, n))) : [];
  const decisions = item.kind === 'vague' ? (item.decisions ?? []).filter((d) => d.outcome !== false).map((d) => {
    const m = rev?.decisions?.find((x) => x.id === d.id);
    if (rev && !m) miss(`review of decision ${d.id}`);
    return { id: d.id, mark: m && has(m.evidence) ? m.mark : 'absent' };
  }) : [];

  const planTags = plan && tags(plan.risk_tags), triageTags = triage && tags(triage.risk_tags ?? triage.reviewers?.forced_by_risk);
  const acs = criteria(plan, goal);
  return {
    id, kind: item.kind,
    intake: {
      recall: ratio(decisions.filter((d) => d.mark === 'as-key').length, decisions.length), decisions,
      code_answerable: ratio(questions.filter((q) => q?.kind === 'code').length, questions.length),
      check_passes: goal !== null && exit0(join(res, 'intakecheck.exit')),
    },
    triage: { label: label?.lane ?? null, lane: triage?.lane ?? null },
    locate: {
      changed: real.map((f) => ({ file: f.file, added: f.added, class: CLASSES[cls(f.file)] })),
      outside_no_impact: ratio(existing.filter((f) => cls(f.file) < 4).length, existing.length),
      strict_recall: ratio(real.filter((f) => cls(f.file) <= 2).length, real.length),
      focus: ratio(mustShould, real.length),
      must_hunks: hunks(existing.filter((f) => cls(f.file) === 0)),
      all_hunks: hunks(existing), // information only, no gate
    },
    plan: {
      check_passes: plan !== null && exit0(join(res, 'plancheck.exit')),
      acs, acs_complete: acs.length > 0 && acs.every((a) => a.owner && a.test),
      risk_tags: planTags, triage_tags: triageTags,
      tags_equal: !!plan && !!triage && JSON.stringify(planTags) === JSON.stringify(triageTags),
      builder_can_start: rev?.builder_can_start === true && has(rev.evidence),
      risk_tagged: rev?.risk_tagged === true && has(rev.evidence), // information only, no gate
    },
  };
}

function step0(F, review, gates, missing) {
  const sample = json(join(F, 'sample.json'))?.files ?? [], want = gates.steps['0_map'].target.spot_check_files;
  if (sample.length !== want) missing.push(`sample.json: ${sample.length} of ${want} files`);
  const files = sample.map((file) => {
    const r = review?.step0?.find((x) => x.file === file);
    if (!r) missing.push(`step 0 review of ${file}`);
    const ok = (k) => r?.[k] === true && has(r.evidence);
    return { file, section_ok: ok('section_ok'), risk_ok: ok('risk_ok') };
  });
  const summary = load(F, 'setup/summary.json', missing); // no summary = not measured = fail
  if (!existsSync(join(F, 'setup', 'exit'))) missing.push('setup/exit');
  return {
    unowned_files: summary?.unowned_files ?? null,
    review_items: summary?.review_items ?? null,
    setup_exit: /^\d+$/.test(text(join(F, 'setup', 'exit'))?.trim() ?? '') ? +text(join(F, 'setup', 'exit')) : null,
    spot_check: ratio(files.filter((f) => f.section_ok && f.risk_ok).length, Math.max(sample.length, want)), files,
  };
}

const atLeast = (v, m) => v !== null && v >= m, atMost = (v, m) => v !== null && v <= m;
// gate key -> [metric in totals, test(value, mark)]
const GATES = {
  unowned_files_max: ['unowned_files', atMost], setup_exit_after_zi_map: ['setup_exit', (v, m) => v === m],
  review_items_max: ['review_items', atMost], spot_check_correct_min: ['spot_check', atLeast],
  spot_check_files: ['spot_check_files', atLeast], outcome_recall_min: ['outcome_recall', atLeast],
  code_answerable_max: ['code_answerable', atMost], goals_passing_check: ['goals_passing', (v) => v === 1],
  agreement_min: ['agreement', atLeast], under_triage_max: ['under_triage', atMost],
  existing_outside_no_impact_min: ['outside_no_impact', atLeast], strict_recall_min: ['strict_recall', atLeast],
  focus_median_max: ['focus_median', atMost], must_hunks_hit_min: ['must_hunks', atLeast],
  plan_check_passing: ['plan_check', (v) => v === 1], every_ac_owner_and_test: ['acs_complete', (v) => v === 1],
  risk_tags_equal_triage: ['tags_equal', (v) => v === 1], builder_can_start_min: ['builder_can_start', atLeast],
};

export function score(F) {
  const gates = json(join(HERE, 'gates.json')), missing = [];
  const key = load(F, 'private/items.json', missing), labels = load(F, 'private/labels.json', missing), review = load(F, 'private/review.json', missing);
  const clone = load(F, 'project.json', missing)?.clone;
  const truth = (Array.isArray(key) ? key : key?.items ?? []).filter((i) => i.id);
  if (truth.length !== gates.items.count) missing.push(`items.json: ${truth.length} of ${gates.items.count} items`);
  const items = truth.map((i) => scoreItem(F, clone, i, labels?.find((l) => l.id === i.id), review, missing));
  const map = step0(F, review, gates, missing);

  const count = (test) => ratio(items.filter(test).length, items.length);
  const count0 = (n) => ({ n, d: null, value: n });
  const totals = {
    unowned_files: count0(map.unowned_files), setup_exit: count0(map.setup_exit), review_items: count0(map.review_items),
    spot_check: map.spot_check, spot_check_files: count0(map.files.length),
    outcome_recall: sum(items.map((i) => i.intake), 'recall'),
    code_answerable: sum(items.map((i) => i.intake), 'code_answerable'),
    goals_passing: count((i) => i.intake.check_passes),
    agreement: count((i) => i.triage.lane !== null && i.triage.lane === i.triage.label),
    under_triage: count((i) => i.triage.lane === null || i.triage.lane < i.triage.label),
    outside_no_impact: sum(items.map((i) => i.locate), 'outside_no_impact'),
    strict_recall: sum(items.map((i) => i.locate), 'strict_recall'),
    focus_median: count0(median(items.filter((i) => i.locate.focus.d).map((i) => i.locate.focus.value))),
    must_hunks: sum(items.map((i) => i.locate), 'must_hunks'),
    all_hunks: sum(items.map((i) => i.locate), 'all_hunks'),
    plan_check: count((i) => i.plan.check_passes), acs_complete: count((i) => i.plan.acs_complete),
    tags_equal: count((i) => i.plan.tags_equal),
    builder_can_start: count0(items.filter((i) => i.plan.builder_can_start).length),
  };
  if (!totals.code_answerable.d) totals.code_answerable.value = 0; // no questions asked, none answerable from code

  const steps = Object.fromEntries(Object.entries(gates.steps).map(([name, g]) => {
    const checks = Object.entries(g.target).map(([gate, target]) => {
      const [metric, test] = GATES[gate], t = totals[metric], baseline = g.baseline[gate];
      return { gate, ...t, target, baseline, meets_target: test(t.value, target), meets_baseline: test(t.value, baseline) };
    });
    const verdict = checks.every((c) => c.meets_target) ? 'pass' : checks.every((c) => c.meets_baseline) ? 'ready with limits' : 'fail';
    return [name, { verdict, checks }];
  }));
  const verdicts = Object.values(steps).map((s) => s.verdict);
  const verdict = missing.length || verdicts.includes('fail') ? 'fail' : verdicts.includes('ready with limits') ? 'ready with limits' : 'pass';
  return { verdict, missing, steps, totals, step0: map, items };
}

function report(r) {
  const num = (v) => (v === null ? 'not measured' : Number.isInteger(v) ? String(v) : v.toFixed(3));
  const raw = (x) => (x.d === null ? num(x.value) : `${num(x.value)} (${x.n}/${x.d})`);
  const table = (head, rows) => ['', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${row.map((c) => String(c).replaceAll('|', '\\|')).join(' | ')} |`), ''];
  const list = (a) => a.join(', ') || '-';
  const perItem = {
    '1_intake': [['item', 'kind', 'recall', 'decisions', 'code questions', 'goal check'], (i) => [i.id, i.kind, raw(i.intake.recall),
      list(i.intake.decisions.map((d) => `${d.id} ${d.mark}`)), raw(i.intake.code_answerable), i.intake.check_passes]],
    '2_triage': [['item', 'label', 'lane'], (i) => [i.id, i.triage.label ?? '-', i.triage.lane ?? '-']],
    '3_locate': [['item', 'outside No impact', 'strict recall', 'focus', 'Must hunks', 'all hunks', 'changed files', 'missed hunks'],
      (i) => [i.id, ...['outside_no_impact', 'strict_recall', 'focus', 'must_hunks', 'all_hunks'].map((k) => raw(i.locate[k])),
        list(i.locate.changed.map((f) => `${f.file}${f.added ? ' (new)' : ''}: ${f.class}`)), list(i.locate.all_hunks.missed)]],
    '4_plan': [['item', 'plan check', 'ACs (owner/test)', 'plan tags', 'triage tags', 'builder can start', 'risk tagged'],
      (i) => [i.id, i.plan.check_passes, list(i.plan.acs.map((a) => `${a.id} ${a.owner}/${a.test}`)), list(i.plan.risk_tags ?? []),
        list(i.plan.triage_tags ?? []), i.plan.builder_can_start, i.plan.risk_tagged]],
  };
  const out = [`# Factory final test: ${r.verdict.toUpperCase()}`, '', ...Object.entries(r.steps).map(([n, s]) => `- ${n}: ${s.verdict}`)];
  if (r.missing.length) out.push('', '## Missing', '', ...r.missing.map((m) => `- ${m}`));
  for (const [name, s] of Object.entries(r.steps)) {
    out.push('', `## ${name}: ${s.verdict}`, ...table(['gate', 'result', 'target', 'baseline', 'meets'],
      s.checks.map((c) => [c.gate, raw(c), c.target, c.baseline, c.meets_target ? 'target' : c.meets_baseline ? 'baseline' : 'neither'])));
    if (perItem[name]) out.push(...table(perItem[name][0], r.items.map(perItem[name][1])));
    else out.push(...table(['file', 'section ok', 'risk ok'], r.step0.files.map((f) => [f.file, f.section_ok, f.risk_ok])));
  }
  return out.join('\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--hashes')) { console.log(JSON.stringify(hashes())); process.exit(0); }
  const at = process.argv.indexOf('--final'), F = at > 0 ? process.argv[at + 1] : '/home/claude/final';
  const frozen = json(join(F, 'frozen.json'));
  const changed = Object.entries(hashes()).filter(([k, v]) => frozen?.[k] !== v).map(([k]) => k);
  if (changed.length) { console.error(`not frozen: ${changed.join(', ')}`); process.exit(2); }
  const result = score(F);
  writeFileSync(join(F, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  writeFileSync(join(F, 'REPORT.md'), report(result));
  console.log(`verdict: ${result.verdict}`);
  if (result.missing.length) { console.error(`missing:\n${result.missing.join('\n')}`); process.exit(1); }
}
