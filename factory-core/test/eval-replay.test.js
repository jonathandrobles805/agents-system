// End-to-end tests of `factory eval select` and `factory eval replay` on a
// small fixture repository with a known history.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { CLI, git, makeFixture, runCli, tempDir, writeFiles } from './helpers.js';
import { digest } from '../lib/eval/gate.js';

// A results file re-sealed after a test edits it, as replay would have written it.
const sealed = (d) => ({ ...d, integrity: digest(d) });

let clock = 1_700_000_000;
function commit(root, msg) {
  clock += 60;
  process.env.GIT_COMMITTER_DATE = `${clock} +0000`;
  process.env.GIT_AUTHOR_DATE = `${clock} +0000`;
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', msg);
  return git(root, 'rev-parse', 'HEAD');
}

// The history, oldest first. Comments say what each commit is for.
function historyRepo() {
  const root = makeFixture();
  const h = {};
  writeFiles(root, {
    'src/lib/a.js': 'export const a = 1;\n',
    'src/lib/b.js': 'export const b = 1;\n',
    'src/lib/chain/a2.js': 'export const a2 = 1;\n',
    'src/lib/chain/b2.js': "import { a2 } from './a2';\nexport const b2 = a2;\n",
    'src/lib/chain/c.js': "import { b2 } from './b2';\nexport const c = b2;\n",
    'src/lib/chain/d.js': "import { c } from './c';\nexport const d = c;\n",
    'src/services/tool.rb': 'def tool\n  1\nend\n',
  });
  h.add = commit(root, 'add libraries'); // only new files: not selectable
  for (let i = 1; i <= 4; i++) {
    writeFiles(root, { 'src/lib/a.js': `export const a = ${i + 1};\n`, 'src/lib/b.js': `export const b = ${i + 1};\n` });
    h[`ab${i}`] = commit(root, `tune a and b ${i}`); // a and b change together, never linked
  }
  writeFiles(root, { 'src/lib/a.js': 'export const a = 9;\n', 'src/lib/b.js': 'export const b = 9;\n' });
  h.ab5 = commit(root, 'a and b again: history now links them');
  writeFiles(root, {
    'src/lib/format.js': 'export const fmt = (d) => String(d).trim();\n',
    'src/ui/widget.js': readFileSync(join(root, 'src/ui/widget.js'), 'utf8') + "import { fmt } from '../lib/format';\nexport const show = fmt;\n",
  });
  h.added = commit(root, 'widget starts using format'); // the link is created by the commit
  writeFiles(root, {
    'src/services/history-service.js': readFileSync(join(root, 'src/services/history-service.js'), 'utf8') + '// v2\nexport const v = 2;\n',
    'src/services/tool.rb': 'def tool\n  2\nend\n',
  });
  h.unread = commit(root, 'service and its ruby tool');
  writeFiles(root, { 'src/lib/chain/a2.js': 'export const a2 = 2;\n', 'src/lib/chain/d.js': "import { c } from './c';\nexport const d = c + 1;\n" });
  h.far = commit(root, 'chain ends change');
  writeFiles(root, { 'src/lib/a.js': 'export const a  =  9;\n\n', 'src/lib/b.js': 'export  const b = 9;\n' });
  h.ws = commit(root, 'spacing'); // whitespace only: skipped
  writeFiles(root, { 'src/lib/a.js': 'export const a = 10;\n', 'src/lib/b.js': 'export const b = 10;\n' });
  h.fmt = commit(root, 'style: run prettier'); // formatting subject: skipped
  const many = {};
  for (let i = 0; i < 41; i++) many[`src/lib/gen/f${i}.js`] = `export const f${i} = ${i};\n`;
  many['src/lib/a.js'] = 'export const a = 11;\n';
  writeFiles(root, many);
  h.big = commit(root, 'bulk'); // more than 40 files: skipped
  writeFiles(root, { 'package-lock.json': '{"lockfileVersion": 3}\n', 'src/lib/b.js': 'export const b = 11;\n' });
  h.lock = commit(root, 'lock file and one file'); // one eligible file: not eligible
  return { root, h };
}

const { root, h } = historyRepo();
const out = tempDir('eval-out-');
// A config folder outside the repo, holding a cochange.json built at HEAD:
// the answer key. The harness must never let it in.
const cfg = join(out, 'config');
cpSync(join(root, 'factory'), cfg, { recursive: true });
assert.equal(runCli(root, ['map', 'build']).code, 0);
assert.equal(runCli(root, ['map', 'cochange']).code, 0);
cpSync(join(root, 'factory/map/cochange.json'), join(cfg, 'map/cochange.json'));
assert.match(readFileSync(join(cfg, 'map/cochange.json'), 'utf8'), /src\/lib\/a\.js/);
git(root, 'checkout', '-q', '--', '.');
git(root, 'clean', '-q', '-fd', 'factory');

const corpus = join(out, 'corpus.json');

test('eval select: frozen, time-ordered commit list with the selection rules', () => {
  const r = runCli(root, ['eval', 'select', '--out', corpus, '--holdout', '0.25', '--config', cfg]);
  assert.equal(r.code, 0, r.out);
  const m = JSON.parse(readFileSync(corpus, 'utf8'));
  const picked = m.commits.map((c) => c.h);
  for (const k of ['ab1', 'ab2', 'ab3', 'ab4', 'ab5', 'added', 'unread', 'far']) assert.ok(picked.includes(h[k]), `${k} selected`);
  for (const k of ['add', 'ws', 'fmt', 'big', 'lock']) assert.ok(!picked.includes(h[k]), `${k} not selected`);
  const why = Object.fromEntries(m.skipped.map((s) => [s.h, s.why]));
  assert.equal(why[h.ws], 'whitespace-only');
  assert.match(why[h.fmt], /formatting/);
  assert.match(why[h.big], /too many files/);
  assert.match(why[h.add], /fewer than 2/);
  // Oldest first; the newest quarter is held out.
  assert.deepEqual(picked.slice(-2), [h.unread, h.far]);
  assert.deepEqual(m.split.holdout, [h.unread, h.far]);
  assert.equal(m.split.tune.length, 6);
  assert.equal(m.split.tune[0], h.ab1);
  assert.match(m.sha256, /^[0-9a-f]{64}$/);
  // Truth covers every language.
  const unread = m.commits.find((c) => c.h === h.unread);
  assert.deepEqual(unread.files.map((f) => f.path), ['src/services/history-service.js', 'src/services/tool.rb']);
});

test('eval replay: refuses a manifest edited after freezing', () => {
  const m = JSON.parse(readFileSync(corpus, 'utf8'));
  m.commits.pop();
  const bad = join(out, 'edited.json');
  writeFileSync(bad, JSON.stringify(m));
  const r = runCli(root, ['eval', 'replay', '--corpus', bad]);
  assert.equal(r.code, 1);
  assert.match(r.out, /edited after it was frozen/);
});

let scores;
test('eval replay: deterministic, leak-free, with baselines, CIs and miss causes', () => {
  const a = join(out, 'scores-a.json');
  const b = join(out, 'scores-b.json');
  const runLog = join(out, 'run.json');
  const args = ['eval', 'replay', '--corpus', corpus, '--split', 'all', '--seeds', '5', '--jobs', '2'];
  const r1 = runCli(root, [...args, '--out', a, '--run-log', runLog]);
  assert.equal(r1.code, 0, r1.out);
  const r2 = runCli(root, [...args, '--out', b, '--jobs', '1']);
  assert.equal(r2.code, 0, r2.out);
  assert.equal(readFileSync(a, 'utf8'), readFileSync(b, 'utf8'), 'two runs, byte-identical results');
  assert.match(r1.out, /Micro recall, 95% CI/);
  assert.ok(JSON.parse(readFileSync(runLog, 'utf8')).commits.every((c) => c.ms >= 0), 'timings go to the run log');
  scores = JSON.parse(readFileSync(a, 'utf8'));
  assert.equal(scores.kind, 'replay');
  assert.equal(scores.errors.length, 0);
  assert.ok(!JSON.stringify(scores).includes(out), 'no machine paths in results');

  const q = (commit, seed) => scores.instances.find((i) => i.commit === h[commit] && i.seed === seed);
  const rankOf = (i, file) => i.ranks.tool[i.truth.findIndex((t) => t.file === file)];
  const causeOf = (i, file) => i.truth.find((t) => t.file === file);

  // No leak: at ab1's parent, a and b never changed together, so history
  // can't link them, though the config's HEAD cochange.json does.
  assert.equal(rankOf(q('ab1', 'src/lib/a.js'), 'src/lib/b.js'), null);
  // ...and history IS rebuilt at each parent: by ab5 they have 4 prior co-changes.
  assert.ok(rankOf(q('ab5', 'src/lib/a.js'), 'src/lib/b.js') >= 1);
  // The prior co-change baseline sees the same history.
  const ab5 = q('ab5', 'src/lib/a.js');
  assert.equal(ab5.ranks.cochange_prior[0], 1);

  // Miss causes.
  assert.equal(causeOf(q('added', 'src/lib/format.js'), 'src/ui/widget.js').cause, 'added-by-commit');
  assert.equal(causeOf(q('added', 'src/ui/widget.js'), 'src/lib/format.js').cause, 'added-by-commit');
  const py = causeOf(q('unread', 'src/services/history-service.js'), 'src/services/tool.rb');
  assert.equal(py.cause, 'unread');
  assert.equal(py.silent, false, 'the answer flags the unread ruby file');
  assert.equal(py.label, 'code');
  assert.equal(causeOf(q('unread', 'src/services/tool.rb'), 'src/services/history-service.js').cause, 'unread');
  assert.equal(causeOf(q('far', 'src/lib/chain/a2.js'), 'src/lib/chain/d.js').cause, 'too-far');
  assert.equal(causeOf(q('far', 'src/lib/chain/d.js'), 'src/lib/chain/a2.js').cause, 'unexplained');

  // Baselines: same-folder ranks b first for a; random is a full permutation.
  assert.equal(q('ab1', 'src/lib/a.js').ranks.same_folder[0], 1);
  for (const i of scores.instances) for (const r of i.ranks.random) assert.ok(r >= 1 && r <= i.repo_files);

  const s = scores.summary;
  assert.equal(s.commits, 8);
  assert.equal(s.instances, 16);
  for (const k of ['at5', 'at10', 'at20', 'at50', 'budget1pct', 'budget2pct', 'budget5pct', 'full']) {
    const m = s.tool[k].micro;
    assert.ok(m.ci[0] <= m.value && m.value <= m.ci[1], `${k} CI brackets the value`);
  }
  for (const b2 of ['same_folder', 'cochange_prior', 'imports_1hop', 'random']) assert.ok(s.baselines[b2].at10.micro.value !== null, b2);
  assert.ok(s.lift.at10.over && s.lift.at20.over);
  const full = s.miss_causes.full;
  assert.equal(full.unread, 2);
  assert.equal(full['too-far'], 1);
  assert.equal(full['added-by-commit'], 2);
  assert.ok(full.misses >= 6);
  assert.equal(s.silent.unread_misses, 2);
  assert.equal(s.silent.unread_silent, 0, 'unread misses are flagged, never silent');
  assert.ok(s.curve.tool.auc >= 0);
});

test('eval replay --split holdout uses only the newest commits', () => {
  const r = runCli(root, ['eval', 'replay', '--corpus', corpus, '--out', join(out, 'hold.json')]);
  assert.equal(r.code, 0, r.out);
  const s = JSON.parse(readFileSync(join(out, 'hold.json'), 'utf8'));
  assert.deepEqual([...new Set(s.instances.map((i) => i.commit))].sort(), [h.unread, h.far].sort());
  assert.equal(s.settings.split, 'holdout');
});

// A stand-in for the next impact version: same answers, plus `status`, an
// `unknown` list and exit codes 3/4 for Python. The harness must read it.
function coverageStub() {
  const p = join(out, 'stub-factory.mjs');
  writeFileSync(
    p,
    `import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
if (args[0] !== 'impact') {
  const r = spawnSync(process.execPath, [${JSON.stringify(CLI)}, ...args], { stdio: 'inherit' });
  process.exit(r.status);
}
const target = args[1];
if (target.endsWith('.rb')) {
  console.log(JSON.stringify({ status: 'unknown', targets: [target], candidates: [], unknown: { files: [target], by_reason: { 'no_extractor:ruby': 1 } } }));
  process.exitCode = 4;
} else {
  const r = spawnSync(process.execPath, [${JSON.stringify(CLI)}, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const j = JSON.parse(r.stdout);
  j.status = 'partial';
  j.unknown = { mentions: [{ file: 'src/services/tool.rb', read: 'text-only', at: 'src/services/tool.rb:1' }] };
  j.must_review = j.candidates.slice(0, 3);
  console.log(JSON.stringify(j));
  process.exitCode = 3;
}
`,
  );
  chmodSync(p, 0o755);
  return p;
}

test('eval replay reads the coverage contract: status, unknown, must_review, exits 3 and 4', () => {
  const stub = coverageStub();
  const f = join(out, 'stub.json');
  const r = runCli(root, ['eval', 'replay', '--corpus', corpus, '--split', 'holdout', '--factory', stub, '--out', f]);
  assert.equal(r.code, 0, r.out);
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.equal(s.errors.length, 0);
  const svc = s.instances.find((i) => i.commit === h.unread && i.seed === 'src/services/history-service.js');
  assert.equal(svc.status, 'partial');
  assert.equal(svc.exit, 3);
  const py = svc.truth.find((t) => t.file === 'src/services/tool.rb');
  assert.equal(py.cause, 'unread', 'probed: impact on the file answers unknown');
  assert.equal(py.silent, false, 'named in unknown.mentions, so not silent');
  const tool = s.instances.find((i) => i.commit === h.unread && i.seed === 'src/services/tool.rb');
  assert.equal(tool.status, 'unknown');
  assert.equal(tool.abstain, true);
  assert.equal(tool.truth[0].silent, false);
  assert.equal(s.summary.silent.unread_silent, 0);
  assert.equal(s.summary.silent.abstained_queries, 1);
  assert.ok(s.summary.must_review, 'must_review recall reported when present');
});

test('eval replay --legacy reproduces the testers\' v4 method', () => {
  const lc = join(out, 'legacy-corpus.json');
  assert.equal(runCli(root, ['eval', 'select', '--legacy', '--out', lc]).code, 0);
  const m = JSON.parse(readFileSync(lc, 'utf8'));
  // Legacy truth is JS/TS only: the ruby commit has one code file, so it is not eligible.
  assert.ok(!m.commits.some((c) => c.h === h.unread));
  assert.ok(m.commits.some((c) => c.h === h.far));
  const f = join(out, 'legacy.json');
  const r = runCli(root, ['eval', 'replay', '--legacy', '--corpus', lc, '--config', cfg, '--out', f]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Legacy \(testers' v4 method\)/);
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.equal(s.kind, 'legacy');
  const far = s.instances.find((i) => i.commit === h.far);
  assert.equal(far.seed, 'src/lib/chain/a2.js', 'alphabetically first code file');
  assert.deepEqual(far.truth, ['src/lib/chain/d.js']);
  assert.equal(far.lists.d2.ranks[0], null);
  assert.ok(far.lists.d3.ranks[0] >= 1, 'depth 3 reaches d');
  assert.equal(far.same_folder.hits, 1);
  for (const k of ['d2_all', 'd2_top10', 'd2_top20', 'd3_all', 'd3_top10', 'd3_top20']) assert.ok(s.summary[k].actual > 0, k);
  assert.ok(s.summary.same_folder.pooledRecall !== null);

  // The testers' own selected.json format loads as a legacy corpus.
  const sel = join(out, 'selected.json');
  writeFileSync(sel, JSON.stringify({ selected: m.commits.map((c) => ({ h: c.h, subject: c.subject, nFiles: c.n_files, codeFiles: c.code_files })) }));
  const f2 = join(out, 'legacy2.json');
  assert.equal(runCli(root, ['eval', 'replay', '--legacy', '--corpus', sel, '--config', cfg, '--out', f2]).code, 0);
  const s2 = JSON.parse(readFileSync(f2, 'utf8'));
  assert.deepEqual(s2.summary, s.summary);
});

test('eval gate on replay results: passes against itself, fails on a recall drop', () => {
  const a = join(out, 'scores-a.json');
  const pass = runCli(root, ['eval', 'gate', a, '--against', a]);
  assert.equal(pass.code, 0, pass.out);
  assert.match(pass.out, /Gate passed/);
  const worse = JSON.parse(readFileSync(a, 'utf8'));
  for (const i of worse.instances) i.ranks.tool = i.ranks.tool.map(() => null);
  const w = join(out, 'worse.json');
  writeFileSync(w, JSON.stringify(sealed(worse)));
  const fail = runCli(root, ['eval', 'gate', w, '--against', a]);
  assert.equal(fail.code, 1, fail.out);
  assert.match(fail.out, /FAIL: .*recall@10 change/);
  const other = runCli(root, ['eval', 'gate', w]);
  assert.equal(other.code, 0, 'without a baseline, replay results are not compared');
  assert.equal(runCli(root, ['eval', 'replay', '--bogus', 'x']).code, 1);
});

// Tester C, N4: a gate over a subset of the baseline's queries proved nothing.
test('eval gate: fails on results missing baseline queries, with other --seeds, or edited after replay', () => {
  const a = join(out, 'scores-a.json');
  const base = JSON.parse(readFileSync(a, 'utf8'));
  const f = join(out, 'gate-n4.json');
  const gateAgainst = (data) => {
    writeFileSync(f, JSON.stringify(data));
    return runCli(root, ['eval', 'gate', f, '--against', a]);
  };
  const fewer = { ...base, instances: base.instances.slice(2) };
  let g = gateAgainst(sealed(fewer));
  assert.equal(g.code, 1, g.out);
  assert.match(g.out, new RegExp(`FAIL: .*2 of the baseline's ${base.instances.length} queries are missing`));
  g = gateAgainst(sealed({ ...base, settings: { ...base.settings, seeds: 1 } }));
  assert.equal(g.code, 1, g.out);
  assert.match(g.out, /FAIL: .*--seeds 1 but the baseline used --seeds 5/);
  g = gateAgainst(fewer);
  assert.equal(g.code, 1, g.out);
  assert.match(g.out, /FAIL: .*edited after "eval replay" wrote it/);
  // Reformatting is not an edit.
  writeFileSync(f, JSON.stringify(Object.fromEntries(Object.entries(base).reverse()), null, 4));
  assert.equal(runCli(root, ['eval', 'gate', f, '--against', a]).code, 0);
});

test('eval replay records each query\'s ranking and flags a model trained on the commit or later', () => {
  // Stand-in for an impact that trusts a ranker trained at HEAD.
  const p = join(out, 'leaky-factory.mjs');
  writeFileSync(
    p,
    `import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
const r = spawnSync(process.execPath, [${JSON.stringify(CLI)}, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
if (args[0] === 'impact') {
  const j = JSON.parse(r.stdout);
  j.ranking = { status: 'calibrated', model: 'lr', trained_at_commit: ${JSON.stringify(h.lock)} };
  console.log(JSON.stringify(j));
} else process.stdout.write(r.stdout);
process.exitCode = r.status;
`,
  );
  const f = join(out, 'leaky.json');
  const r = runCli(root, ['eval', 'replay', '--corpus', corpus, '--factory', p, '--out', f]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /LEAK: \d+ quer/);
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.ok(s.instances.every((i) => i.ranking.status === 'calibrated' && i.ranking.leak === true));
  assert.equal(s.summary.ranking.leaked, s.instances.length);
  const g = runCli(root, ['eval', 'gate', f]);
  assert.equal(g.code, 1, g.out);
  assert.match(g.out, /answer leak/);
  // Today's impact: recorded as uncalibrated, with its reason, no leak.
  const plain = JSON.parse(readFileSync(join(out, 'hold.json'), 'utf8'));
  assert.ok(plain.instances.every((i) => i.ranking.status === 'uncalibrated' && i.ranking.reason));
  assert.equal(plain.summary.ranking.leaked, 0);
});

// A lock file changed with two files, then a single-file commit.
function lockRepo() {
  const r = makeFixture({ files: { 'package-lock.json': '{"lockfileVersion": 3}\n' } });
  writeFiles(r, { 'package-lock.json': '{"lockfileVersion": 3, "x": 1}\n', 'src/lib/db.js': 'export const prisma = { v: 1 };\n', 'src/lib/format.js': 'export const fmt = (d) => String(d) + "";\n' });
  const lock = commit(r, 'bump with lock');
  writeFiles(r, { 'src/lib/db.js': 'export const prisma = { v: 2 };\n' });
  const single = commit(r, 'one file');
  return { r, lock, single };
}
const locks = lockRepo();

test('eval select: lists single-file commits as skipped and refuses --holdout outside (0, 1]', () => {
  for (const bad of ['1.5', '0']) {
    const r = runCli(locks.r, ['eval', 'select', '--out', join(out, 'bad.json'), '--holdout', bad]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /--holdout must be/);
  }
  const f = join(out, 'locks.json');
  assert.equal(runCli(locks.r, ['eval', 'select', '--out', f, '--holdout', '1']).code, 0);
  const m = JSON.parse(readFileSync(f, 'utf8'));
  assert.match(m.skipped.find((s) => s.h === locks.single).why, /single file/);
});

test('eval replay: truth holds every changed file, lock files labelled generated, never a seed', () => {
  const f = join(out, 'locks-scores.json');
  const r = runCli(locks.r, ['eval', 'replay', '--corpus', join(out, 'locks.json'), '--out', f]);
  assert.equal(r.code, 0, r.out);
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.deepEqual(s.instances.map((i) => i.seed), ['src/lib/db.js', 'src/lib/format.js']);
  for (const i of s.instances) assert.deepEqual(i.truth.find((t) => t.file === 'package-lock.json')?.label, 'generated');
  assert.equal(s.summary.by_label.generated.truth, 2);
});

test('eval replay that measures 0 queries exits 1, and the gate fails its results', () => {
  const f = join(out, 'empty-scores.json');
  const r = runCli(locks.r, ['eval', 'replay', '--corpus', join(out, 'locks.json'), '--split', 'tune', '--out', f]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /0 queries/);
  assert.doesNotMatch(r.out, /Ranking: \./);
  const g = runCli(locks.r, ['eval', 'gate', f]);
  assert.equal(g.code, 1, g.out);
  assert.match(g.out, /FAIL: .*0 queries/);
});
