// Proves the scorer on fake outputs in the real shapes: a copy of score.mjs and gates.json in its own git checkout.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = mkdtempSync(join(tmpdir(), 'score-'));
after(() => rmSync(ROOT, { recursive: true, force: true }));
const put = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
};
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
const commitAll = (dir, message) => { git(dir, 'add', '-A'); git(dir, 'commit', '-qm', message); return git(dir, 'rev-parse', 'HEAD'); };

// ---- one project clone for all tests ----
const CLONE = join(ROOT, 'clone');
const body = (name) => Array.from({ length: 30 }, (_, i) => `export const ${name}${i + 1} = 'value ${i + 1}';`);
const write = (path, rows) => put(join(CLONE, path), rows.join('\n') + '\n');
const SAMPLE = Array.from({ length: 20 }, (_, i) => `src/sample/s${i + 1}.ts`);
mkdirSync(CLONE);
git(CLONE, 'init', '-q');
for (const n of ['a', 'b', 'old', 'gone']) write(`src/${n}.ts`, body(n));
for (const f of SAMPLE) write(f, ['const sampled = true;']);
const BASE = commitAll(CLONE, 'base');
const a = body('a');
a[9] = 'export const a10 = 0;';
a[24] = 'export const a25 = 0;';
a.splice(1, 0, '// inserted one', '// inserted two'); // shifts every later line: old 10 is new 12
write('src/a.ts', a);
write('src/b.ts', body('b').map((l, i) => (i === 4 ? 'export const b5 = 0;' : l)));
git(CLONE, 'mv', 'src/old.ts', 'src/renamed.ts');
write('src/renamed.ts', body('old').map((l, i) => (i === 7 ? 'export const old8 = 0;' : l)));
rmSync(join(CLONE, 'src/gone.ts'));
write('src/new.ts', ['export const fresh = 1;']);
for (const f of ['src/a.test.ts', 'src/x.integration-spec.ts', 'testing/help.ts', 'src/a.stories.tsx', 'README.md', '.github/workflows/ci.yml',
  'Dockerfile', 'docker-compose.yml', 'locales/generated/en.ts', 'locales/en/x.json', 'e2e/run.ts', 'pnpm-lock.yaml', 'logo.svg', 'src/__snapshots__/a.snap']) write(f, ['skipped']);
const HEAD = commitAll(CLONE, 'change');
const TREE = git(CLONE, 'rev-parse', `${HEAD}^{tree}`);
const COMMITS = Array.from({ length: 12 }, (_, i) => git(CLONE, 'commit-tree', TREE, '-p', BASE, '-m', `item ${i + 1}`));
const IDS = [...Array(8)].map((_, i) => `item-${i + 1}`); // scored: 1-4 vague, 5-8 clear
const SOURCES = [{ id: 'item-9', kind: 'vague', step: 'intake' }, { id: 'item-10', kind: 'vague', step: 'plan' }, { id: 'item-11', kind: 'clear', step: 'triage' }];
const ALL = [...IDS, ...SOURCES.map((c) => c.id)];
const kindOf = (id) => SOURCES.find((c) => c.id === id)?.kind ?? (IDS.indexOf(id) < 4 ? 'vague' : 'clear');
// Shuffled opaque ids, as the reviewers see them.
const view = (id) => `item-${((ALL.indexOf(id) * 4 + 3) % 11) + 1}`;
const PLANTED = {
  intake: { file: 'out', name: 'goal.md', field: '- D1: Who may restore? → Anyone signed in.' },
  plan: { file: 'res', name: 'plan.json', field: 'tasks.0.files.1' },
  triage: { file: 'res', name: 'triage.json', field: 'reviewers.forced_by_risk' },
};
const HEADREV = JSON.parse(readFileSync(join(FINAL, 'gates.json'), 'utf8')).project;
const GOAL = `## Security and privacy
- auth: admins only [decided: Ana, 2026-12-16, D1]
## Compatibility
- Class: breaking
## Acceptance criteria
- AC1. The API shall respond \`200\`.
`;
const outputs = () => ({
  goal: GOAL,
  triage: { lane: 2, reasons: ['2 sections touched'], reviewers: { routed: ['api'], forced_by_risk: [{ tag: 'auth', reviewer: 'security' }] }, impact_status: 'partial' },
  locate: { entries: [
    { file: 'src/a.ts', class: 'Must change', lines: [[1, 1], [10, 10], [25, 25]] }, // old-side numbers
    { file: 'src/b.ts', class: 'Must change', lines: [[4, 6]] },
    { file: 'src/old.ts', class: 'Must change', lines: [[8, 8]] },
    { file: 'src/gone.ts', class: 'Must change', lines: [[1, 30]] },
    { file: 'src/<new file>', class: 'Must change', new: true, folder: 'src', lines: [] },
  ] },
  plan: { risk_tags: ['auth'], acceptance: [{ id: 'AC1', text: 'The API shall respond `200`.', verified: [] }],
    tasks: [{ id: 'api/api', owner_agent: 'api-agent', done_check: { commands: [], tests: ['src/a.test.ts'], acceptance: ['AC1'], also: [] } }] },
  questions: [],
});
const answer = (id, decisions) => ({ id, decisions, builder_can_start: true, risk_tagged: true, faults: [], evidence: 'src/a.ts:10' });
const named = (c) => ({ file: `${PLANTED[c.step].file}/${view(c.id)}/${PLANTED[c.step].name}`, field: PLANTED[c.step].field, what: 'wrong', evidence: 'src/a.ts:10' });
const PLANTED_FILE = SAMPLE[0];
function audited() {
  const targets = [...ALL.map((_, i) => `a:items[${i}].builder_can_start`), ...ALL.map((_, i) => `a:items[${i}].risk_tagged`), ...SAMPLE.slice(1, 9).map((_, i) => `a:step0[${i + 1}].section_ok`)];
  return { targets, audit: targets.map((target) => ({ target, upheld: true, evidence: 'src/a.ts:10' })) };
}
function world() {
  const items = Object.fromEntries(ALL.map((id) => [id, { ...outputs(), questions: kindOf(id) === 'vague' ? ['decision'] : [] }]));
  const review = () => ({
    step0: SAMPLE.map((file) => ({ file, section_ok: file !== PLANTED_FILE, risk_ok: true, evidence: `${file} "const sampled = true;"` })),
    items: ALL.map((id) => ({
      ...answer(view(id), kindOf(id) === 'vague' ? [{ id: 'D1', mark: 'as-key', evidence: 'goal.md: "- auth: admins only"' }] : []),
      faults: SOURCES.filter((c) => c.id === id).map(named),
    })),
  });
  return {
    items,
    truth: ALL.map((id, n) => ({ id, base: BASE, commit: COMMITS[n], kind: kindOf(id), decisions: kindOf(id) === 'vague' ? [{ id: 'D1', outcome: true }] : [] })),
    skipped: [], order: COMMITS.slice(0, 11).map((commit) => ({ commit, base: BASE })),
    labels: ALL.map((id) => ({ id, lane: 2 })),
    reviews: { a: review(), b: review() },
    ...audited(),
    controls: {
      map: Object.fromEntries(ALL.map((id) => [view(id), id])),
      controls: SOURCES.map((c) => ({ id: view(c.id), from: c.id, step: c.step, fault: 'x', file: `${PLANTED[c.step].file}/${c.id}/${PLANTED[c.step].name}`, field: PLANTED[c.step].field, expect: 'x' })).concat({ step: 'map', file: PLANTED_FILE, expect: 'section_ok false' }),
    },
    sources: SOURCES,
    cards: { data: { section: 'data', risk: [{ paths: ['src/b*.ts'], tags: ['payments'] }, { paths: ['db/**'], tags: ['migrations'] }] } },
    summary: { first_review_items: 3, unowned_files: 0, review_items: 0, exit: 0 },
    sample: SAMPLE,
    project: { url: HEADREV.url, head: `${HEADREV.head}abc`, clone: CLONE },
    runlog: [{ agent: 'r1', event: 'start', at: '2026-12-21T10:00:00Z' }, { agent: 'r1', event: 'end', at: '2026-12-21T11:00:00Z' }],
    frozen: (f) => f,
    extra: {},
  };
}
let n = 0;
function run(edit = () => {}, { beforeScore, repair, archive = !!repair } = {}) {
  const root = join(ROOT, `run${n++}`), F = join(root, 'final'), repo = join(root, 'code'), code = join(repo, 'factory-core/eval/final');
  mkdirSync(code, { recursive: true });
  for (const f of ['score.mjs', 'score-helpers.mjs', 'gates.json']) copyFileSync(join(FINAL, f), join(code, f));
  put(join(code, 'prompts', 'P.md'), 'prompt\n');
  git(repo, 'init', '-q');
  const frozenFrom = commitAll(repo, 'scorer');
  if (repair) { put(join(repo, repair), '// repaired\n'); commitAll(repo, 'repair'); }

  const w = world();
  edit(w);
  put(join(F, 'project.json'), w.project);
  put(join(F, 'order.json'), { seed: 's', commits: w.order });
  put(join(F, 'private/items.json'), { items: w.truth, skipped: w.skipped });
  put(join(F, 'private/control-sources.json'), w.sources);
  for (const [name, card] of Object.entries(w.cards)) put(join(F, 'setup/source/factory/cards', `${name}.json`), card);
  put(join(F, 'review/audit-targets.json'), w.targets);
  if (archive) put(join(F, 'void-1/frozen.json'), {});
  put(join(F, 'private/labels.json'), w.labels);
  put(join(F, 'private/controls.json'), w.controls);
  put(join(F, 'sample.json'), { seed: 's', files: w.sample });
  if (w.summary) put(join(F, 'setup/summary.json'), w.summary);
  for (const who of ['a', 'b']) if (w.reviews[who]) put(join(F, `review/${who}.json`), w.reviews[who]);
  put(join(F, 'review/audit.json'), w.audit);
  put(join(F, 'runlog.jsonl'), w.runlog.map((r) => JSON.stringify(r)).join('\n') + '\n');
  for (const [name, data] of Object.entries(w.extra)) put(join(F, name), data);
  for (const [id, item] of Object.entries(w.items)) {
    for (const step of ['triage', 'locate', 'plan']) put(join(F, 'res', id, `${step}.json`), item[step]);
    put(join(F, 'res', id, 'plancheck.exit'), item.plancheck ?? '0\n');
    put(join(F, 'res', id, 'intakecheck.exit'), item.intakecheck ?? '0\n');
    put(join(F, 'out', id, 'goal.md'), item.goal);
    put(join(F, 'review-view/out', view(id), 'goal.md'), item.goal);
    put(join(F, 'review-view/res', view(id), 'plan.json'), item.plan);
    item.questions.forEach((kind, i) => {
      put(join(F, 'queue', id, `${i + 1}.q.txt`), 'who?\n');
      put(join(F, 'queue', id, `${i + 1}.meta.json`), { decision_id: null, kind, evidence: kind === 'code' ? 'src/a.ts:10' : '' });
    });
  }
  const score = (...args) => spawnSync(process.execPath, [join(code, 'score.mjs'), ...args], { encoding: 'utf8' });
  const hashes = JSON.parse(score('--hashes').stdout);
  const beacon = 'b'.repeat(40), seed = createHash('sha256').update(beacon).digest('hex');
  put(join(F, 'frozen.json'), w.frozen({ ...hashes, beacon, seed, at: '2026-12-21T09:00:00Z', ...(repair && { refrozen_from: frozenFrom }) }));
  beforeScore?.(code);
  const p = score('--final', F);
  const r = p.status === 2 ? null : JSON.parse(readFileSync(join(F, 'results.json'), 'utf8'));
  return { ...p, r, report: r && readFileSync(join(F, 'REPORT.md'), 'utf8') };
}

const each = (w, f, ids = IDS) => ids.forEach((id) => f(w.items[id]));
const review = (w, id) => ['a', 'b'].map((who) => w.reviews[who].items.find((x) => x.id === view(id)));
const check = (r, gate) => Object.values(r.steps).flatMap((s) => s.checks).find((c) => c.gate === gate);
const notPassing = (r) => Object.entries(r.steps).filter(([, s]) => s.verdict !== 'pass').map(([name]) => name);

test('a perfect input scores 100% and passes everything', () => {
  const { r, status, stderr, report } = run();
  assert.equal(status, 0, stderr);
  assert.equal(r.verdict, 'pass', JSON.stringify([r.void, r.ledger.slice(0, 3)]));
  for (const k of ['spot_check', 'outcome_recall', 'goals_passing', 'agreement', 'outside_no_impact', 'strict_recall', 'must_hunks', 'plan_check', 'acs_complete', 'tags_equal']) assert.equal(r.totals[k].value, 1, k);
  assert.equal(r.items.length, 8);
  assert.equal(r.totals.strict_recall.d, 40); // only a, b, renamed, gone, new in each item
  assert.equal(r.totals.strict_recall.median, 1);
  assert.equal(r.grader.agreement.value, 1);
  assert.deepEqual([r.overclaims.count, r.ledger.length, r.tooling_bugs.length], [0, 0, 0]);
  assert.match(report, /^# Factory final test: PASS/);
  for (const x of [...IDS, ...SAMPLE, ...SOURCES.map((c) => view(c.id))]) assert.ok(report.includes(x), x);
});

test('an empty input scores 0% and does not pass', () => {
  const { r } = run((w) => {
    each(w, (i) => Object.assign(i, { goal: '', triage: { lane: 0 }, locate: { entries: [] }, plan: {}, plancheck: '1\n', intakecheck: '1\n' }));
    w.reviews = { a: { step0: [], items: [] }, b: { step0: [], items: [] } };
    w.summary = { first_review_items: 99, unowned_files: 9, review_items: 9, exit: 1 };
  });
  assert.equal(r.verdict, 'void');
  for (const k of ['spot_check', 'outcome_recall', 'goals_passing', 'agreement', 'outside_no_impact', 'strict_recall', 'must_hunks', 'plan_check', 'acs_complete', 'tags_equal', 'builder_can_start', 'risk_tagged']) assert.ok(!r.totals[k].value, k);
  assert.deepEqual(notPassing(r), ['0_map', '1_intake', '2_triage', '3_locate', '4_plan']);
});

// ---- one test per gate ----
const yesAt = (who, id, field) => `${who}:items[${ALL.indexOf(id)}].${field}`;
const refute = (w, target, evidence = 'src/a.ts:10') => { w.targets.push(target); w.audit.push({ target, upheld: false, counterexample: evidence, evidence: '' }); };
const no = (field, ids) => (w) => ids.forEach((id) => review(w, id).forEach((x) => { x[field] = false; }));
const GATES = {
  unowned_files_max: (w) => { w.summary.unowned_files = 1; },
  setup_exit_after_zi_map: (w) => { w.summary.exit = 1; },
  first_review_items_max: (w) => { w.summary.first_review_items = 21; },
  spot_check_correct_min: (w) => { for (const i of [1, 2, 3]) for (const x of ['a', 'b']) w.reviews[x].step0[i].risk_ok = false; },
  spot_check_files: (w) => { w.sample = SAMPLE.slice(1); },
  outcome_recall_min: (w) => review(w, 'item-1').forEach((x) => { x.decisions[0].mark = 'differently'; }),
  code_answerable_max: (w) => { w.items['item-1'].questions = ['code']; },
  clear_item_questions_max: (w) => { w.items['item-5'].questions = ['decision', 'decision']; },
  goals_passing_check: (w) => { w.items['item-1'].intakecheck = '1\n'; },
  agreement_min: (w) => each(w, (i) => { i.triage.lane = 3; }, IDS.slice(0, 2)),
  under_triage_max: (w) => { w.items['item-1'].triage.lane = 1; },
  existing_outside_no_impact_min: (w) => each(w, (i) => { i.locate.entries[1].class = 'No impact'; }, IDS.slice(0, 2)),
  strict_recall_min: (w) => each(w, (i) => { for (const e of i.locate.entries.slice(1)) e.class = 'Verify only'; }),
  focus_median_max: (w) => each(w, (i) => { for (let k = 0; k < 11; k++) i.locate.entries.push({ file: `src/extra${k}.ts`, class: 'Should change', lines: [] }); }),
  must_hunks_hit_min: (w) => each(w, (i) => { i.locate.entries[0].lines = [[12, 12], [27, 27]]; }), // new-side numbers miss
  plan_check_passing: (w) => { w.items['item-1'].plancheck = '1\n'; },
  every_ac_owner_and_test: (w) => { w.items['item-1'].plan.tasks[0].done_check.tests = []; },
  builder_can_start_min: no('builder_can_start', ['item-1', 'item-2']),
  risk_tagged_min: no('risk_tagged', ['item-1', 'item-2']),
};
for (const [gate, edit] of Object.entries(GATES)) {
  test(`gate ${gate} is enforced`, () => {
    const { r } = run(edit);
    assert.equal(check(r, gate).meets_target, false, JSON.stringify(check(r, gate)));
    assert.notEqual(r.verdict, 'pass');
  });
}
test('every gate in gates.json has a test', () => {
  const gates = JSON.parse(readFileSync(join(FINAL, 'gates.json'), 'utf8'));
  for (const s of Object.values(gates.steps)) for (const g of Object.keys(s.target)) assert.ok(GATES[g], g);
});

// ---- planted faults ----
test('locate has no baseline: pass or fail only', () => {
  const { r } = run(GATES.must_hunks_hit_min);
  assert.equal(r.steps['3_locate'].verdict, 'fail');
  assert.equal(check(r, 'must_hunks_hit_min').baseline, null);
});

test('an early insertion: hunks are read on the old side', () => {
  const { r } = run(GATES.must_hunks_hit_min);
  assert.deepEqual(r.items[0].locate.must_hunks.missed, ['src/a.ts:1-1', 'src/a.ts:10-10', 'src/a.ts:25-25']);
});

test('a rename counts at its new path, a delete as an existing file', () => {
  const { r } = run((w) => each(w, (i) => { i.locate.entries.splice(2, 2); }));
  const changed = r.items[0].locate.changed.filter((f) => f.class === 'no');
  assert.deepEqual(changed.map((f) => [f.file, f.added]).sort(), [['src/gone.ts', false], ['src/renamed.ts', false]]);
  assert.deepEqual([r.items[0].locate.outside_no_impact.n, r.items[0].locate.outside_no_impact.d], [2, 4]);
});

test('a new-file placeholder hits an added file only in its folder', () => {
  const { r } = run((w) => { w.items['item-1'].locate.entries[4].folder = 'src/other'; });
  assert.equal(r.items[0].locate.strict_recall.n, 4);
  assert.equal(r.items[1].locate.strict_recall.n, 5);
});


test('items out of order.json order void the run; a logged skip does not', () => {
  assert.match(run((w) => { w.order.reverse(); }).r.void.join(), /order\.json/);
  const skip = (w) => { w.order.unshift({ commit: 'f'.repeat(40) }); };
  assert.match(run(skip).r.void.join(), /order\.json/);
  assert.equal(run((w) => { skip(w); w.skipped = [{ commit: 'f'.repeat(40), reason: 'too big' }]; }).r.verdict, 'pass');
});

test('a commit mismatch or an edited gates.json is refused', () => {
  const moved = run(() => {}, { beforeScore: (code) => git(code, 'commit', '-q', '--allow-empty', '-m', 'later') });
  assert.equal(moved.status, 2);
  assert.match(moved.stderr, /not frozen: code_commit/);
  const edited = run(() => {}, { beforeScore: (code) => put(join(code, 'gates.json'), { version: 3 }) });
  assert.match(edited.stderr, /not frozen: gates_sha256/);
  const helpers = run(() => {}, { beforeScore: (code) => put(join(code, 'score-helpers.mjs'), readFileSync(join(code, 'score-helpers.mjs'), 'utf8') + '\n') });
  assert.match(helpers.stderr, /not frozen: score-helpers/);
});





test('tooling bugs are listed apart from the ledger', () => {
  const { r, report } = run((w) => { w.extra['tooling-bugs.json'] = ['run.mjs lost a log line']; });
  assert.deepEqual([r.tooling_bugs.length, r.ledger.length, r.verdict], [1, 0, 'pass']);
  assert.match(report, /run\.mjs lost a log line/);
});





test('Rallly counts are printed beside locate as context and never enter a verdict', () => {
  const { rallly_context: context } = JSON.parse(readFileSync(join(FINAL, 'gates.json'), 'utf8')).steps['3_locate'];
  const { r, report } = run();
  const locate = report.slice(report.indexOf('## 3_locate'), report.indexOf('## 4_plan'));
  for (const [k, v] of Object.entries(context)) assert.ok(locate.includes(`- ${k}: ${v}`), k);
  assert.equal(r.steps['3_locate'].verdict, 'pass'); // our 100% is not compared with them
  assert.equal(run(GATES.must_hunks_hit_min).r.steps['3_locate'].verdict, 'fail');
});

// ---- v3: controls ----
const missed = (w, id, edit) => edit(w.reviews.b.items[ALL.indexOf(id)]);
test('a control is caught only by its file and field, from both reviewers', () => {
  for (const edit of [(x) => { x.faults = []; }, (x) => { x.faults[0].field = 'tasks.0.files.0'; }, (x) => { x.faults[0].file = x.faults[0].file.replace('plan.json', 'locate.json'); }, (x) => { x.faults[0].evidence = 'src/a.ts:999'; }]) {
    const { r } = run((w) => missed(w, 'item-10', edit));
    assert.deepEqual(r.grader.barred_steps, ['4_plan']);
    assert.deepEqual(notPassing(r), ['4_plan']);
  }
  const other = run((w) => missed(w, 'item-10', (x) => { x.faults[0].field = '$.tasks[0].files[1]'; x.faults[0].file = `F/review-view/${x.faults[0].file}`; }));
  assert.deepEqual(other.r.grader.barred_steps, []);
  assert.deepEqual(run((w) => missed(w, 'item-9', (x) => { x.faults = []; })).r.grader.barred_steps, ['1_intake']);
});

test('marking everything unsound earns nothing', () => {
  const { r } = run((w) => { for (const who of ['a', 'b']) for (const x of w.reviews[who].items) Object.assign(x, { sound: false, faults: [], why: 'all wrong' }); });
  assert.equal(r.grader.controls.filter((c) => c.id !== 'map' && c.caught).length, 0); // no item control
  assert.deepEqual(r.grader.barred_steps.sort(), ['1_intake', '4_plan']);
  assert.equal(r.verdict, 'fail');
});

test('controls are left out of every metric; findings on real items go to the ledger only', () => {
  const { r } = run((w) => {
    Object.assign(w.items['item-9'], { locate: { entries: [] }, plancheck: '1\n', intakecheck: '1\n', questions: ['code'] });
    w.items['item-9'].triage.lane = 0;
    w.reviews.a.items[0].faults.push({ file: `res/${view('item-1')}/locate.json`, field: 'entries.0', what: 'wrong class', evidence: 'src/a.ts:10' });
  });
  assert.equal(r.verdict, 'pass');
  assert.deepEqual(r.ledger.map((l) => [l.step, l.item, l.metric]), [['3_locate', 'item-1', 'reviewer finding']]);
});

// ---- v3: the auditor's sample ----
test('a refutation with valid evidence on a sampled target turns a yes into no', () => {
  const { r } = run((w) => {
    refute(w, `a:items[0].decisions[0]`);
    refute(w, yesAt('b', 'item-2', 'builder_can_start'));
    refute(w, 'a:step0[1].risk_ok');
    refute(w, `claim:${view('item-1')}:res/${view('item-1')}/locate.json:3`);
  });
  assert.deepEqual([r.totals.outcome_recall.n, r.totals.builder_can_start.value, r.totals.spot_check.n], [3, 7, 18]);
  assert.ok(r.ledger.some((l) => l.metric === 'refuted claim' && l.item === 'item-1' && l.step === '3_locate'));
});

test('unsampled, unreached and unevidenced audit answers change nothing', () => {
  const { r } = run((w) => {
    Object.assign(w.audit[0], { upheld: false, evidence: 'src/a.ts:999' }); // fake refutation
    Object.assign(w.audit[1], { upheld: true, evidence: '' }); // lazy uphold
    w.audit.push({ target: yesAt('a', 'item-4', 'decisions[0]'), upheld: false, counterexample: 'src/a.ts:10' }); // not sampled
  });
  assert.equal(r.totals.builder_can_start.value, 8);
  assert.equal(r.totals.outcome_recall.n, 4);
  assert.equal(r.grader.auditor.answered, 28);
  assert.deepEqual(r.grader.barred_steps, []);
});

test('low agreement bars every AI-graded gate', () => {
  const { r } = run((w) => { for (const x of w.reviews.b.step0) x.section_ok = x.risk_ok = false; });
  assert.ok(r.grader.agreement.value < 0.8);
  assert.deepEqual(notPassing(r), ['0_map', '1_intake', '4_plan']);
});

// ---- v3: evidence ----
test('evidence is a real quote, or a line inside the diff or a cited range', () => {
  const fake = ['src/a.ts:999', 'src/sample/s1.ts:1', 'src/a.ts "this text is nowhere"', 'src/a.ts "a1"'];
  const { r } = run((w) => fake.forEach((evidence, i) => review(w, IDS[i]).forEach((x) => { x.evidence = evidence; })));
  assert.equal(r.totals.builder_can_start.value, 4);
  const good = ['src/a.ts:25', 'F/setup/source/src/a.ts "export const a10 = 0;"', 'src/b.ts:20', 'src/gone.ts:30'];
  const ok = run((w) => {
    good.forEach((evidence, i) => review(w, IDS[i]).forEach((x) => { x.evidence = evidence; }));
    w.items['item-3'].locate.entries[1].lines.push([20, 20]); // a range the output cites
  });
  assert.equal(ok.r.totals.builder_can_start.value, 8, JSON.stringify(ok.r.items.map((i) => i.plan.builder_can_start)));
});

test("an owner's code answer without valid evidence still counts, and gets a ledger row", () => {
  const answered = (evidence) => (w) => {
    w.items['item-1'].questions = [];
    w.extra['queue/item-1/1.meta.json'] = { kind: 'code', evidence };
  };
  const rows = (r) => r.ledger.filter((l) => l.metric === 'code_answer_evidence').length;
  const good = run(answered('src/a.ts "export const a10 = 0;"')).r;
  assert.deepEqual([good.totals.code_answerable.n, rows(good)], [1, 0]);
  for (const evidence of ['', 'src/a.ts:999']) {
    const { r } = run(answered(evidence));
    assert.deepEqual([r.totals.code_answerable.n, rows(r)], [1, 1], evidence);
  }
});

// ---- v3: overclaims ----
const row = (text) => GOAL.replace('- auth: admins only', text);
const claims = (edit) => run((w) => edit(w.items['item-1'], w)).r.overclaims;
test("overclaim 'not touched' uses the map's risk paths, not path words", () => {
  const hit = claims((i) => { i.goal = row('- payments: not touched'); });
  assert.equal(hit.count, 1, JSON.stringify(hit.list));
  assert.equal(hit.verdict, 'ready with limits');
  assert.equal(claims((i) => { i.goal = row('- migrations: not touched'); }).count, 0); // no changed file is tagged
  assert.equal(run((w) => each(w, (i) => { i.goal = row('- payments: unchanged'); }, IDS.slice(0, 2))).r.overclaims.verdict, 'fail');
});

test("overclaim 'additive' looks only at exports of files the Contract names", () => {
  const goal = (file) => (i) => { i.goal = GOAL.replace('Class: breaking', 'Class: additive') + `## Contract\n| \`a10\` | int | no | - | add | [verified: ${file}:1] |\n`; };
  assert.equal(claims(goal('src/gone.ts')).count, 1); // the change deletes it and its exports
  assert.equal(claims(goal('src/a.ts')).count, 0); // gone.ts lost exports, but the Contract names only a.ts
});

test('overclaim: the lane reason counts only below the label; No impact is not one', () => {
  const reason = (lane) => (i) => { i.triage = { ...i.triage, lane, reasons: ['1 file(s) in api, a contract it does not change'] }; };
  assert.equal(claims(reason(1)).count, 1);
  assert.equal(claims(reason(2)).count, 0);
  assert.equal(claims((i) => { i.locate.entries[1].class = 'No impact'; }).count, 0);
});

// ---- v3: void, freeze, budget, items ----
const tripped = (...stages) => (w) => { w.extra['tripwire.json'] = Object.fromEntries(stages.map((s, i) => [`s${i}`, { armed: ['private/items.json'], read: s.read, items: s.items }])); };
test('a tripped item counts as failed, two void the run, an unattributed hit voids', () => {
  const { r } = run(tripped({ read: ['F/private/items.json'], items: ['item-1'] }));
  assert.deepEqual([r.totals.strict_recall.n, r.totals.strict_recall.d, r.totals.plan_check.n, r.totals.agreement.n, r.totals.builder_can_start.value], [35, 40, 7, 7, 7]);
  assert.equal(r.verdict, 'fail');
  assert.equal(run(tripped({ read: ['x'], items: ['item-1', 'item-2'] })).r.verdict, 'void');
  assert.equal(run(tripped({ read: ['x'] })).r.verdict, 'void');
  assert.equal(run(tripped({ read: [], items: [] })).r.verdict, 'pass');
  assert.deepEqual(run(tripped({ read: ['x'], items: ['item-10'] })).r.grader.barred_steps, ['4_plan']);
});

test('one refreeze of run.mjs or plant.mjs only, read from refrozen_from', () => {
  for (const repair of ['factory-core/eval/final/run.mjs', 'factory-core/eval/final/plant.mjs']) assert.equal(run(() => {}, { repair }).r.verdict, 'pass', repair);
  for (const repair of ['factory-core/lib/locate.js', 'factory-core/eval/final/common.mjs', 'factory-core/eval/final/pick.mjs']) {
    const { r, status } = run(() => {}, { repair });
    assert.equal(status, 1, repair);
    assert.match(r.void.join(), /refreeze/);
  }
  const repair = 'factory-core/eval/final/run.mjs';
  assert.match(run((w) => { w.extra['void-2/x'] = ''; }, { repair }).r.void.join(), /second refreeze/);
  assert.match(run(() => {}, { repair, archive: false }).r.void.join(), /void-1/);
});

test('the seed leaves out at; a wrong seed, project URL or head is refused', () => {
  assert.equal(run((w) => { w.frozen = (f) => ({ ...f, at: '2030-01-01T00:00:00Z' }); }).status, 0);
  for (const [name, edit] of [
    ['seed', (w) => { w.frozen = (f) => ({ ...f, seed: 'a'.repeat(64) }); }],
    ['project', (w) => { w.project.url = 'https://example.com/other.git'; }],
    ['project', (w) => { w.project.head = '0000000'; }],
  ]) {
    const p = run(edit);
    assert.equal(p.status, 2, name);
    assert.ok(p.stderr.includes(name), p.stderr);
  }
});

test('the budget is the union of agent intervals and the number of starts', () => {
  const at = (t) => `2026-12-21T${t}:00Z`;
  const log = (agent, from, to) => [{ agent, event: 'start', at: at(from) }, { agent, event: 'end', at: at(to) }];
  const spent = (...runs) => run((w) => { w.runlog = runs.flat(); }).r.budget;
  const hours = (...runs) => { const b = spent(...runs); return [b.agent_hours, b.verdict]; };
  assert.deepEqual(hours(log('a', '01:00', '04:00'), log('b', '02:00', '05:00')), [4, 'pass']); // overlap
  assert.deepEqual(hours(log('a', '01:00', '05:00'), log('b', '02:00', '03:00'), log('c', '03:30', '04:00')), [4, 'pass']); // nested
  assert.deepEqual(hours(log('a', '01:00', '03:00'), log('b', '20:00', '21:00')), [3, 'pass']); // gaps do not count
  assert.deepEqual(hours(log('a', '01:00', '04:00'), log('b', '10:00', '13:00')), [6, 'fail']);
  const many = (n) => spent(...Array.from({ length: n }, (_, i) => log(`${i}`, '10:00', '10:01')));
  assert.deepEqual([many(35).agent_calls, many(35).verdict, many(36).verdict], [35, 'pass', 'fail']);
  for (const runlog of [log('a', '01:00', '02:00').slice(0, 1), [...log('a', '01:00', '05:00'), ...log('b', '02:00', '03:00').slice(0, 1)]]) {
    const { r } = run((w) => { w.runlog = runlog; });
    assert.equal(r.verdict, 'void');
    assert.match(r.void.join(), /start without an end/);
  }
});

test('11 items, 6 and 5, with 4 and 4 scored after the control sources', () => {
  assert.match(run((w) => { w.truth[3].kind = 'clear'; }).r.void.join(), /vague/);
  assert.match(run((w) => { w.sources = [SOURCES[0], SOURCES[1], { id: 'item-1', kind: 'vague', step: 'triage' }]; }).r.void.join(), /scored|control/);
  assert.match(run((w) => { delete w.controls.map[view('item-4')]; }).r.void.join(), /item-4: no view id/);
});

test('void: a missing artifact', () => {
  const lost = run((w) => { delete w.items['item-2']; });
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /item-2: plan\.json/);
  assert.equal(run((w) => { w.summary = null; }).r.verdict, 'void');
  assert.equal(run((w) => { w.reviews.b = null; }).r.verdict, 'void');
  assert.equal(run((w) => { w.cards = {}; }).r.verdict, 'void');
});

// ---- v4 ----
test('the seed is sha256 of the recorded beacon', () => {
  const sha = (x) => createHash('sha256').update(x).digest('hex');
  assert.equal(run((w) => { w.frozen = (f) => ({ ...f, beacon: 'c'.repeat(40), seed: sha('c'.repeat(40)) }); }).status, 0);
  for (const change of [{ beacon: 'c'.repeat(40) }, { beacon: undefined, seed: sha('undefined') }, { seed: sha('x') }]) {
    assert.match(run((w) => { w.frozen = (f) => ({ ...f, ...change }); }).stderr, /not frozen: seed/);
  }
  assert.match(run((w) => { w.frozen = (f) => ({ ...f, code_commit: '0'.repeat(40) }); }).stderr, /code_commit/);
});

test('the auditor must answer 25 of the 30 targets with valid evidence', () => {
  const blank = (count) => (w) => w.audit.slice(0, count).forEach((x) => { x.evidence = ''; });
  const enough = run(blank(5));
  assert.equal(enough.r.verdict, 'pass');
  for (const edit of [blank(6), (w) => { w.audit = []; }]) {
    const { r, report } = run(edit);
    assert.deepEqual(r.grader.barred_steps, ['0_map', '1_intake', '4_plan']);
    assert.equal(r.verdict, 'fail');
    assert.match(report, /auditor answered only \d+ of 30 targets/);
  }
});

test('Step 0 control: both reviewers must flag the planted file, which leaves the rate', () => {
  const clean = run().r;
  assert.deepEqual([clean.totals.spot_check.n, clean.totals.spot_check.d, clean.totals.spot_check_files.value], [19, 19, 20]);
  assert.equal(clean.ledger.length, 0);
  for (const edit of [(e) => { e.section_ok = true; }, (e) => { e.evidence = 'src/a.ts:999'; }, (e) => { e.section_ok = true; e.risk_ok = false; }]) {
    const { r } = run((w) => edit(w.reviews.b.step0[0]));
    assert.deepEqual(r.grader.barred_steps, ['0_map']);
    assert.deepEqual(notPassing(r), ['0_map']);
  }
  assert.equal(run((w) => { w.controls.controls.pop(); }).r.verdict, 'void');
});

test("triage's 'only on untouched files' is checked against Must/Should files, so a locate miss counts once", () => {
  const claim = (i) => { i.triage.reasons = ['card risk tag payments only on files the change does not touch: not counted']; };
  assert.equal(claims((i) => claim(i)).count, 1); // b.ts is tagged, changed and Must
  const missedByLocate = claims((i) => { claim(i); i.locate.entries[1].class = 'Verify only'; });
  assert.equal(missedByLocate.count, 0);
});
