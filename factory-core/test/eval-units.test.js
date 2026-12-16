// The harness's pure parts: the impact contract and the statistics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagged, parseImpact } from '../lib/eval/replay.js';
import { bootstrap, curve, cutoff, kappa, pairedDiff, recallTable, wilson } from '../lib/eval/stats.js';

const out = (j, code = 0) => ({ code, stdout: JSON.stringify(j) });
const round = (x) => Math.round(x * 1e4) / 1e4;

test('contract: today\'s impact JSON (no status) parses; the target and duplicates are dropped', () => {
  const p = parseImpact(out({ candidates: [{ file: 'a.js', score: 1 }, { file: 'seed.js' }, { file: 'a.js' }, 'b.js'] }), 'seed.js');
  assert.deepEqual(p.list, ['a.js', 'b.js']);
  assert.equal(p.status, null);
  assert.equal(p.hasStatus, false);
  assert.equal(p.abstain, false);
  assert.equal(p.mustReview, null);
});

test('contract: status, unknown, must_review and exit codes 3 and 4 are read', () => {
  const partial = parseImpact(
    out({ status: 'partial', candidates: [{ file: 'x.ts' }], must_review: [{ file: 'x.ts', p: 0.9 }], unknown: { mentions: [{ file: 'pkg/api.go', at: 'pkg/api.go:3' }], by_reason: { 'no_extractor:go': 3 } } }, 3),
    'seed.ts',
  );
  assert.equal(partial.status, 'partial');
  assert.equal(partial.abstain, false);
  assert.deepEqual(partial.mustReview, ['x.ts']);
  assert.ok(flagged(partial, 'pkg/api.go'));
  assert.ok(!flagged(partial, 'other.go'));
  const unknown = parseImpact(out({ candidates: [] }, 4), 'pkg/api.go');
  assert.equal(unknown.status, 'unknown');
  assert.ok(unknown.abstain && flagged(unknown, 'anything'));
  assert.ok(parseImpact(out({ status: 'complete', candidates: [], unknown: ['t.py'] }), 't.py').abstain);
  assert.ok(parseImpact(out({ candidates: [], unknown: { 't.py': 'no_extractor:python' } }), 't.py').abstain);
});

test('contract: other exit codes and bad JSON are errors, never empty answers', () => {
  const e1 = parseImpact({ code: 1, stdout: 'error:   "x" is not in the map.\n' }, 'x');
  assert.equal(e1.ok, false);
  assert.match(e1.error, /not in the map/);
  const e2 = parseImpact({ code: 0, stdout: '{"candidates": [' }, 'x');
  assert.match(e2.error, /invalid JSON/);
  assert.equal(flagged(e2, 'x'), false);
});

test('stats: Wilson interval, kappa, seeded bootstrap', () => {
  const [lo, hi] = wilson(60, 60);
  assert.ok(lo > 0.93 && lo < 0.95 && hi === 1, `${lo}`);
  assert.equal(kappa(['a', 'b', 'a'], ['a', 'b', 'a']), 1);
  assert.ok(Math.abs(kappa(['a', 'a', 'b', 'b'], ['a', 'b', 'a', 'b'])) < 1e-9);
  const clusters = [[1, 2], [0, 2], [2, 2], [1, 2], [2, 2]];
  const a = bootstrap(clusters, (v) => v[0] / v[1], 'x', 500);
  assert.deepEqual(a, bootstrap(clusters, (v) => v[0] / v[1], 'x', 500));
  assert.equal(a.value, 0.6);
  assert.ok(a.ci[0] < 0.6 && a.ci[1] > 0.6);
});

test('stats: recall at k and at a share of the repo, micro vs macro, curve, paired lift', () => {
  const inst = (commit, ranks) => ({ commit, seed: 's', repo_files: 200, truth: ranks.map((_, i) => ({ file: `f${i}` })), ranks: { tool: ranks, base: ranks.map(() => null) } });
  const xs = [inst('c1', [1, 3, 25, null]), inst('c2', [null, null]), inst('c3', [7])];
  assert.equal(cutoff(xs[0], 'budget1pct'), 2);
  assert.equal(cutoff(xs[0], 'budget5pct'), 10);
  const t = recallTable(xs, 'tool', 's');
  assert.equal(t.at5.micro.value, round(2 / 7));
  assert.equal(t.at10.micro.value, round(3 / 7));
  assert.equal(t.full.micro.value, round(4 / 7));
  assert.equal(t.at10.macro.value, round(1.5 / 3));
  assert.equal(t.at5.hit.value, round(1 / 3));
  assert.equal(t.budget1pct.micro.value, round(1 / 7));
  const c = curve(xs, 'tool');
  assert.equal(c.points[1], round(1 / 7));
  assert.ok(c.auc > 0 && c.auc < 1);
  const d = pairedDiff(xs, 'tool', 'base', 'at10', 's');
  assert.equal(d.value, round(3 / 7));
  assert.equal(d.paired_instances, 3);
});
