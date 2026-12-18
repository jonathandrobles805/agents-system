import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap, serialize } from '../lib/map/build.js';
import { formatImpact, impact, indexMap } from '../lib/impact.js';
import { WINDOW, readHistory } from '../lib/rank/history.js';
import { calibrate, collect, fit, probability } from '../lib/rank/model.js';
import { plant } from '../lib/eval/plant.js';
import { hashOrder, sha256, sortKeys } from '../lib/eval/stats.js';
import { commitAll, git, makeFixture, runCli, tempDir, writeFiles } from './helpers.js';

// 200 commits, one a day: b/ files change in fixed pairs (p0 with p6, ...),
// a/u with a/w, and a planted coupling a/x.ts <-> z/y.go that no import
// explains. Fixed dates give the same commit hashes on every run.
function historyRepo(n = 200) {
  const date = (i) => (process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = `${1700000000 + i * 86400} +0000`);
  const root = realpathSync(tempDir('rank-'));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  const files = {
    'factory/sections.json': { version: 1, ignore: ['factory/**'], sections: { app: { paths: ['**'] } } },
    'a/x.ts': "import { u } from './u';\nexport const x = u;\n",
    'a/u.ts': 'export const u = 1;\n',
    'a/w.ts': 'export const w = 1;\n',
    'z/y.go': 'package z\n',
  };
  for (let j = 0; j < 12; j++) files[`b/p${j}.ts`] = `export const p${j} = ${j};\n`;
  writeFiles(root, files);
  date(0);
  commitAll(root, 'initial');
  for (let i = 0; i < n; i++) {
    date(i + 1);
    const j = (i >> 2) % 6;
    const pick = [['a/x.ts', 'z/y.go'], [`b/p${j}.ts`, `b/p${j + 6}.ts`], ['a/u.ts', 'a/w.ts'], [`b/p${(j + 3) % 6}.ts`, `b/p${((j + 3) % 6) + 6}.ts`]][i % 4];
    for (const f of pick) appendFileSync(join(root, f), `// ${i}\n`);
    commitAll(root, `c${i}`);
  }
  delete process.env.GIT_AUTHOR_DATE;
  delete process.env.GIT_COMMITTER_DATE;
  return root;
}

let shared;
const trained = () => {
  if (shared) return shared;
  const root = historyRepo();
  assert.equal(runCli(root, ['map', 'build']).code, 0);
  const r = runCli(root, ['rank', 'train']);
  assert.equal(r.code, 0, r.out);
  shared = { root, out: r.out, bytes: readFileSync(join(root, 'factory/map/ranker.json'), 'utf8') };
  return shared;
};

test('rank train: two runs give the same bytes, with the held-out recall curve', () => {
  const { root, out, bytes } = trained();
  assert.match(out, /on \d+ held-out commits \(\d+ days\) the top 20 contained \d+% of the files that changed \(95% CI \d+%-\d+%\)/);
  const m = JSON.parse(bytes);
  assert.equal(m.model, 'lr');
  assert.ok(m.holdout.commits >= 40);
  assert.ok(m.recall_at['10'] > m.baseline_same_folder.pooled / 2);
  assert.equal(runCli(root, ['rank', 'train']).code, 0);
  assert.equal(readFileSync(join(root, 'factory/map/ranker.json'), 'utf8'), bytes);
});

test('rank train: a feature always 0 in this repo is dropped, and the output says so', () => {
  const { out, bytes } = trained();
  const m = JSON.parse(bytes);
  assert.ok(m.dropped_features.includes('pack'), JSON.stringify(m.dropped_features));
  assert.ok(m.features.filter((f) => m.dropped_features.includes(f.name)).every((f) => f.weight === 0));
  assert.match(out, /Always 0 in this repo, so dropped: [^.]*pack/);
});

test('rank: must_review takes every file whose calibrated p reaches the bar, at most 50', () => {
  const { root, bytes } = trained();
  const { budget } = JSON.parse(bytes);
  const r = impact(root, ['a/x.ts']);
  const ranked = r.must_review.filter((x) => !x.pinned);
  assert.ok(ranked.length >= 1 && ranked.every((x) => x.p >= budget.min_p), JSON.stringify(ranked));
  assert.equal(ranked.length, Math.min(budget.max_k, r.candidates.filter((c) => c.p >= budget.min_p && !r.must_review.some((x) => x.pinned && x.file === c.file)).length));
});

test('rank: a planted cross-folder coupling surfaces in must_review, explained by co-change', () => {
  const { root } = trained();
  const r = impact(root, ['a/x.ts']);
  assert.equal(r.ranking.status, 'calibrated');
  assert.match(formatImpact(r), /Ranking: learned .* the top 20 contained \d+% of the files that changed \(95% CI/);
  assert.equal(r.must_review[0].file, 'z/y.go', JSON.stringify(r.must_review));
  assert.match(r.must_review[0].explain[0], /changed together/);
  assert.ok(r.candidates.some((c) => c.file === 'a/w.ts'), 'pool: same-folder files join the graph candidates');
});

test('rank: the features of a commit do not change when later history is cut off (no leak)', () => {
  const { root } = trained();
  const g = indexMap(buildMap(root));
  const rowsAt = (repo, h) => {
    const commits = readHistory(repo, 500);
    const i = commits.findIndex((c) => c.h === h);
    const qs = [];
    collect(g, commits, i, i + 1, (q) => qs.push(q));
    return qs;
  };
  const h = git(root, 'rev-parse', 'HEAD~50');
  const cut = realpathSync(tempDir('cut-'));
  git(cut, 'clone', '-q', root, '.');
  git(cut, 'reset', '-q', '--hard', h);
  const full = rowsAt(root, h);
  assert.ok(full.length && full[0].rows.length);
  assert.deepEqual(rowsAt(cut, h), full);
  // Deep into a long history the window still holds exactly the WINDOW commits before.
  const lg = indexMap({ version: 2, nodes: { 'a.ts': { kind: 'file' }, 'b.ts': { kind: 'file' }, 'c.ts': { kind: 'file' } }, edges: [] });
  const long = Array.from({ length: WINDOW + 300 }, (_, i) => ({ h: `h${i}`, t: i * 3600, author: `x${i % 3}`, files: i % 3 ? ['a.ts', 'b.ts'] : ['a.ts', 'c.ts'] }));
  const at = (cs, i) => {
    const qs = [];
    collect(lg, cs, i, i + 1, (q) => qs.push(q));
    return qs;
  };
  assert.deepEqual(at(long, WINDOW + 250), at(long.slice(250), WINDOW));
});

test('rank: trained on shuffled labels, held-out recall falls from 1 to chance', () => {
  const { root } = trained();
  const g = indexMap(buildMap(root));
  const commits = readHistory(root, 500);
  const rows = [];
  collect(g, commits, 0, 160, (q) => rows.push(...q.rows));
  const at1 = (rs) => calibrate(fit(rs), g, commits, 160, commits.length).recall_at['1'];
  // One shuffle can line up with a feature by chance; their mean cannot.
  const shuffled = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => {
    const ys = hashOrder(rows.map((r, i) => [i, r.y]), s, (p) => p[0]).map((p) => p[1]);
    return at1(rows.map((r, i) => ({ ...r, y: ys[i] })));
  });
  assert.ok(at1(rows) >= 0.9);
  assert.ok(shuffled.reduce((a, b) => a + b) / shuffled.length <= 0.5, String(shuffled));
});

test('rank: a missing, stale or shallow model is uncalibrated and keeps today\'s order', () => {
  const { root, bytes } = trained();
  const path = join(root, 'factory/map/ranker.json');
  const today = (r) => r.candidates.map((c) => c.file);
  let order;
  try {
    writeFileSync(path, JSON.stringify({ ...JSON.parse(bytes), feature_schema: 'sha256:other' }));
    const stale = impact(root, ['a/x.ts']);
    assert.equal(stale.ranking.status, 'uncalibrated');
    assert.match(stale.ranking.reason, /feature schema/);
    assert.equal(stale.ranking.recall_at, undefined, 'no recall claim');
    order = today(stale);
    writeFileSync(path, '');
    assert.match(impact(root, ['a/x.ts']).ranking.reason, /not valid JSON|no factory\/map\/ranker.json/);
  } finally {
    writeFileSync(path, bytes);
  }
  const shallow = realpathSync(tempDir('shallow-'));
  git(shallow, 'clone', '-q', '--depth', '5', `file://${root}`, '.');
  writeFiles(shallow, { 'factory/map/ranker.json': bytes, 'factory/map/map.json': serialize(buildMap(shallow)) });
  const s = impact(shallow, ['a/x.ts']);
  assert.match(s.ranking.reason, /shallow/);
  assert.deepEqual(today(s), order);
});

test('rank train: under 150 usable commits writes an uncalibrated model and says why', () => {
  const root = makeFixture();
  const r = runCli(root, ['rank', 'train']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /usable commit.*150/);
  writeFiles(root, { 'factory/map/map.json': serialize(buildMap(root)) });
  assert.match(impact(root, ['src/api/history.js']).ranking.reason, /150/);
});

test('impact: must_review is at most 50 files with every pin; full lists every candidate by section', () => {
  const files = {
    'src/lib/hub.js': 'export const hub = 1;\n',
    'src/lib/hub.test.js': "import { hub } from './hub';\n",
    'docs/hub.md': '# hub\n',
    'factory/map/declared.json': [{ from: 'docs/api.md', to: 'src/lib/hub.js', why: 'documents the hub' }],
  };
  for (let i = 0; i < 80; i++) files[`src/ui/gen/f${i}.js`] = "import { hub } from '../../lib/hub';\n";
  const root = makeFixture({ files });
  const card = JSON.parse(readFileSync(join(root, 'factory/cards/backend.json'), 'utf8'));
  writeFiles(root, { 'factory/cards/backend.json': { ...card, co_change: [{ when: ['src/lib/hub.js'], also_update: ['docs/hub.md'], why: 'hub docs' }] } });
  commitAll(root);
  writeFiles(root, { 'factory/map/map.json': serialize(buildMap(root)) });
  const r = impact(root, ['src/lib/hub.js']);
  assert.ok(r.must_review.length <= 50 && r.candidates.length > 80);
  const pin = (f) => r.must_review.find((m) => m.file === f)?.pinned;
  assert.match(pin('docs/hub.md'), /card rule/);
  assert.match(pin('docs/api.md'), /declared/);
  assert.match(pin('src/lib/hub.test.js'), /tested/);
  assert.ok(r.must_review.every((m) => m.explain.length >= 1 && m.explain.length <= 3));
  const full = Object.values(r.full).flat();
  assert.deepEqual(full.map((f) => f.file).sort(), r.candidates.map((c) => c.file).sort());
  assert.ok(r.full.ui.length >= 80);
  const text = formatImpact(r);
  assert.match(text, /Ranking: UNCALIBRATED \(no factory\/map\/ranker.json/);
  assert.match(text, /\[always: card rule\]/);
  assert.match(text, /Full list by section \(all \d+/);
  assert.match(text, /src\/ui\/gen\/f79.js/, 'nothing dropped');
});

test('rank: a model trained on commits after HEAD is uncalibrated (no answer leak)', () => {
  const { root, bytes } = trained();
  const old = realpathSync(tempDir('behind-'));
  git(old, 'clone', '-q', root, '.');
  git(old, 'reset', '-q', '--hard', 'HEAD~1');
  writeFiles(old, { 'factory/map/ranker.json': bytes, 'factory/map/map.json': serialize(buildMap(old)) });
  const r = impact(old, ['a/x.ts']);
  assert.equal(r.ranking.status, 'uncalibrated');
  assert.match(r.ranking.reason, /^trained on commits not in this history/);
});

test('eval plant: with a learned ranker, decoys in the target\'s folder are judged by map links, not by the list', async () => {
  const { root } = trained();
  const p = await plant(root, { config: join(root, 'factory'), seed: '1', perKind: 2, at: 'HEAD' });
  const imports = p.plants.filter((x) => x.kind === 'import');
  assert.ok(imports.length && p.decoys.length, JSON.stringify(p.skipped_kinds));
  for (const x of imports) assert.equal(x.outcome, 'found', JSON.stringify(x));
  assert.equal(p.summary.decoys_linked, 0, JSON.stringify(p.decoys));
});

test('rank: a pinned card rule explains itself with the rule and its why', () => {
  const { root } = trained();
  const card = join(root, 'factory/cards/app.json');
  writeFiles(root, { 'factory/cards/app.json': { section: 'app', co_change: [{ when: ['a/x.ts'], also_update: ['b/p0.ts'], why: 'p0 mirrors x' }] } });
  try {
    const r = impact(root, ['a/x.ts']);
    assert.equal(r.ranking.status, 'calibrated');
    const m = r.must_review.find((x) => x.file === 'b/p0.ts');
    assert.equal(m.pinned, 'card rule');
    assert.equal(m.explain[0], 'card rule: a/x.ts - p0 mirrors x');
  } finally {
    rmSync(card);
  }
});

test('rank train: p is calibrated on the held-out commits (Platt), so p reads as a share', () => {
  const { root, bytes } = trained();
  const m = JSON.parse(bytes);
  assert.ok(m.platt.a > 0, JSON.stringify(m.platt));
  // On the held-out rows, mean p matches the share that changed.
  const g = indexMap(buildMap(root));
  const commits = readHistory(root, WINDOW + 1000);
  let p = 0;
  let y = 0;
  let n = 0;
  collect(g, commits, commits.length - m.holdout.commits, commits.length, (q) => {
    for (const r of q.rows) {
      p += probability(m, r.x);
      y += r.y;
      n++;
    }
  });
  assert.ok(Math.abs(p / n - y / n) < 0.05, `mean p ${p / n} vs changed ${y / n}`);
});

// Writes an edited ranker.json, returns impact's ranking, restores the file.
function rankingWith(edit, reseal) {
  const { root, bytes } = trained();
  const path = join(root, 'factory/map/ranker.json');
  const m = JSON.parse(bytes);
  edit(m);
  // The README's formula: sha256 of the sorted-key JSON of every other field.
  if (reseal) m.integrity = 'sha256:' + sha256(JSON.stringify(sortKeys({ ...m, integrity: undefined })));
  try {
    writeFileSync(path, JSON.stringify(m));
    return impact(root, ['a/x.ts']).ranking;
  } finally {
    writeFileSync(path, bytes);
  }
}

test('rank: a ranker.json that parses but lacks a field is uncalibrated, never a crash', () => {
  for (const [field, edit] of [['platt', (m) => delete m.platt], ['features', (m) => m.features.pop()], ['budget', (m) => (m.budget.min_p = 'x')]]) {
    const r = rankingWith(edit, true);
    assert.equal(r.status, 'uncalibrated', field);
    assert.match(r.reason, new RegExp(`malformed.*${field}`));
  }
});

test('rank: a ranker.json edited after training is uncalibrated (integrity hash)', () => {
  const edits = [
    (m) => (m.recall_at['20'] = 0.99),
    (m) => (m.platt = { a: 5, b: 3 }),
    (m) => m.features.forEach((f) => (f.weight = -f.weight)),
    (m) => delete m.platt,
  ];
  for (const edit of edits) {
    const r = rankingWith(edit, false);
    assert.equal(r.status, 'uncalibrated');
    assert.equal(r.reason, 'factory/map/ranker.json was edited after training (run "factory rank train")');
  }
  assert.equal(rankingWith(() => {}, false).status, 'calibrated');
});
