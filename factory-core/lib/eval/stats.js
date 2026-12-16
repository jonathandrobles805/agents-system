// Seeded randomness and the statistics of the harness: recall at cut-offs
// from ranks, clustered bootstrap CIs, Wilson intervals, Cohen's kappa.

import { createHash } from 'node:crypto';

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
// Keys sorted at every level: the same data always gives the same JSON bytes.
export const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
export const round = (x, d = 4) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// mulberry32, seeded from a string: the same sequence on every machine.
function rng(seed) {
  let a = parseInt(sha256(String(seed)).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A stable pseudo-random order: by the hash of seed and item.
export function hashOrder(items, seed, key = String) {
  return items
    .map((x) => [sha256(`${seed}\0${key(x)}`), x])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map((p) => p[1]);
}

export function wilson(k, n, z = 1.959964) {
  if (!n) return [null, null];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export function kappa(a, b) {
  const n = a.length;
  const po = a.filter((x, i) => x === b[i]).length / n;
  let pe = 0;
  for (const c of new Set([...a, ...b])) pe += (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

// Percentile bootstrap over clusters (commits). Each cluster is a vector of
// sums; stat() maps a resampled total to the statistic.
export function bootstrap(clusters, stat, seed, resamples = 2000) {
  const total = (cs) => cs.reduce((s, c) => s.map((x, d) => x + c[d]), new Array(cs[0]?.length || 0).fill(0));
  const point = clusters.length ? stat(total(clusters)) : null;
  if (clusters.length < 2 || point === null) return { value: round(point), ci: [round(point), round(point)] };
  const r = rng(seed);
  const vals = [];
  for (let b = 0; b < resamples; b++) {
    const v = stat(total(clusters.map(() => clusters[Math.floor(r() * clusters.length)])));
    if (v !== null) vals.push(v);
  }
  vals.sort((x, y) => x - y);
  const q = (p) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))];
  return { value: round(point), ci: [round(q(0.025)), round(q(0.975))] };
}

// An instance has truth files and, per list, the 1-based rank of each truth
// file in that list (null: absent). Cut-offs: fixed k, a share of the repo's
// files, and the full list.
const hitsAt = (ranks, k) => ranks.filter((r) => r !== null && r <= k).length;
export const CUTS = ['at5', 'at10', 'at20', 'at50', 'budget1pct', 'budget2pct', 'budget5pct', 'full'];
export function cutoff(inst, name) {
  if (name === 'full') return Infinity;
  if (name.startsWith('budget')) return Math.max(1, Math.ceil((parseInt(name.slice(6), 10) / 100) * inst.repo_files));
  return Number(name.slice(2));
}

const byCommit = (instances, fn, dim) => {
  const m = new Map();
  for (const inst of instances) {
    const v = fn(inst);
    if (!v) continue;
    const s = m.get(inst.commit) || new Array(dim).fill(0);
    v.forEach((x, d) => (s[d] += x));
    m.set(inst.commit, s);
  }
  return [...m.keys()].sort().map((k) => m.get(k));
};

// Micro (pooled) recall, macro (per query) recall and hit rate per cut-off.
export function recallTable(instances, list, seed, cuts = CUTS) {
  const out = {};
  for (const cut of cuts) {
    const clusters = byCommit(instances, (i) => {
      const r = i.ranks[list];
      if (!r) return null;
      const h = hitsAt(r, cutoff(i, cut));
      return [h, r.length, h / r.length, 1, h ? 1 : 0];
    }, 5);
    const s = `${seed}:${list}:${cut}`;
    out[cut] = {
      micro: bootstrap(clusters, (v) => (v[1] ? v[0] / v[1] : null), `${s}:micro`),
      macro: bootstrap(clusters, (v) => (v[3] ? v[2] / v[3] : null), `${s}:macro`),
      hit: bootstrap(clusters, (v) => (v[3] ? v[4] / v[3] : null), `${s}:hit`),
    };
  }
  return out;
}

// Micro recall at growing k, and the area under recall@k for k = 1..100.
export function curve(instances, list) {
  const ranks = instances.flatMap((i) => i.ranks[list] || []);
  if (!ranks.length) return { points: {}, auc: null };
  const at = (k) => round(hitsAt(ranks, k) / ranks.length);
  const points = Object.fromEntries([1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000].map((k) => [k, at(k)]));
  let area = 0;
  for (let k = 1; k <= 100; k++) area += hitsAt(ranks, k) / ranks.length;
  return { points, auc: round(area / 100) };
}

// Paired micro-recall difference A - B on the same (commit, seed) queries.
// With instancesB, list B is read from those instances (another version).
export function pairedDiff(instances, listA, listB, cut, seed, instancesB = null) {
  const other = instancesB && new Map(instancesB.map((i) => [`${i.commit}\0${i.seed}`, i]));
  let paired = 0;
  const clusters = byCommit(instances, (i) => {
    const b = other ? other.get(`${i.commit}\0${i.seed}`) : i;
    if (!b || !i.ranks[listA] || !b.ranks[listB]) return null;
    paired++;
    const k = cutoff(i, cut);
    return [hitsAt(i.ranks[listA], k), hitsAt(b.ranks[listB], k), i.ranks[listA].length];
  }, 3);
  return { ...bootstrap(clusters, (v) => (v[2] ? (v[0] - v[1]) / v[2] : null), `${seed}:${listA}-${listB}:${cut}`), paired_instances: paired };
}
