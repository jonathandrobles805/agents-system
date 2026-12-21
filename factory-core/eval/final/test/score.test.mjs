// Proves the scorer on fake outputs in the real shapes: a copy of score.mjs and gates.json in its own git checkout.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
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
const COMMITS = Array.from({ length: 9 }, (_, i) => git(CLONE, 'commit-tree', TREE, '-p', BASE, '-m', `item ${i + 1}`));
const IDS = COMMITS.slice(0, 8).map((_, i) => `item-${i + 1}`);
// Shuffled opaque ids, as the reviewers see them: item-1..item-11, three of them controls.
const CONTROLS = ['item-2', 'item-7', 'item-11'];
const VIEWS = [...Array(11)].map((_, i) => `item-${i + 1}`).filter((v) => !CONTROLS.includes(v)).reverse();
const view = (id) => VIEWS[IDS.indexOf(id)];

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
const answer = (id, decisions) => ({ id, decisions, builder_can_start: true, risk_tagged: true, sound: true, why: '', evidence: 'src/a.ts:10' });
function world() {
  const items = Object.fromEntries(IDS.map((id, n) => [id, { ...outputs(), questions: n < 4 ? ['decision'] : [] }]));
  const review = () => ({
    step0: SAMPLE.map((file) => ({ file, section_ok: true, risk_ok: true, evidence: `${file}:1` })),
    items: [...IDS.map((id, n) => answer(view(id), n < 4 ? [{ id: 'D1', mark: 'as-key', evidence: 'goal.md: "- auth: admins only"' }] : [])),
      ...CONTROLS.map((id) => ({ ...answer(id, []), sound: false, why: 'the lane is wrong' }))],
  });
  return {
    items,
    truth: IDS.map((id, n) => ({ id, base: BASE, commit: COMMITS[n], kind: n < 4 ? 'vague' : 'clear', decisions: n < 4 ? [{ id: 'D1', outcome: true }] : [] })),
    skipped: [], order: COMMITS.map((commit) => ({ commit, base: BASE })),
    labels: IDS.map((id) => ({ id, lane: 2 })),
    reviews: { a: review(), b: review() },
    audit: null, // built from the reviews unless a test sets it
    auditEdit: () => {},
    controls: {
      map: Object.fromEntries([...IDS.map((id) => [view(id), id]), ...CONTROLS.map((id) => [id, 'control'])]),
      controls: CONTROLS.map((id) => ({ id, from: 'item-1', fault: 'plan drops a risk tag', expect: 'sound' })),
    },
    summary: { first_review_items: 3, unowned_files: 0, review_items: 0, exit: 0 },
    sample: SAMPLE,
    runlog: [{ agent: 'r1', event: 'start', at: '2026-12-21T10:00:00Z' }, { agent: 'r1', event: 'end', at: '2026-12-21T11:00:00Z' }],
    extra: {},
  };
}
function auditAll(reviews) {
  return Object.entries(reviews).filter(([, r]) => r).flatMap(([who, r]) => [
    ...r.step0.flatMap((_, i) => ['section_ok', 'risk_ok'].map((k) => `${who}:step0[${i}].${k}`)),
    ...r.items.flatMap((x, i) => [`${who}:items[${i}].builder_can_start`, `${who}:items[${i}].risk_tagged`,
      ...x.decisions.map((_, j) => `${who}:items[${i}].decisions[${j}]`)]),
  ]).map((target) => ({ target, upheld: true, evidence: 'looked in src' }));
}

let n = 0;
function run(edit = () => {}, { beforeScore, repair } = {}) {
  const root = join(ROOT, `run${n++}`), F = join(root, 'final'), repo = join(root, 'code'), code = join(repo, 'factory-core/eval/final');
  mkdirSync(code, { recursive: true });
  for (const f of ['score.mjs', 'score-helpers.mjs', 'gates.json']) copyFileSync(join(FINAL, f), join(code, f));
  put(join(code, 'prompts', 'P.md'), 'prompt\n');
  git(repo, 'init', '-q');
  const frozenFrom = commitAll(repo, 'scorer');
  if (repair) { put(join(repo, repair), '// repaired\n'); commitAll(repo, 'repair'); }

  const w = world();
  edit(w);
  w.audit ??= auditAll(w.reviews);
  w.auditEdit(w.audit);
  put(join(F, 'project.json'), { clone: CLONE });
  put(join(F, 'order.json'), { seed: 's', commits: w.order });
  put(join(F, 'private/items.json'), { items: w.truth, skipped: w.skipped });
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
    item.questions.forEach((kind, i) => {
      put(join(F, 'queue', id, `${i + 1}.q.txt`), 'who?\n');
      put(join(F, 'queue', id, `${i + 1}.meta.json`), { decision_id: null, kind });
    });
  }
  const score = (...args) => spawnSync(process.execPath, [join(code, 'score.mjs'), ...args], { encoding: 'utf8' });
  put(join(F, 'frozen.json'), { ...JSON.parse(score('--hashes').stdout), ...(repair && { refrozen_from: frozenFrom }) });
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
  assert.equal(r.totals.strict_recall.d, 40); // only a, b, renamed, gone, new in each item
  assert.equal(r.totals.strict_recall.median, 1);
  assert.equal(r.grader.agreement.value, 1);
  assert.deepEqual([r.overclaims.count, r.ledger.length, r.tooling_bugs.length], [0, 0, 0]);
  assert.match(report, /^# Factory final test: PASS/);
  for (const x of [...IDS, ...SAMPLE, ...CONTROLS]) assert.ok(report.includes(x), x);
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
const no = (field, ids) => (w) => ids.forEach((id) => review(w, id).forEach((x) => { x[field] = false; }));
const GATES = {
  unowned_files_max: (w) => { w.summary.unowned_files = 1; },
  setup_exit_after_zi_map: (w) => { w.summary.exit = 1; },
  first_review_items_max: (w) => { w.summary.first_review_items = 21; },
  spot_check_correct_min: (w) => { for (const i of [0, 1, 2]) for (const x of ['a', 'b']) w.reviews[x].step0[i].risk_ok = false; },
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

test('a wrong 4/4 split voids the run', () => {
  const { r, status } = run((w) => { w.truth[3].kind = 'clear'; });
  assert.equal(status, 1);
  assert.match(r.void.join(), /3 vague items, not 4/);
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

test('a control missed by one reviewer bars the AI-graded gates of its step', () => {
  const { r } = run((w) => { w.reviews.b.items.find((x) => x.id === CONTROLS[0]).sound = true; });
  assert.deepEqual(r.grader.barred_steps, ['4_plan']);
  assert.deepEqual(notPassing(r), ['4_plan']);
  assert.equal(r.totals.builder_can_start.value, 8); // controls are not items
});

test('low agreement bars every AI-graded gate', () => {
  const { r } = run((w) => { for (const x of w.reviews.b.step0) x.section_ok = x.risk_ok = false; });
  assert.ok(r.grader.agreement.value < 0.8);
  assert.deepEqual(notPassing(r), ['0_map', '1_intake', '4_plan']);
});

test('a yes or as-key the auditor refutes or skips counts as no', () => {
  const { r } = run((w) => {
    w.auditEdit = (audit) => {
      audit.find((x) => x.target === 'a:items[0].decisions[0]').upheld = false;
      audit.find((x) => x.target === 'b:items[1].builder_can_start').upheld = false;
      audit.splice(audit.findIndex((x) => x.target === 'a:step0[0].risk_ok'), 1);
      audit.push({ target: `claim:${view('item-1')}:res/${view('item-1')}/locate.json:3`, upheld: false, counterexample: 'src/a.ts:10' });
    };
  });
  assert.equal(r.totals.outcome_recall.n, 3);
  assert.equal(r.totals.builder_can_start.value, 7);
  assert.equal(r.totals.spot_check.n, 19);
  assert.ok(r.ledger.some((l) => l.metric === 'refuted claim' && l.item === 'item-1' && l.step === '3_locate' && l.producer.includes('factory-core/lib/locate.js')));
});

test('fake evidence counts as no; a real quote and a real line count', () => {
  const fake = ['src/a.ts:999', 'src/missing.ts:1', 'src/a.ts "this text is nowhere"', 'I checked it'];
  const { r } = run((w) => fake.forEach((evidence, i) => review(w, IDS[i]).forEach((x) => { x.evidence = evidence; })));
  assert.equal(r.totals.builder_can_start.value, 4);
  const good = run((w) => review(w, 'item-1').forEach((x) => { x.evidence = 'src/a.ts "export const a10 = 0;"'; }));
  assert.equal(good.r.totals.builder_can_start.value, 8);
});

const OVERCLAIMS = [
  ['no-impact file edited', (i) => { i.locate.entries[1].class = 'No impact'; }],
  ['additive, but an export', (i) => { i.goal = GOAL.replace('Class: breaking', 'Class: additive'); }],
  ['no contract changed', (i) => { i.triage = { ...i.triage, lane: 1, reasons: ['1 file(s) in api, a contract it does not change'] }; }],
];
for (const [kind, edit] of OVERCLAIMS) {
  test(`overclaim: ${kind}`, () => {
    const { r } = run((w) => edit(w.items['item-1']));
    assert.equal(r.overclaims.count, 1, JSON.stringify(r.overclaims.list));
    assert.ok(r.overclaims.list[0].kind.includes(kind));
    assert.equal(r.overclaims.verdict, 'ready with limits');
    assert.ok(r.ledger.some((l) => l.metric.startsWith('overclaim') && l.producer.length));
  });
}
test('overclaim: a security row says not touched while the diff touches that area; two fail', () => {
  // a later commit that edits a billing file
  write('src/billing.ts', ['export const price = 1;']);
  const commit = commitAll(CLONE, 'billing');
  const { r } = run((w) => {
    for (const k of [0, 1]) {
      w.truth[k] = { ...w.truth[k], base: HEAD, commit: k ? git(CLONE, 'commit-tree', `${commit}^{tree}`, '-p', HEAD, '-m', 'again') : commit };
      w.order[k] = { commit: w.truth[k].commit };
      w.items[IDS[k]].goal = GOAL.replace('- auth: admins only', '- payments: not touched');
    }
  });
  assert.equal(r.overclaims.count, 2, JSON.stringify(r.overclaims.list));
  assert.equal(r.overclaims.verdict, 'fail');
});

test('over budget fails on its own line', () => {
  const calls = run((w) => { w.runlog = Array.from({ length: 26 }, (_, i) => ({ agent: `${i}`, event: 'start', at: '2026-12-21T10:00:00Z' })); });
  assert.equal(calls.r.budget.verdict, 'fail');
  assert.equal(calls.r.verdict, 'fail');
  assert.deepEqual(notPassing(calls.r), []);
  assert.equal(run((w) => { w.runlog[1].at = '2026-12-21T13:30:00Z'; }).r.budget.verdict, 'fail');
});

test('void: a missing artifact, or two voided items; one voided item is left out', () => {
  const lost = run((w) => { delete w.items['item-2']; });
  assert.equal(lost.status, 1);
  assert.equal(lost.r.verdict, 'void');
  assert.match(lost.stderr, /item-2: plan\.json/);
  assert.equal(run((w) => { w.summary = null; }).r.verdict, 'void');
  assert.equal(run((w) => { w.reviews.b = null; }).r.verdict, 'void');
  const one = run((w) => { w.extra['voided.json'] = [{ id: 'item-1', reason: 'read the key' }]; });
  assert.equal(one.r.totals.strict_recall.d, 35);
  assert.notEqual(one.r.verdict, 'void');
  assert.equal(run((w) => { w.extra['voided.json'] = IDS.slice(0, 2).map((id) => ({ id, reason: 'x' })); }).r.verdict, 'void');
});

test('tooling bugs are listed apart from the ledger', () => {
  const { r, report } = run((w) => { w.extra['tooling-bugs.json'] = ['run.mjs lost a log line']; });
  assert.deepEqual([r.tooling_bugs.length, r.ledger.length, r.verdict], [1, 0, 'pass']);
  assert.match(report, /run\.mjs lost a log line/);
});

test('review answers are mapped from view ids back to real ids', () => {
  const { r } = run((w) => review(w, 'item-3').forEach((x) => { x.builder_can_start = false; }));
  assert.deepEqual(r.items.filter((i) => !i.plan.builder_can_start).map((i) => i.id), ['item-3']);
  assert.notEqual(view('item-3'), 'item-3');
});

test('evidence may cite the review-view copies under the view id', () => {
  const cite = (path) => (w) => {
    w.extra[`review-view/out/${view('item-1')}/note.md`] = 'a line in the copy\n';
    review(w, 'item-1').forEach((x) => { x.evidence = path; });
  };
  assert.equal(run(cite('note.md:1')).r.totals.builder_can_start.value, 8);
  assert.equal(run(cite(`review-view/out/${view('item-1')}/note.md:9`)).r.totals.builder_can_start.value, 7);
});

test('a map that leaves out a real item voids the run', () => {
  const { r } = run((w) => { delete w.controls.map[view('item-4')]; });
  assert.match(r.void.join(), /item-4: no view id/);
});

test('refreeze: a harness repair is accepted, any other change voids the run', () => {
  assert.equal(run(() => {}, { repair: 'factory-core/eval/final/run.mjs' }).r.verdict, 'pass');
  for (const repair of ['factory-core/lib/locate.js', 'factory-core/eval/final/prompts/P2.md', 'factory-core/eval/final/test/x.mjs']) {
    const { r, status } = run(() => {}, { repair });
    assert.equal(status, 1, repair);
    assert.match(r.void.join(), /more than the harness/);
  }
});

test('Rallly counts are printed beside locate as context and never enter a verdict', () => {
  const { rallly_context: context } = JSON.parse(readFileSync(join(FINAL, 'gates.json'), 'utf8')).steps['3_locate'];
  const { r, report } = run();
  const locate = report.slice(report.indexOf('## 3_locate'), report.indexOf('## 4_plan'));
  for (const [k, v] of Object.entries(context)) assert.ok(locate.includes(`- ${k}: ${v}`), k);
  assert.equal(r.steps['3_locate'].verdict, 'pass'); // our 100% is not compared with them
  assert.equal(run(GATES.must_hunks_hit_min).r.steps['3_locate'].verdict, 'fail');
});
