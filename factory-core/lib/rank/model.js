// The per-repo ranker: logistic regression trained on this repo's history.
// Each changed file of a past commit is a seed in turn; the commit's other
// files are what the ranker should have put first. Candidates are the graph's
// candidates plus same-folder files plus co-change neighbours, so the model
// can always do at least as well as "look in the same folder".
//
// Determinism: rows come in history order, seeds and negatives are picked by
// hash, training is full-batch gradient descent with a fixed number of
// iterations over that fixed row order (every sum is taken in the same
// order), and nothing is random. Math.exp and Math.log are V8's own fdlibm
// port, the same bits on every OS for one Node version; means, spreads and
// weights are rounded to 1e-6, and training uses the rounded means and
// spreads, so a last-bit difference never reaches ranker.json.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import { buildAll } from '../map/build.js';
import { belowSyntactic, isCode } from '../map/coverage.js';
import { configPath, readJson } from '../repo.js';
import { addWorktree, installConfig, removeWorktree } from '../eval/replay.js';
import { bootstrap, hashOrder, round, sha256, sortKeys } from '../eval/stats.js';
import { graphCandidates, indexMap, isTest } from '../impact.js';
import { MAX_FILES, WINDOW, commitsSince, headCommit, historyWindow, isAncestor, isShallow, readHistory } from './history.js';

const TRAIN = 800; // usable commits to learn from, the newest before the holdout
// The holdout, only scored (the recall claim): the newest HOLDOUT_COMMITS
// usable commits or HOLDOUT_DAYS days of them, whichever is more, at most
// MAX_HOLDOUT, and never leaving fewer than MIN_TRAIN to learn from.
const HOLDOUT_COMMITS = 200;
const HOLDOUT_DAYS = 90;
const MAX_HOLDOUT = 1500;
const MIN_TRAIN = 120;
const MIN_COMMITS = 150;
const SEEDS = 5; // per commit, as `eval replay`
const NEGATIVES = 100; // per seed, picked by path hash; every positive is kept
const STALE = 2000; // commits past training
const ITERS = 300;
const PLATT_ITERS = 25;
const RATE = 1;
const L2 = 1e-3;
const MIN_P = 0.1; // must_review: every file with at least this calibrated chance to change...
const MAX_K = 50; // ...but never more than this
const UNCALIBRATED_K = 20;
const DEPTH = 2;
const NEVER = 3650; // days since the last change of a file not in the window
const KS = [1, 2, 3, 5, 10, 20, 30, 50]; // recall_at's k values

const dir = (f) => posix.dirname(f);
const segs = (f) => (dir(f) === '.' ? [] : dir(f).split('/'));
const words = (f) => f.replace(/\.[^./]+$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n ? n / (A.size + B.size - n) : 0;
};

// [name, the reason shown when it pushes a file up]
const link = (k) => k.c.link;
const together = (k) => `changed together ${k.n} of ${k.ns} times`;
const near = (k) => (k.same ? 'same folder' : 'near in the folder tree');
const FEATURES = [
  ['graph_score', link],
  ['direct', link],
  ['indirect', link],
  ['imports', link],
  ['imported', link],
  ['named_link', link],
  ['sibling', link],
  ['declared_or_tested', link],
  ['link_confidence', link],
  ['pack', link],
  ['links', link],
  ['weak', () => 'only through a barrel'],
  ['co_count', together],
  ['co_conf_seed', together],
  ['co_conf_candidate', together],
  ['churn', (k) => `changed ${k.nc} times in the last ${WINDOW} commits`],
  ['days_since_change', (k) => `last changed ${Math.round(k.days)} days ago`],
  ['shared_authors', () => 'same authors'],
  ['same_folder', near],
  ['folder_distance', near],
  ['common_prefix', near],
  ['path_words', () => 'shares words in its path'],
  ['candidate_test', () => 'a test file'],
  ['seed_test', () => 'the changed file is a test'],
  ['same_extension', () => 'same file type'],
  ['not_code', () => 'not code (docs, data, config)'],
  ['unread_code', () => 'code the map does not read'],
];
const SCHEMA = 'sha256:' + sha256(JSON.stringify([FEATURES.map((f) => f[0]), WINDOW, MAX_FILES, DEPTH, 'platt', 'integrity']));
// Over every other field, so a hand edit shows. A check, not a signature:
// anyone can recompute it.
const digest = (m) => 'sha256:' + sha256(JSON.stringify(sortKeys({ ...m, integrity: undefined })));

// History counts only the window, so a feature never sees the commit it scores.
function features(c, seed, h, nodes, now) {
  const f = c.file;
  const n = h.pairs(seed).get(f) || 0;
  const ns = h.count(seed);
  const nc = h.count(f);
  const days = h.last(f) === undefined ? NEVER : Math.max(0, (now - h.last(f)) / 86400);
  const a = segs(seed);
  const b = segs(f);
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  const same = p === a.length && p === b.length;
  const has = (k) => (c.kinds.has(k) ? 1 : 0);
  const x = [
    c.graph, c.hop === 1 ? 1 : 0, c.hop > 1 ? 1 : 0, has('imports'), has('imported'), has('named'), has('sibling'), has('declared') || has('tested'),
    c.conf, c.pack, Math.log1p(c.links), c.weak ? 1 : 0,
    Math.log1p(n), ns ? n / ns : 0, nc ? n / nc : 0, Math.log1p(nc), Math.log1p(days), jaccard(h.authors(seed).keys(), h.authors(f).keys()),
    same ? 1 : 0, Math.log1p(a.length + b.length - 2 * p), p, jaccard(words(seed), words(f)),
    isTest(f) ? 1 : 0, isTest(seed) ? 1 : 0, posix.extname(f) === posix.extname(seed) ? 1 : 0,
    isCode(f) ? 0 : 1, isCode(f) && belowSyntactic(nodes[f]?.read) ? 1 : 0,
  ];
  return { x, k: { c, n, ns, nc, days, same } };
}

// The model's raw score orders the list; p maps it through the Platt
// scaling fitted on the held-out commits, so p ≈ the share that changes.
const score = (m, x) => m.features.reduce((z, f, j) => z + (f.weight * (x[j] - f.mean)) / f.std, m.bias);
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
export const probability = (m, x) => sigmoid(m.platt.a * score(m, x) + m.platt.b);

// Platt scaling: a 1-feature logistic regression of y on the score, by
// Newton's method with step halving (Lin, Lin and Weng's version), and
// Platt's smoothed targets so a separable hold-out cannot push it to infinity.
function plattFit(pairs) {
  const pos = pairs.filter((q) => q[1]).length;
  const hi = (pos + 1) / (pos + 2);
  const lo = 1 / (pairs.length - pos + 2);
  // Cross-entropy, in the form that cannot overflow.
  const loss = (a, b) => pairs.reduce((l, [s, y]) => {
    const z = a * s + b;
    const t = y ? hi : lo;
    return l + (z >= 0 ? (1 - t) * z + Math.log1p(Math.exp(-z)) : -t * z + Math.log1p(Math.exp(z)));
  }, 0);
  let a = 1;
  let b = 0;
  let l = loss(a, b);
  for (let it = 0; it < PLATT_ITERS; it++) {
    let ga = 0;
    let gb = 0;
    let haa = 1e-12;
    let hab = 0;
    let hbb = 1e-12;
    for (const [s, y] of pairs) {
      const p = sigmoid(a * s + b);
      const e = p - (y ? hi : lo);
      const w = p * (1 - p);
      ga += e * s;
      gb += e;
      haa += w * s * s;
      hab += w * s;
      hbb += w;
    }
    const det = haa * hbb - hab * hab;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    let step = 1;
    while (step > 1e-10 && !(loss(a - step * da, b - step * db) < l)) step /= 2;
    if (step <= 1e-10) break;
    a -= step * da;
    b -= step * db;
    l = loss(a, b);
  }
  return { a: round(a, 6), b: round(b, 6) };
}

// The top 3 reasons: contributions w·x of the features the file has, summed
// per reason.
function explain(m, { x, k }) {
  const by = new Map();
  m.features.forEach((f, j) => {
    const v = (f.weight * (x[j] - f.mean)) / f.std;
    if (!x[j] || v <= 0) return;
    const text = FEATURES[j][1](k);
    by.set(text, (by.get(text) || 0) + v);
  });
  return [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([t, v]) => `${t} (+${v.toFixed(2)})`);
}

function folderFiles(g, d) {
  g.folders ||= Object.keys(g.map.nodes).reduce((m, f) => (g.map.nodes[f].kind === 'file' ? m.set(dir(f), [...(m.get(dir(f)) || []), f]) : m), new Map());
  return g.folders.get(d) || [];
}

function extendPool(g, seed, h, offer) {
  for (const f of folderFiles(g, dir(seed))) offer(f, 0, `same folder as ${seed}`, 'folder');
  for (const [f, n] of h.pairs(seed)) if (n >= 2) offer(f, 0, `changed together ${n} times in the last ${WINDOW} commits`, 'cochange');
}

// Walks commits[start, end) in time order and calls onQuery for every seed
// of every commit of 2 to MAX_FILES mapped files, with one row per candidate.
export function collect(g, commits, start, end, onQuery) {
  const h = historyWindow();
  const nodes = g.map.nodes;
  const from = Math.max(0, start - WINDOW);
  for (let i = from; i < end; i++) {
    const c = commits[i];
    const changed = c.files.length <= MAX_FILES ? c.files.filter((f) => nodes[f]?.kind === 'file') : [];
    if (i >= start && changed.length >= 2) {
      for (const seed of hashOrder(changed, c.h).slice(0, SEEDS).sort()) {
        const truth = new Set(changed.filter((f) => f !== seed));
        const { candidates, offer } = graphCandidates(g, [seed], DEPTH);
        extendPool(g, seed, h, offer);
        const folder = folderFiles(g, dir(seed)).filter((f) => f !== seed);
        onQuery({
          commit: c.h,
          seed,
          truth: truth.size,
          folder: { size: folder.length, hits: folder.filter((f) => truth.has(f)).length },
          rows: [...candidates.values()].map((cand) => ({ file: cand.file, x: features(cand, seed, h, nodes, c.t).x, y: truth.has(cand.file) ? 1 : 0 })),
        });
      }
    }
    h.add(c);
    if (i - WINDOW >= from) h.remove(commits[i - WINDOW]);
  }
}

// Index into `times` (usable commits, oldest first) of the first held-out one.
export function holdoutStart(times) {
  let s = Math.max(0, times.length - HOLDOUT_COMMITS);
  while (s > 0 && times.at(-1) - times[s - 1] < HOLDOUT_DAYS * 86400) s--;
  return Math.max(s, times.length - MAX_HOLDOUT, Math.min(MIN_TRAIN, times.length));
}

// L2-regularised logistic regression on standardised features. A feature
// that is 0 on every row is dropped: its weight stays 0.
export function fit(rows) {
  const d = FEATURES.length;
  const n = rows.length;
  const mean = new Array(d).fill(0);
  const sq = new Array(d).fill(0);
  for (const r of rows) for (let j = 0; j < d; j++) mean[j] += r.x[j];
  for (let j = 0; j < d; j++) mean[j] = round(mean[j] / n, 6);
  for (const r of rows) for (let j = 0; j < d; j++) sq[j] += (r.x[j] - mean[j]) ** 2;
  const std = sq.map((v) => round(Math.sqrt(v / n), 6) || 1);
  const z = new Float64Array(n * d);
  rows.forEach((r, i) => r.x.forEach((v, j) => (z[i * d + j] = (v - mean[j]) / std[j])));
  const w = new Float64Array(d);
  const gw = new Float64Array(d);
  let b = 0;
  for (let it = 0; it < ITERS; it++) {
    gw.fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let s = b;
      for (let j = 0; j < d; j++) s += w[j] * z[i * d + j];
      const e = 1 / (1 + Math.exp(-s)) - rows[i].y;
      gb += e;
      for (let j = 0; j < d; j++) gw[j] += e * z[i * d + j];
    }
    b -= (RATE * gb) / n;
    for (let j = 0; j < d; j++) w[j] -= RATE * (gw[j] / n + L2 * w[j]);
  }
  const dropped = FEATURES.filter((_, j) => rows.every((r) => r.x[j] === 0)).map(([name]) => name);
  return { bias: round(b, 6), features: FEATURES.map(([name], j) => ({ name, mean: mean[j], std: std[j], weight: round(w[j], 6) })), dropped_features: dropped };
}

// Held-out recall of the model's order at k = 1..MAX_K, pooled over every
// changed file (files the pool never held count as misses), its 95% interval
// at 10 and 20 (bootstrap over commits: a few bulk commits, such as
// translation syncs, can carry a large share of the files), the same-folder
// yardstick on the same seeds, and the Platt scaling of the scores.
export function calibrate(model, g, commits, start, end) {
  const hits = new Array(MAX_K).fill(0);
  const perCommit = new Map(); // commit -> [hits@10, hits@20, truth]
  let truth = 0;
  let queries = 0;
  let folderSize = 0;
  let folderHits = 0;
  const pairs = [];
  collect(g, commits, start, end, (q) => {
    const order = q.rows.map((r) => [score(model, r.x), r]).sort((a, b) => b[0] - a[0] || (a[1].file < b[1].file ? -1 : 1));
    for (const [s, r] of order) pairs.push([s, r.y]);
    const sums = perCommit.get(q.commit) || perCommit.set(q.commit, [0, 0, 0]).get(q.commit);
    order.slice(0, MAX_K).forEach(([, r], i) => {
      if (!r.y) return;
      for (let k = i; k < MAX_K; k++) hits[k]++;
      if (i < 10) sums[0]++;
      if (i < 20) sums[1]++;
    });
    sums[2] += q.truth;
    truth += q.truth;
    queries++;
    folderSize += q.folder.size;
    folderHits += q.folder.hits;
  });
  return {
    holdout: { commits: perCommit.size, days: Math.round((commits[end - 1].t - commits[start].t) / 86400), queries, truth },
    recall_at: Object.fromEntries(KS.map((k) => [k, round(hits[k - 1] / truth)])),
    recall_ci: Object.fromEntries([10, 20].map((k, d) => [k, bootstrap([...perCommit.values()], (v) => v[d] / v[2], `ranker:${k}`).ci])),
    baseline_same_folder: { pooled: round(folderHits / truth), avg_size: round(folderSize / queries, 1) },
    budget: { min_p: MIN_P, max_k: MAX_K },
    platt: plattFit(pairs),
  };
}

// `factory rank train`: writes factory/map/ranker.json, calibrated or saying
// why not.
export async function train(root) {
  const path = configPath(root, 'map', 'ranker.json');
  const write = (m) => {
    mkdirSync(dirname(path), { recursive: true });
    const body = { version: 1, feature_schema: SCHEMA, ...m };
    writeFileSync(path, JSON.stringify(sortKeys({ ...body, integrity: digest(body) }), null, 2) + '\n');
  };
  const refuse = (reason) => {
    write({ uncalibrated: reason });
    return { ok: false, text: `Wrote factory/map/ranker.json, uncalibrated: ${reason}. "factory impact" keeps today's order and makes no recall claim.` };
  };
  if (isShallow(root)) return refuse('shallow clone: the history features need the full history (git fetch --unshallow)');
  const examples = TRAIN + MAX_HOLDOUT;
  const commits = readHistory(root, WINDOW + examples);
  const usable = [];
  for (let i = Math.max(0, commits.length - examples); i < commits.length; i++) if (commits[i].files.length >= 2 && commits[i].files.length <= MAX_FILES) usable.push(i);
  if (usable.length < MIN_COMMITS) return refuse(`only ${usable.length} usable commit(s) (2 to ${MAX_FILES} files) among the last ${examples}, need ${MIN_COMMITS}`);
  const h = holdoutStart(usable.map((i) => commits[i].t));
  const split = usable[h];
  const first = usable[Math.max(0, h - TRAIN)];
  // The map just before the first held-out commit: none of their links in it.
  const at = `${commits[split].h}^`;
  const wt = await addWorktree(root, at);
  let map;
  try {
    installConfig(wt, configPath(root));
    map = buildAll(wt).map;
  } finally {
    await removeWorktree(root, wt);
  }
  const g = indexMap(map);
  const rows = [];
  collect(g, commits, first, split, (q) => {
    rows.push(...q.rows.filter((r) => r.y), ...hashOrder(q.rows.filter((r) => !r.y), q.seed, (r) => r.file).slice(0, NEGATIVES));
  });
  const model = fit(rows);
  const cal = calibrate(model, g, commits, split, commits.length);
  if (!(cal.platt.a > 0)) return refuse('on the held-out commits a higher score does not mean a file changed more often');
  write({
    model: 'lr',
    map_version: map.version,
    trained_at_commit: headCommit(root),
    map_built_at: at,
    train: { commits: usable.filter((i) => i >= first && i < split).length, rows: rows.length, positives: rows.filter((r) => r.y).length },
    ...model,
    ...cal,
  });
  const pct = (x) => `${Math.round(x * 100)}%`;
  return {
    ok: true,
    text: `Wrote factory/map/ranker.json. In this repo, on ${cal.holdout.commits} held-out commits (${cal.holdout.days} days) the top 20 contained ${pct(cal.recall_at[20])} of the files that changed (95% CI ${cal.recall_ci[20].map(pct).join('-')}) ` +
      `(top 10: ${pct(cal.recall_at[10])}; same folder: ${pct(cal.baseline_same_folder.pooled)} with ${cal.baseline_same_folder.avg_size} files). ` +
      `must_review takes every file with p >= ${MIN_P}, at most ${MAX_K}.${model.dropped_features.length ? ` Always 0 in this repo, so dropped: ${model.dropped_features.join(', ')}.` : ''}`,
  };
}

// The fields rank() and impact read, so a file that parses is refused
// rather than crashed on.
function malformed(m) {
  const num = (x) => typeof x === 'number' && Number.isFinite(x);
  const checks = {
    model: m.model === 'lr',
    trained_at_commit: typeof m.trained_at_commit === 'string',
    bias: num(m.bias),
    features: Array.isArray(m.features) && m.features.length === FEATURES.length &&
      m.features.every((f, j) => f?.name === FEATURES[j][0] && num(f.mean) && num(f.std) && f.std > 0 && num(f.weight)),
    platt: num(m.platt?.a) && m.platt.a > 0 && num(m.platt.b),
    budget: num(m.budget?.min_p) && Number.isInteger(m.budget.max_k) && m.budget.max_k >= 1 && m.budget.max_k <= MAX_K,
    holdout: Number.isInteger(m.holdout?.commits),
    recall_at: KS.every((k) => num(m.recall_at?.[k])),
    recall_ci: [10, 20].every((k) => Array.isArray(m.recall_ci?.[k]) && m.recall_ci[k].length === 2 && m.recall_ci[k].every(num)),
    baseline_same_folder: num(m.baseline_same_folder?.pooled) && num(m.baseline_same_folder.avg_size),
  };
  return Object.keys(checks).filter((k) => !checks[k]);
}

function loadRanker(root, map) {
  let m;
  try {
    m = readJson(configPath(root, 'map', 'ranker.json'));
  } catch {
    return { reason: 'factory/map/ranker.json is not valid JSON (run "factory rank train")' };
  }
  if (!m) return { reason: 'no factory/map/ranker.json (run "factory rank train")' };
  if (m.uncalibrated) return { reason: m.uncalibrated };
  if (m.feature_schema !== SCHEMA) return { reason: 'factory/map/ranker.json was trained with another feature schema (run "factory rank train")' };
  if (m.integrity !== digest(m)) return { reason: 'factory/map/ranker.json was edited after training (run "factory rank train")' };
  const bad = malformed(m);
  if (bad.length) return { reason: `factory/map/ranker.json is missing or has a malformed ${bad.join(', ')} (run "factory rank train")` };
  if (m.map_version !== map.version) return { reason: `factory/map/ranker.json was trained on map version ${m.map_version}, this map is version ${map.version}` };
  // A model trained after HEAD has seen the commits that follow it: its
  // claim and its order would leak the answers.
  const foreign = { reason: `trained on commits not in this history (${m.trained_at_commit})` };
  try {
    if (isShallow(root)) return { reason: 'shallow clone: the history features cannot be computed' };
    if (!isAncestor(root, m.trained_at_commit)) return foreign;
    const behind = commitsSince(root, m.trained_at_commit);
    if (behind > STALE) return { reason: `HEAD is ${behind} commits past the model (more than ${STALE}): run "factory rank train"` };
  } catch {
    return foreign;
  }
  return { model: m };
}

// Scores every candidate of an impact answer (c.p, c.explain) after adding
// the same-folder and co-change pool. Returns the ranking's status; k is how
// many ranked files must_review takes.
export function rank(root, g, targets, candidates, offer) {
  // A card rule's explain starts with the rule and its why, whatever ranks it.
  const lead = (c, why) => {
    const rule = c.why.find((w) => w.startsWith('card rule: '));
    return rule ? [rule, ...why.filter((w) => w !== rule)].slice(0, 3) : why;
  };
  const seeds = targets.filter((t) => g.map.nodes[t]?.kind === 'file');
  const { model, reason } = seeds.length ? loadRanker(root, g.map) : { reason: 'the ranker ranks file targets only' };
  if (!model) {
    for (const c of candidates.values()) if (c.kinds.has('card')) c.explain = lead(c, c.why.slice(0, 3));
    return { status: 'uncalibrated', reason, k: UNCALIBRATED_K };
  }
  const commits = readHistory(root, WINDOW);
  const h = historyWindow();
  for (const c of commits) h.add(c);
  const now = commits.at(-1)?.t ?? 0;
  for (const s of seeds) extendPool(g, s, h, offer);
  for (const c of candidates.values()) {
    let best = null;
    for (const s of seeds) {
      const f = features(c, s, h, g.map.nodes, now);
      const z = score(model, f.x);
      if (!best || z > best.z) best = { z, f };
    }
    const why = explain(model, best.f);
    Object.assign(c, { p: round(probability(model, best.f.x), 6), explain: lead(c, why.length ? why : c.why.slice(0, 3)) });
  }
  const { holdout, recall_at, recall_ci, baseline_same_folder } = model;
  const k = Math.min(model.budget.max_k, [...candidates.values()].filter((c) => !c.pin && c.p >= model.budget.min_p).length);
  return { status: 'calibrated', model: model.model, trained_at_commit: model.trained_at_commit, holdout, recall_at, recall_ci, baseline_same_folder, k };
}
