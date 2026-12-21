// Proves the scorer on fake outputs. It runs a copy of score.mjs beside a fake prompts folder and 2-item gates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..');
const put = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
};
const lines = (changed = {}) => Array.from({ length: 30 }, (_, i) => changed[i + 1] ?? `line ${i + 1}`).join('\n') + '\n';

// `edit` changes the outputs before they are written.
function run(t, edit = () => {}, { empty = false, afterFreeze } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'score-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const F = join(root, 'final'), code = join(root, 'code'), clone = join(root, 'clone');

  copyFileSync(join(FINAL, 'score.mjs'), (mkdirSync(code), join(code, 'score.mjs')));
  const gates = JSON.parse(readFileSync(join(FINAL, 'gates.json'), 'utf8'));
  gates.items = { count: 2, vague: 1, clear: 1 };
  for (const mark of ['target', 'baseline']) {
    gates.steps['0_map'][mark].spot_check_files = 2;
    gates.steps['4_plan'][mark].builder_can_start_min = 2;
  }
  put(join(code, 'gates.json'), gates);
  put(join(code, 'prompts', 'P.md'), 'prompt\n');

  const git = (...a) => execFileSync('git', ['-C', clone, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
  mkdirSync(clone);
  git('init', '-q');
  put(join(clone, 'src/a.ts'), lines());
  put(join(clone, 'src/b.ts'), lines());
  git('add', '-A'); git('commit', '-qm', 'one');
  const base = git('rev-parse', 'HEAD');
  put(join(clone, 'src/a.ts'), lines({ 5: 'changed', 20: 'changed' }));
  put(join(clone, 'src/b.ts'), lines({ 10: 'line 10\ninserted' }));
  put(join(clone, 'src/new.ts'), 'new\n');
  put(join(clone, 'src/a.test.ts'), 'skipped\n');
  put(join(clone, 'README.md'), 'skipped\n');
  put(join(clone, 'locales/en/x.json'), '{}');
  git('add', '-A'); git('commit', '-qm', 'two');
  const commit = git('rev-parse', 'HEAD');

  const ids = ['i1', 'i2'], files = ['src/a.ts', 'src/b.ts'];
  const out = {
    step0: files.map((file) => ({ file, section_ok: true, risk_ok: true, evidence: `${file}:1` })),
    items: Object.fromEntries(ids.map((id, n) => [id, {
      triage: { lane: empty ? 0 : 2, reviewers: { forced_by_risk: { auth: 'security' } } },
      locate: { entries: empty ? [] : [
        { file: 'src/a.ts', class: 'Must change', lines: [[4, 6], [20, 20]] },
        { file: 'src/b.ts', class: 'Must change', lines: [[10, 12]] },
        { file: 'src/new.ts', class: 'Must change', new: true, lines: [] },
      ] },
      plan: empty ? {} : { risk_tags: ['auth'], acceptance: [{ id: 'AC1', text: 'The API shall respond `200`.', verified: [] }],
        tasks: [{ owner_agent: 'backend', done_check: { commands: [], tests: ['src/a.test.ts'], acceptance: ['AC1'], also: [] } }] },
      review: { id, builder_can_start: true, risk_tagged: true, evidence: 'plan.tasks[0] src/a.ts:5',
        decisions: n ? [] : [{ id: 'D1', mark: 'as-key', evidence: 'goal.md:3' }] },
    }])),
  };
  edit(out);

  put(join(F, 'project.json'), { clone });
  put(join(F, 'sample.json'), { seed: 1, files });
  put(join(F, 'private/items.json'), ids.map((id, n) => ({ id, base, commit, kind: n ? 'clear' : 'vague', decisions: n ? [] : [{ id: 'D1', outcome: true }] })));
  put(join(F, 'private/labels.json'), ids.map((id) => ({ id, lane: 2 })));
  if (!empty) put(join(F, 'private/review.json'), { step0: out.step0, items: Object.values(out.items).map((i) => i.review) });
  put(join(F, 'setup/exit'), empty ? '1\n' : '0\n');
  if (!empty) put(join(F, 'setup/summary.json'), { unowned_files: 0, review_items: 3, exit: 0 });
  for (const [id, item] of Object.entries(out.items)) {
    for (const step of ['triage', 'locate', 'plan']) put(join(F, 'res', id, `${step}.json`), item[step]);
    put(join(F, 'res', id, 'plancheck.exit'), empty ? '1\n' : '0\n');
    put(join(F, 'res', id, 'intakecheck.exit'), empty ? '1\n' : '0\n');
    put(join(F, 'out', id, 'goal.md'), '## Acceptance criteria\n- AC1. The API shall respond `200`.\n');
    if (!empty) put(join(F, 'queue', id, '1.meta.json'), { decision_id: 'D1', kind: 'decision' });
  }
  const score = (...a) => spawnSync(process.execPath, [join(code, 'score.mjs'), ...a], { encoding: 'utf8' });
  put(join(F, 'frozen.json'), JSON.parse(score('--hashes').stdout));
  afterFreeze?.(code, gates);
  const p = score('--final', F);
  const r = p.status === 2 ? null : JSON.parse(readFileSync(join(F, 'results.json'), 'utf8'));
  return { ...p, r, report: r && readFileSync(join(F, 'REPORT.md'), 'utf8') };
}

const verdicts = (r) => Object.values(r.steps).map((s) => s.verdict);
const onlyFails = (r, step) => assert.deepEqual(Object.entries(r.steps).filter(([, s]) => s.verdict !== 'pass').map(([n]) => n), [step]);
const RATIOS = ['spot_check', 'outcome_recall', 'goals_passing', 'agreement', 'outside_no_impact', 'strict_recall', 'must_hunks', 'plan_check', 'acs_complete', 'tags_equal'];

test('a perfect output scores 100% and every step passes', (t) => {
  const { r, status, stderr, report } = run(t);
  assert.equal(status, 0, stderr);
  for (const k of RATIOS) assert.equal(r.totals[k].value, 1, k);
  assert.equal(r.totals.under_triage.value, 0);
  assert.equal(r.totals.code_answerable.value, 0);
  assert.equal(r.totals.builder_can_start.value, 2);
  assert.equal(r.totals.strict_recall.d, 6); // test, readme and locale files are not counted
  assert.equal(r.totals.must_hunks.d, 6);
  assert.deepEqual(verdicts(r), Array(5).fill('pass'));
  assert.equal(r.verdict, 'pass');
  assert.match(report, /^# Factory final test: PASS/);
  for (const id of ['i1', 'i2', 'src/a.ts']) assert.ok(report.includes(id));
});

test('an empty output scores 0% and fails', (t) => {
  const { r, status } = run(t, () => {}, { empty: true });
  assert.equal(status, 1);
  for (const k of RATIOS) assert.ok(!r.totals[k].value, k);
  assert.equal(r.totals.under_triage.value, 1);
  assert.equal(r.totals.builder_can_start.value, 0);
  assert.deepEqual(verdicts(r), Array(5).fill('fail'));
});

test('a changed file in No impact is caught', (t) => {
  const { r } = run(t, (o) => { o.items.i1.locate.entries[1].class = 'No impact'; });
  assert.deepEqual([r.totals.outside_no_impact.n, r.totals.outside_no_impact.d], [3, 4]);
  onlyFails(r, '3_locate');
});

test('a hunk outside the ranges is caught', (t) => {
  const { r } = run(t, (o) => { o.items.i1.locate.entries[0].lines = [[4, 6]]; });
  assert.deepEqual([r.totals.must_hunks.n, r.totals.must_hunks.d], [5, 6]);
  assert.deepEqual(r.items[0].locate.must_hunks.missed, ['src/a.ts:20-20']);
});

test('a lane one lower than the label is caught', (t) => {
  const { r } = run(t, (o) => { o.items.i2.triage.lane = 1; });
  assert.equal(r.totals.under_triage.n, 1);
  assert.equal(r.totals.agreement.n, 1);
  onlyFails(r, '2_triage');
});

test('plan risk tags that differ from triage are caught', (t) => {
  const { r } = run(t, (o) => { o.items.i1.plan.risk_tags = []; });
  assert.equal(r.totals.tags_equal.n, 1);
  onlyFails(r, '4_plan');
});

test('a review answer with no evidence counts as no', (t) => {
  const { r } = run(t, (o) => {
    o.step0[0].evidence = '';
    o.items.i1.review.decisions[0].evidence = ' ';
    o.items.i2.review.evidence = '';
  });
  assert.equal(r.totals.spot_check.n, 1);
  assert.equal(r.totals.outcome_recall.n, 0);
  assert.equal(r.items[0].intake.decisions[0].mark, 'absent');
  assert.equal(r.totals.builder_can_start.value, 1);
});

test('a missing item fails the run', (t) => {
  const { r, status, stderr } = run(t, (o) => { delete o.items.i2; });
  assert.equal(status, 1);
  assert.match(stderr, /i2: plan\.json/);
  assert.equal(r.verdict, 'fail');
  assert.equal(r.items.length, 2);
});

test('gates.json edited after freezing is refused', (t) => {
  const { status, stderr } = run(t, () => {}, {
    afterFreeze: (code, gates) => put(join(code, 'gates.json'), { ...gates, version: 2 }),
  });
  assert.equal(status, 2);
  assert.match(stderr, /not frozen: gates_sha256/);
});

test('an AC needs tests on the same owned task that lists it as primary', (t) => {
  const { r } = run(t, (o) => {
    o.items.i1.plan.tasks = [
      { owner_agent: 'backend', done_check: { tests: [], acceptance: ['AC1'], also: [] } },
      { owner_agent: 'tests', done_check: { tests: ['src/a.test.ts'], acceptance: [], also: ['AC1'] } },
    ];
    o.items.i2.plan.tasks[0].owner_agent = null;
  });
  assert.deepEqual(r.items.map((i) => [i.plan.acs[0].owner, i.plan.acs[0].test]), [[true, false], [false, false]]);
  onlyFails(r, '4_plan');
});

test('a missing setup/summary.json is reported, not guessed from setup.log', (t) => {
  const { r, status, stderr } = run(t, () => {}, {
    afterFreeze: (code) => {
      const setup = join(code, '..', 'final', 'setup');
      rmSync(join(setup, 'summary.json'));
      put(join(setup, 'setup.log'), '0 unowned, 3 items to review\n');
    },
  });
  assert.equal(status, 1);
  assert.match(stderr, /setup\/summary\.json/);
  assert.equal(r.totals.unowned_files.value, null);
  assert.equal(r.steps['0_map'].verdict, 'fail');
});
