// The intake eval (Build order step 1 of docs/plans/factory-intake-plan.md):
// dataset pipeline, simulated owner, baselines, scores, planted faults.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI, commitAll, git, makeFixture, runCli, tempDir, writeFiles } from './helpers.js';
import { BASELINES, candidates, checkPlants, claudeOwner, criteriaPrecision, draft, freeze, goldGoal, keywordOwner, loadDataset, plant, renderGoal, runCheck, runIntake, scoreRuns } from '../lib/eval/intake.js';

// One complete dataset item; tests override what they need.
function item(over = {}) {
  return {
    id: 'api-demo-1',
    domain: 'api',
    repo: 'https://github.com/example/demo',
    merge_commit: 'b'.repeat(40),
    base: 'a'.repeat(40),
    source: ['https://github.com/example/demo/pull/7'],
    title: 'feat: add a revert endpoint',
    request: 'Add POST /configs/:name/restore. The version never moves back.',
    vague: 'let people undo a config change',
    clear: false,
    labels: ['outside-consumer-break'],
    made: 'test item',
    ...over,
    expected: {
      change_type: 'feature',
      compatibility: 'additive',
      files: ['src/api/history.js', 'src/services/history-service.js'],
      tests: ['src/api/history.test.js'],
      seeds: ['src/services/history-service.js'],
      contract: [
        { name: 'listHistory', change: 'change', at: 'src/services/history-service.js:3' },
        { name: 'restoreVersion', change: 'add' },
      ],
      decisions: [{ id: 'd1', question: 'Does a restore move the version back?', answer: 'No: it creates a new version.', category: 'behaviour', match: ['version.*(back|new)'] }],
      acceptance: [{ text: 'When restoring version 2 from 5, the system shall return version 6.', literal: 'version 6', test: 'src/api/history.test.js::restores' }],
      consumers: ['src/api/history.js'],
      reach: { status: 'complete' },
      ...over.expected,
    },
  };
}

test('candidates: feature and fix commits that change code and tests, with their parent and files', async () => {
  const root = makeFixture();
  writeFiles(root, { 'src/lib/format.js': 'export const fmt = (d) => String(d).trim();\n', 'src/lib/format.test.js': "test('trim', () => {});\n" });
  const good = commitAll(root, 'feat: trim formatted values (#12)\n\nValues are trimmed.');
  writeFiles(root, { 'docs/api.md': '# API v2\n', 'src/lib/format.test.js': "test('trim 2', () => {});\n" });
  commitAll(root, 'docs: describe the API (#13)');
  writeFiles(root, { 'src/lib/format.js': 'export const fmt = (d) => String(d);\n' });
  commitAll(root, 'fix: untrim without a test (#14)');
  const c = await candidates(root, { count: 10 });
  assert.deepEqual(c.map((x) => x.merge_commit), [good]);
  assert.equal(c[0].base, git(root, 'rev-parse', `${good}^`));
  assert.equal(c[0].pr, 12);
  assert.deepEqual(c[0].files, ['src/lib/format.js']);
  assert.deepEqual(c[0].tests, ['src/lib/format.test.js']);
  assert.equal(c[0].body, 'Values are trimmed.');
});

test('draft: a skeleton with the facts from git, the message without trailers and the source URLs; the authored parts are left empty', () => {
  const d = draft({ merge_commit: 'c'.repeat(40), base: 'a'.repeat(40), pr: 12, subject: 'feat: trim (#12)', body: 'Values are trimmed.\n\n---------\n\nCo-authored-by: A <a@example.com>', files: ['src/a.js'], tests: ['src/a.test.js'] }, { domain: 'api', url: 'https://github.com/example/demo.git' });
  assert.equal(d.id, 'api-demo-cccccccccc');
  assert.deepEqual(d.source, ['https://github.com/example/demo/pull/12', `https://github.com/example/demo/commit/${'c'.repeat(40)}`]);
  assert.equal(d.request, 'feat: trim (#12)\n\nValues are trimmed.');
  assert.deepEqual(d.expected.seeds, ['src/a.js']);
  assert.equal(d.vague, '');
});

test('freeze refuses an item with an authored part missing, naming it', async () => {
  const bad = item({ vague: '', labels: ['not-a-category'] });
  await assert.rejects(freeze([bad], {}), /api-demo-1: vague is empty.*labels: unknown category "not-a-category"/s);
});

test('freeze asks factory impact which changed files the seeds reach, at the base commit, and seals the dataset', async () => {
  const root = makeFixture();
  const base = git(root, 'rev-parse', 'HEAD');
  const contract = [{ name: 'listHistory', change: 'change' }, { name: 'GET /nowhere', change: 'change' }, { name: 'restoreVersion', change: 'add' }];
  const it = item({ base, expected: { files: ['src/api/history.js', 'src/services/history-service.js', 'src/lib/format.js'], contract, consumers: undefined, reach: undefined } });
  const out = join(tempDir(), 'dataset.json');
  writeFileSync(out, JSON.stringify(await freeze([it], { 'https://github.com/example/demo': root })));
  const ds = loadDataset(out);
  assert.deepEqual(ds.items[0].expected.consumers, ['src/api/history.js']);
  assert.equal(ds.items[0].expected.reach.seeds.length, 1);
  // an existing name gets the first line that holds it at the base, seeds first; one found nowhere is reported, never dropped
  assert.equal(ds.items[0].expected.contract[0].at, 'src/services/history-service.js:3');
  assert.deepEqual(ds.items[0].expected.reach.unresolved, ['GET /nowhere']);
  // an acceptance test the merge commit does not hold is reported
  assert.deepEqual(ds.items[0].expected.reach.missing_tests, ['src/api/history.test.js::restores']);
  const edited = JSON.parse(readFileSync(out, 'utf8'));
  edited.items[0].vague = 'something else';
  writeFileSync(out, JSON.stringify(edited));
  assert.throws(() => loadDataset(out), /edited after it was frozen/);
});

test('freeze records an item whose seed impact cannot read as unknown reach, never as no consumers', async () => {
  const root = makeFixture({ files: { 'src/services/tool.rb': 'def tool\n  1\nend\n' } });
  const it = item({ base: git(root, 'rev-parse', 'HEAD'), expected: { files: ['src/api/history.js', 'src/services/tool.rb'], seeds: ['src/services/tool.rb'], consumers: undefined, reach: undefined } });
  const ds = await freeze([it], { 'https://github.com/example/demo': root });
  assert.equal(ds.items[0].expected.consumers, null);
  assert.match(ds.items[0].expected.reach.error, /impact answered unknown/);
});

test('freeze records an item whose clone is missing as unknown reach, never as no consumers', async () => {
  const ds = await freeze([item({ expected: { consumers: undefined, reach: undefined } })], {});
  assert.equal(ds.items[0].expected.consumers, null);
  assert.match(ds.items[0].expected.reach.error, /no clone/);
});

test('keyword owner: answers a decision, says "look it up" to a code fact, and declines the rest', () => {
  const owner = keywordOwner(item());
  const ask = (q) => owner([q])[0];
  assert.deepEqual(ask('Should a restore move the version back, or make a new one?'), { kind: 'decision', decision: 'd1', answer: 'No: it creates a new version.' });
  assert.equal(ask('Which files implement the history service?').kind, 'fact');
  assert.equal(ask('Does src/api/history.js already validate the name?').kind, 'fact');
  assert.equal(ask('Do you like blue?').kind, 'other');
});

test('claude owner: the request and PR go in data blocks, and an answer it cannot parse is counted as unknown', () => {
  const dir = tempDir();
  const bin = join(dir, 'fake-claude');
  writeFileSync(bin, '#!/bin/sh\ncat > "$(dirname "$0")/prompt.txt"\necho \'[{"kind":"decision","decision":"d1","answer":"No."},"junk"]\'\n');
  chmodSync(bin, 0o755);
  const ask = claudeOwner(item(), bin);
  assert.deepEqual(ask(['Does the version move back?', 'What?']), [{ kind: 'decision', decision: 'd1', answer: 'No.' }, { kind: 'unknown', answer: 'the owner gave no usable answer' }]);
  const prompt = readFileSync(join(dir, 'prompt.txt'), 'utf8');
  assert.match(prompt, /<data name="request">\nAdd POST/);
  assert.match(prompt, /<data name="decisions">/);
});

test('baselines: ask-nothing asks nothing; ask-everything asks in rounds of at most 3', async () => {
  const runs = await runIntake({ items: [item()] }, BASELINES['ask-everything'], keywordOwner);
  assert.ok(runs[0].rounds.every((r) => r.length <= 3));
  assert.ok(runs[0].rounds.length > 3);
  const none = await runIntake({ items: [item()] }, BASELINES['ask-nothing'], keywordOwner);
  assert.equal(none[0].rounds.length, 0);
});

test('runIntake runs a clear item twice: the vague line and the full request', async () => {
  const seen = [];
  await runIntake({ items: [item({ clear: true })] }, async ({ request }) => (seen.push(request), {}), keywordOwner);
  assert.deepEqual(seen, ['let people undo a config change', 'Add POST /configs/:name/restore. The version never moves back.']);
});

test('scoreRuns: the plan measures, per domain and overall, from transcripts and goals', () => {
  const ds = { items: [item(), item({ id: 'api-demo-2', clear: true })] };
  const goal = {
    change_type: 'feature',
    compatibility: 'breaking',
    contract: [{ name: 'restoreVersion' }],
    consumers: [{ path: 'src/api/history.js' }],
    acceptance: [{ text: 'then it returns Version 6' }],
    security: [{ risk: 'outside-consumer-break' }],
  };
  const q = (kind, decision) => ({ text: 'q', kind, decision });
  const runs = [
    { id: 'api-demo-1', mode: 'vague', rounds: [[q('decision', 'd1'), q('fact')], [q('other')]], goal },
    { id: 'api-demo-2', mode: 'vague', rounds: [], goal: {} },
    { id: 'api-demo-2', mode: 'clear', rounds: [[q('fact'), q('fact')]], goal },
  ];
  const s = scoreRuns(ds, runs);
  assert.equal(s.all.questions, 5);
  assert.equal(s.all.code_answerable_share, 0.6);
  assert.equal(s.all.decision_recall, 0.5);
  assert.equal(s.all.consumer_recall, 0.5);
  assert.equal(s.all.over_asking, 2);
  assert.deepEqual(s.all.fields, { acceptance: 0.5, change_type: 0.5, compatibility: 0, contract: 0.25, security: 0.5 });
  assert.deepEqual(s.by_domain.api.decision_recall, 0.5);
  assert.deepEqual(s.gates, { code_answerable_share: false, consumer_recall: false, decision_recall: false, over_asking: false, planted_faults: null });
});

test('plant: eight faults on the gold goal; a fault the item cannot hold is skipped with the reason', () => {
  const gold = goldGoal(item());
  assert.equal(gold.consumers[0].tag, 'verified: factory impact src/services/history-service.js');
  assert.equal(gold.contract[1].tag, 'decided: owner');
  const p = plant(item());
  assert.deepEqual(p.map((x) => x.fault), ['clean', 'invented-field', 'missing-consumer', 'unhandled-breaking', 'untestable-criterion', 'decision-without-entry', 'request-not-quoted', 'decided-on-refused', 'hidden-open-point']);
  const invented = p[1].goal.contract.at(-1);
  assert.match(invented.tag, /^verified: src\/api\/history\.js:1$/);
  assert.equal(p[2].goal.consumers.length, 0);
  assert.equal(p[3].goal.contract.find((r) => r.change === 'remove').name, 'listHistory');
  assert.equal(p[3].goal.compatibility, 'additive');
  assert.doesNotMatch(p[4].goal.acceptance[0].text, /version 6/);
  assert.equal(p[5].goal.acceptance[0].cite, 'D2');
  assert.equal(gold.quote, 'Add POST /configs/:name/restore. The version never moves back.');
  assert.ok(!item().request.includes(p[6].goal.quote));
  assert.deepEqual([p[7].goal.acceptance[0].cite, p[7].goal.decisions.at(-1).answer], ['D2', 'That is not one of my decisions; use your recommendation.']);
  assert.match(p[8].goal.note, /^Still open: /);
  const none = plant(item({ expected: { consumers: [] } }));
  assert.deepEqual(none.find((x) => x.fault === 'missing-consumer'), { fault: 'missing-consumer', skipped: 'the item has no reachable consumer to drop' });
});

test('runCheck: exit 1 on a fault is a catch, exit 0 on the clean goal is a pass, anything else is an error', () => {
  const dir = tempDir();
  const check = join(dir, 'check.sh');
  writeFileSync(check, '#!/bin/sh\ngrep -q \'history.js:1"\' "$1" && exit 1\ngrep -q fast "$1" && exit 2\nexit 0\n');
  chmodSync(check, 0o755);
  const r = runCheck(check, plant(item()), dir);
  assert.deepEqual(r.by_fault, {
    clean: { n: 1, passed: 1, flagged: 0, error: 0 },
    'invented-field': { n: 1, caught: 1, missed: 0, error: 0 },
    'missing-consumer': { n: 1, caught: 0, missed: 1, error: 0 },
    'unhandled-breaking': { n: 1, caught: 0, missed: 1, error: 0 },
    'untestable-criterion': { n: 1, caught: 0, missed: 0, error: 1 },
    'decision-without-entry': { n: 1, caught: 0, missed: 1, error: 0 },
    'request-not-quoted': { n: 1, caught: 0, missed: 1, error: 0 },
    'decided-on-refused': { n: 1, caught: 0, missed: 1, error: 0 },
    'hidden-open-point': { n: 1, caught: 0, missed: 1, error: 0 },
  });
  assert.equal(r.catch_rate, 0.125);
});

test('checkPlants: each planted goal is rendered to goal.md in a worktree at the base and checked there; the per-rule smells are caught by their rule', async () => {
  const root = makeFixture();
  const head = git(root, 'rev-parse', 'HEAD');
  const it = item({ base: head, merge_commit: head });
  const dir = tempDir();
  const r = await checkPlants(`${CLI} intake check`, [it], { [it.repo]: root }, dir);
  assert.deepEqual(r.by_fault, {
    clean: { n: 1, passed: 1, flagged: 0, error: 0 },
    'invented-field': { n: 1, caught: 1, missed: 0, error: 0 },
    'missing-consumer': { n: 1, caught: 1, missed: 0, error: 0 },
    'unhandled-breaking': { n: 1, caught: 1, missed: 0, error: 0 },
    'untestable-criterion': { n: 1, caught: 1, missed: 0, error: 0 },
    'decision-without-entry': { n: 1, caught: 1, missed: 0, error: 0 },
    'request-not-quoted': { n: 1, caught: 1, missed: 0, error: 0 },
    'decided-on-refused': { n: 1, caught: 1, missed: 0, error: 0 },
    'hidden-open-point': { n: 1, caught: 1, missed: 0, error: 0 },
  });
  assert.equal(r.catch_rate, 1);
  const clean = readFileSync(join(dir, '0000-api-demo-1-clean.md'), 'utf8');
  assert.match(clean, /^- AC1\. When restoring version 2 from 5, the system shall return version 6\. Expect: `version 6`\. Covers: `listHistory`, `restoreVersion`\. \[decided: owner, \d{4}-\d{2}-\d{2}, R1\]$/m);
  // each decided field cites the owner's answer: a Decisions entry, or the request's own words
  assert.match(clean, /^- D1: Does a restore move the version back\? → No: it creates a new version\. \[decided: owner, \d{4}-\d{2}-\d{2}\]$/m);
  // the request as given, then R1 quoting it word for word; the agent's estimates are [proposed], not the owner's
  assert.match(clean, /^- Status: agreed$/m);
  assert.match(clean, /^## Request\n\n> Add POST \/configs\/:name\/restore\. The version never moves back\.\n\n- R1: "Add POST \/configs\/:name\/restore\. The version never moves back\." \[decided: owner, \d{4}-\d{2}-\d{2}\]$/m);
  assert.match(clean, /^- Change type: feature \[proposed: Claude, [^\]]+\]\n- One PR: yes \[proposed: Claude, [^\]]+\]$/m);
  // the clean goal lists every file impact links, not only the PR's
  assert.match(clean, /^- src\/events\/listeners\.js \[verified: factory impact src\/services\/history-service\.js\]$/m);
  for (const [rule, s] of Object.entries(r.smells.by_rule)) assert.equal(s.caught, s.n, `${rule}: ${JSON.stringify(r.smells.by_smell)}`);
  assert.deepEqual(Object.keys(r.smells.by_rule), ['C1', 'C2', 'C3', 'C4', 'C6', 'C7', 'C8', 'C9', 'warning']);
  assert.match(r.smells.by_smell['C3 impact answer not settled'].skipped[0], /complete/);
  assert.equal(git(root, 'worktree', 'list').split('\n').length, 1);
});

test("renderGoal: a risk tag the impact runs reach gets a row the owner's PR settles, citing the request", () => {
  const md = renderGoal(goldGoal(item()), item(), { date: '2026-12-16', runs: [{ targets: ['src/services/history-service.js'], linked: [], status: 'complete', risk: { auth: ['src/security/permissions.js'] } }] });
  assert.match(md, /^- auth: settled by the owner's PR \[decided: owner, 2026-12-16, R1\]$/m);
});

test('criteriaPrecision: flags per sentence rule against hand labels, false flags and misses, and the warning rate', () => {
  const lines = ['THE CLI SHALL exit with code `0`.', 'THE CLI SHALL print a message and SHALL exit.', 'WHEN asked, THE CLI SHALL answer where possible with `ok`.'];
  const labels = { criteria: [{ line: 1, violates: [], warn_real: false }, { line: 2, violates: ['ears', 'literal'], warn_real: false }, { line: 3, violates: ['ears'], warn_real: true }] };
  const r = criteriaPrecision(labels, (n) => lines[n - 1]);
  assert.deepEqual(r.by_rule.ears, { flagged: 1, labelled: 2, false_flags: 0, missed: 1 });
  assert.deepEqual(r.by_rule.literal, { flagged: 1, labelled: 1, false_flags: 0, missed: 0 });
  assert.deepEqual(r.warnings, { criteria: 3, warned: 1, warnings: 1, false_warnings: 0, rate: 0 });
});

test('cli: eval intake run scores a baseline on a frozen dataset', async () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'dataset.json'), JSON.stringify(await freeze([item({ expected: { consumers: undefined, reach: undefined } })], {})));
  const r = runCli(dir, ['eval', 'intake', 'run', '--dataset', 'dataset.json', '--agent', 'ask-nothing', '--out', 'r.json']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /all: 0 questions/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8')).scores.all.consumers_unknown, 1);
});
