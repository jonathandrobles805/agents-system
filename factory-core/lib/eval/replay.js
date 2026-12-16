// History replay: ask `factory impact` about a changed file at each commit's
// parent and compare its list with what the commit really changed.
//
// factory-core is a black box here: the harness runs `factory map build`,
// `factory map cochange` and `factory impact --json`, and reads nothing else.
// The impact contract is read tolerantly: exit 0, 3 (partial) and 4 (unknown)
// all carry JSON; `status`, `unknown` and `must_review` are used when present.

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from '../repo.js';
import { digest } from './gate.js';
import { CUTS, curve, hashOrder, mean, median, pairedDiff, recallTable, round, sha256, sortKeys } from './stats.js';

const DEFAULT_FACTORY = fileURLToPath(new URL('../../bin/factory.js', import.meta.url));
const BASELINES = ['same_folder', 'cochange_prior', 'imports_1hop', 'random'];
const FAR_DEPTH = 6;
const HISTORY = 1000; // commits of history for the co-change baseline, as `map cochange`
const MAX_COMMIT_FILES = 40;

// ---------- processes ----------
// Output is collected in memory, never in a shared file, so parallel jobs
// can't mix their outputs (the testers' v4 harness bug).
export function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => resolve({ code: -1, stdout: '', stderr: e.message }));
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
  });
}

export async function git(cwd, ...args) {
  const r = await run('git', args, cwd);
  if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim().split('\n').pop()}`);
  return r.stdout;
}

export const factoryRunner = (bin) => (cwd, ...args) => run(process.execPath, [bin || DEFAULT_FACTORY, ...args], cwd);

export async function addWorktree(repo, rev) {
  const wt = mkdtempSync(join(tmpdir(), 'factory-eval-'));
  // Parallel `worktree add` can race on git's lock files.
  for (let attempt = 0; ; attempt++) {
    const r = await run('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', '-f', wt, rev]);
    if (r.code === 0) return wt;
    if (attempt === 4) throw new Error(`git worktree add ${rev} failed: ${r.stderr.trim()}`);
    await new Promise((res) => setTimeout(res, 200 * (attempt + 1)));
  }
}
export async function removeWorktree(repo, wt) {
  await run('git', ['-C', repo, 'worktree', 'remove', '--force', wt]);
  rmSync(wt, { recursive: true, force: true });
}

// Copies the config into <worktree>/factory and deletes generated map files,
// so nothing built at another commit (a HEAD cochange.json) can leak in.
export function installConfig(wt, configDir, keepGenerated = false) {
  const dest = join(wt, 'factory');
  if (configDir) {
    rmSync(dest, { recursive: true, force: true });
    cpSync(configDir, dest, { recursive: true });
  }
  if (!existsSync(join(dest, 'sections.json'))) throw new Error('no factory/sections.json in the checkout: pass --config <dir>');
  if (keepGenerated) return;
  rmSync(join(dest, 'map/map.json'), { force: true });
  rmSync(join(dest, 'map/cochange.json'), { force: true });
}

// ---------- files ----------
const GENERATED = [
  /(^|\/)(dist|build|out|coverage|node_modules|\.yarn)\//,
  /\.generated\.|\.min\.[cm]?js$|\.snap$/,
  /(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json|Cargo\.lock|go\.sum|poetry\.lock|Gemfile\.lock|composer\.lock|uv\.lock)$/,
];
const isConfig = (f) => /^\.?factory\//.test(f);
// Never a seed, and not enough to select a commit: the factory's config,
// lock files, snapshots, build output. Generated files are still truth.
export const isEligible = (f) => !isConfig(f) && !GENERATED.some((r) => r.test(f));
export const TEST_PATH = /(^|\/)(__tests__|__mocks__|e2e|tests?|spec)\/|[._-](test|spec|e2e)\.[^./]+$|(^|\/)test_[^/]+\.py$|_test\.go$/;
const LABELS = [
  ['generated', { test: (f) => !isEligible(f) }],
  ['test', TEST_PATH],
  ['asset', /\.(png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|mp[34]|wav|pdf|zip)$/i],
  ['docs', /\.(md|mdx|rst|txt|adoc)$|(^|\/)(docs?|LICENSE[^/]*|CHANGELOG[^/]*)(\/|$)/i],
  ['config', /\.(json|jsonc|ya?ml|toml|ini|cfg|conf|lock|properties|xml|gradle)$|(^|\/)(\.[^/]+|Dockerfile[^/]*|Makefile|CODEOWNERS|go\.mod)$/],
];
const labelOf = (f) => LABELS.find(([, re]) => re.test(f))?.[0] || 'code';
// Languages read by today's scanners (README). Used only when an answer has
// no `status`, the contract before coverage reporting.
const READ_EXT = /\.(?:[cm]?jsx?|[cm]?tsx?|vue|svelte|prisma|sql)$/;

const treeFiles = async (repo, rev) => (await git(repo, 'ls-tree', '-r', '--name-only', '-z', rev)).split('\0').filter((f) => f && !isConfig(f));
const dirOf = (f) => (posix.dirname(f) === '.' ? '' : posix.dirname(f));

// ---------- the impact contract ----------
// Every string under `unknown` (values and keys, any depth) is a path the
// answer flagged. Over-collecting is harmless: a reason such as
// "no_extractor:go" never equals a repo path.
const strings = (v, out = new Set()) => {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, out.add(k));
  return out;
};
const fileOf = (c) => (typeof c === 'string' ? c : c?.file);
const fileList = (xs, target) => [...new Set((Array.isArray(xs) ? xs : []).map(fileOf).filter((f) => typeof f === 'string' && f !== target))];

export function parseImpact({ code, stdout, stderr }, target) {
  if (![0, 3, 4].includes(code)) return { ok: false, exit: code, error: (stdout || stderr || '').trim().split('\n')[0] || `exit ${code}` };
  let j;
  try {
    j = JSON.parse(stdout);
  } catch (err) {
    return { ok: false, exit: code, error: `impact printed invalid JSON (${err.message})` };
  }
  const status = typeof j.status === 'string' ? j.status : { 3: 'partial', 4: 'unknown' }[code] || null;
  const unknown = j.unknown === undefined ? new Set() : strings(j.unknown);
  return {
    ok: true,
    exit: code,
    status,
    hasStatus: typeof j.status === 'string',
    list: fileList(j.candidates, target),
    // Files the map links to the target (`impacted`), without the ranking's
    // same-folder and co-change pool; the list when an answer has no `impacted`.
    linked: new Set(j.impacted && typeof j.impacted === 'object' ? fileList(Object.values(j.impacted).flat(), target) : fileList(j.candidates, target)),
    mustReview: Array.isArray(j.must_review) ? fileList(j.must_review, target) : null,
    unknown,
    ranking: j.ranking && typeof j.ranking.status === 'string' ? j.ranking : null,
    abstain: status === 'unknown' || unknown.has(target),
  };
}
// Did the answer flag this file (abstaining on its target, or naming it)?
export const flagged = (a, file) => a.ok && (a.abstain || a.unknown.has(file));

// ---------- the frozen commit list ----------
const FORMATTING = /^(style|chore\(fmt\)|chore: (format|fmt|lint))|\b(oxfmt|prettier|reformat)\b/i;
// The testers' v4 rules, verbatim, for --legacy.
const LEGACY_CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const isLegacyCode = (f) => LEGACY_CODE.test(f) && !/(^|\/)(dist|build|out|coverage|node_modules|@types|\.yarn)\/|\.d\.ts$|\.generated\.|\.min\.js$|(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml)$/.test(f);

export const hashManifest = ({ sha256: _, ...rest }) => sha256(JSON.stringify(sortKeys(rest)));

export async function selectCommits(repo, { count, holdout, at = 'HEAD', legacy = false, config = null }) {
  const head = (await git(repo, 'rev-parse', at)).trim();
  const log = (await git(repo, 'log', '--no-merges', '-n3000', '--format=%H%x00%P%x00%ct%x00%s', head)).split('\n').filter(Boolean);
  const commits = [];
  const skipped = [];
  for (const line of log) {
    if (commits.length >= count) break;
    const [h, p, ct, subject] = line.split('\0');
    const skip = (why) => skipped.push({ h, why });
    if (!p) {
      skip('root commit');
      continue;
    }
    const ns = (await git(repo, 'diff-tree', '--no-commit-id', '-r', '--name-status', '-M', h)).split('\n').filter(Boolean).map((l) => l.split('\t'));
    if (ns.length > MAX_COMMIT_FILES) {
      skip(`too many files (${ns.length})`);
      continue;
    }
    const base = { h, parent: p.split(' ')[0], time: Number(ct), subject };
    let take;
    if (legacy) {
      const code = [...new Set(ns.flatMap((e) => e.slice(1)))].filter(isLegacyCode).sort();
      if (code.length < 2) continue;
      if (ns.filter((e) => e.slice(1).some(isLegacyCode)).every((e) => e[0] === 'R100')) {
        skip('rename-only (all code changes are R100)');
        continue;
      }
      take = { ...base, n_files: ns.length, code_files: code };
    } else {
      // A rename is its old path (it existed in the parent) and its new path.
      const files = new Map();
      for (const [st, a, b] of ns) {
        if (st[0] === 'R') files.set(a, 'D').set(b, 'A');
        else if (st[0] === 'C') files.set(b, 'A');
        else files.set(a, st[0]);
      }
      const all = [...files].filter(([f]) => !isConfig(f)).sort().map(([path, status]) => ({ path, status }));
      const eligible = all.filter((f) => isEligible(f.path));
      if (eligible.length < 2) {
        skip(eligible.length ? 'single file (other changes are lock files, build output or factory config)' : 'only lock files, build output or factory config');
        continue;
      }
      if (ns.filter((e) => e.slice(1).some(isEligible)).every((e) => e[0] === 'R100')) {
        skip('rename-only');
        continue;
      }
      if (eligible.filter((f) => f.status !== 'A').length < 2) {
        skip('fewer than 2 changed files existed in the parent');
        continue;
      }
      take = { ...base, files: all };
    }
    const paths = take.code_files || take.files.map((f) => f.path).filter(isEligible);
    if (!(await git(repo, 'diff', '-w', '--ignore-blank-lines', `${h}^`, h, '--', ...paths)).trim()) {
      skip(legacy ? 'whitespace-only code changes' : 'whitespace-only');
      continue;
    }
    if (FORMATTING.test(subject)) {
      skip('formatting commit (subject)');
      continue;
    }
    commits.push(take);
  }
  // Oldest first; the newest share is held out.
  commits.reverse().sort((a, b) => a.time - b.time);
  const nHold = legacy ? 0 : Math.min(commits.length, Math.ceil(commits.length * holdout));
  const m = {
    version: 1,
    mode: legacy ? 'legacy' : 'replay',
    head,
    config,
    select: legacy ? { legacy: true, count } : { count, max_files: MAX_COMMIT_FILES, languages: 'all', holdout },
    commits,
    split: { tune: commits.slice(0, commits.length - nHold).map((c) => c.h), holdout: commits.slice(commits.length - nHold).map((c) => c.h) },
    skipped,
  };
  return { ...m, sha256: hashManifest(m) };
}

// A manifest, or the testers' `selected.json`, read as a legacy manifest so
// their commit lists replay unchanged.
export function loadCorpus(path) {
  const j = readJson(path);
  if (!j) throw new Error(`cannot read ${path}`);
  if (Array.isArray(j.selected)) return { mode: 'legacy', commits: j.selected.map((s) => ({ h: s.h, code_files: s.codeFiles })), sha256: sha256(JSON.stringify(j.selected)) };
  if (!Array.isArray(j.commits) || !j.split) throw new Error(`${path} is not a corpus manifest`);
  if (j.sha256 !== hashManifest(j)) throw new Error(`${path} was edited after it was frozen (sha256 mismatch). Make a new one with "factory eval select".`);
  return j;
}

// ---------- baselines: trivial yardsticks on the same seeds ----------
const folderDistance = (a, b) => {
  const x = dirOf(a).split('/').filter(Boolean);
  const y = dirOf(b).split('/').filter(Boolean);
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return x.length + y.length - 2 * i;
};
// Nearest folder first: cut at k, the size-matched same-folder yardstick.
const sameFolder = (seed, files) =>
  files
    .filter((f) => f !== seed)
    .map((f) => [folderDistance(seed, f), f])
    .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
    .map((p) => p[1]);
// Files that changed with the seed in earlier commits (of at most 30 files).
const priorCochange = (seed, commits) => {
  const n = new Map();
  for (const c of commits) if (c.length <= 30 && c.includes(seed)) for (const f of c) if (f !== seed) n.set(f, (n.get(f) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((p) => p[0]);
};
// One-hop imports in any language, by text: files whose import-like line
// names the seed's module, then files the seed names by relative path.
async function oneHopImports(repo, rev, seed, fileSet) {
  const base = posix.basename(seed).replace(/\.[^.]+$/, '').replace(/\.(test|spec)$/, '');
  const stem = ['index', '__init__'].includes(base) || seed.endsWith('.go') ? posix.basename(dirOf(seed)) || base : base;
  const re = `(^|[^A-Za-z0-9_])(import|require|from|include|use|load)[^A-Za-z0-9_].*[^A-Za-z0-9_$]${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_$]|$)`;
  const grep = await run('git', ['-C', repo, 'grep', '-l', '-I', '-E', '-e', re, rev, '--'], repo);
  const importers = grep.stdout.split('\n').map((l) => l.slice(rev.length + 1)).filter((f) => fileSet.has(f) && f !== seed);
  importers.sort((a, b) => folderDistance(seed, a) - folderDistance(seed, b) || (a < b ? -1 : 1));
  const text = (await run('git', ['-C', repo, 'show', `${rev}:${seed}`], repo)).stdout.slice(0, 1e6);
  const imported = new Set();
  for (const [, spec] of text.matchAll(/['"](\.{1,2}\/[^'"\s]+)['"]/g)) {
    const p = posix.normalize(posix.join(dirOf(seed), spec));
    for (const f of [p, ...['.js', '.ts', '.tsx', '.jsx', '.mjs', '.py', '/index.js', '/index.ts'].map((e) => p + e)]) {
      if (fileSet.has(f) && f !== seed && !importers.includes(f)) imported.add(f);
    }
  }
  return [...importers, ...[...imported].sort()];
}

// ---------- replay ----------
const rankIn = (list, files) => {
  const pos = new Map(list.map((f, i) => [f, i + 1]));
  return files.map((f) => pos.get(f) ?? null);
};
async function pool(items, jobs, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker));
  return out;
}

export async function replay(repo, manifest, o) {
  const legacy = manifest.mode === 'legacy';
  if (o.legacy !== legacy) throw new Error(legacy ? 'this is a legacy corpus: add --legacy' : '--legacy needs a corpus made with "factory eval select --legacy" (or the testers\' selected.json)');
  const commits = legacy || o.split === 'all' ? manifest.commits : manifest.commits.filter((c) => manifest.split[o.split].includes(c.h));
  await run('git', ['-C', repo, 'worktree', 'prune'], repo);
  const factory = factoryRunner(o.factory);
  const t0 = Date.now();
  const timings = [];
  const per = await pool(commits, o.jobs, async (c, i) => {
    const t = Date.now();
    const r = await (legacy ? legacyCommit : replayCommit)(repo, c, o, factory);
    timings[i] = { commit: c.h, ms: Date.now() - t };
    console.log(`${i + 1}/${commits.length} ${c.h.slice(0, 9)} ${r.instances.length} quer${r.instances.length === 1 ? 'y' : 'ies'}${r.error ? ' ERROR ' + r.error : ''}`);
    return r;
  });
  const instances = per.flatMap((r) => r.instances);
  const results = {
    kind: legacy ? 'legacy' : 'replay',
    version: 1,
    corpus_sha256: manifest.sha256,
    settings: legacy ? { depths: [2, 3] } : { depth: o.depth, far_depth: FAR_DEPTH, seeds: o.seeds, seed: o.seed, split: o.split },
    errors: per.filter((r) => r.error).map((r) => ({ commit: r.commit, error: r.error })),
    summary: legacy ? legacySummary(instances) : summarize(instances, o.seed),
    instances,
  };
  results.integrity = digest(results);
  return { results, run: { total_ms: Date.now() - t0, jobs: o.jobs, commits: timings } };
}

async function replayCommit(repo, c, o, factory) {
  const wt = await addWorktree(repo, c.parent);
  const out = { commit: c.h, instances: [] };
  try {
    installConfig(wt, o.config);
    const b = await factory(wt, 'map', 'build');
    if (b.code !== 0) return { ...out, error: `map build failed: ${b.stdout.trim().split('\n').pop()}` };
    // History up to the parent only: the commit itself is never in it.
    await factory(wt, 'map', 'cochange');
    const cochangePath = join(wt, 'factory/map/cochange.json');
    const cochange = existsSync(cochangePath) ? readFileSync(cochangePath, 'utf8') : null;
    const files = await treeFiles(repo, c.parent);
    const fileSet = new Set(files);
    const changed = c.files.map((f) => f.path).filter((f) => fileSet.has(f));
    const seeds = hashOrder(changed.filter(isEligible), `${o.seed}\0${c.h}`).slice(0, o.seeds).sort();
    const history = (await git(repo, 'log', `-n${HISTORY}`, '--no-merges', '--name-only', '--pretty=format:@@commit', c.parent))
      .split('@@commit')
      .map((x) => [...new Set(x.split('\n').map((f) => f.trim()).filter(Boolean))]);
    const needChild = [];
    for (const seed of seeds) {
      const truth = changed.filter((f) => f !== seed);
      const a = parseImpact(await factory(wt, 'impact', seed, '--json', '--depth', String(o.depth)), seed);
      const list = a.ok ? a.list : [];
      const lists = {
        tool: list,
        same_folder: sameFolder(seed, files),
        cochange_prior: priorCochange(seed, history),
        imports_1hop: await oneHopImports(repo, c.parent, seed, fileSet),
        random: hashOrder(files.filter((f) => f !== seed), `${o.seed}\0${seed}`),
      };
      if (a.ok && a.mustReview) lists.must_review = a.mustReview;
      // A learned order whose training commit is not behind the parent has
      // seen this commit: flagged, and the gate fails the run.
      const learned = a.ok && a.ranking?.status === 'calibrated';
      const leak = learned && (await run('git', ['-C', repo, 'merge-base', '--is-ancestor', String(a.ranking.trained_at_commit), c.parent], repo)).code !== 0;
      const inst = {
        commit: c.h,
        seed,
        repo_files: files.length,
        status: a.ok ? a.status : 'error',
        exit: a.exit,
        abstain: a.ok && a.abstain,
        ranking: a.ok && a.ranking ? { status: a.ranking.status, ...(learned ? { trained_at_commit: a.ranking.trained_at_commit } : { reason: a.ranking.reason }), ...(leak ? { leak } : {}) } : null,
        ...(a.ok ? {} : { error: a.error }),
        truth: truth.map((file) => ({ file, label: labelOf(file) })),
        ranks: Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, rankIn(l, truth)])),
        sizes: { tool: list.length, cochange_prior: lists.cochange_prior.length, imports_1hop: lists.imports_1hop.length, ...(lists.must_review ? { must_review: lists.must_review.length } : {}) },
      };
      // Each miss of the full list gets one cause (see causesAt).
      const misses = inst.truth.filter((_, i) => inst.ranks.tool[i] === null);
      if (misses.length) {
        const far = a.ok && !a.abstain ? parseImpact(await factory(wt, 'impact', seed, '--json', '--depth', String(FAR_DEPTH)), seed) : null;
        const farSet = new Set(far?.ok ? far.list : []);
        for (const t of misses) {
          t.silent = a.ok && !flagged(a, t.file); // an error is loud, not silent
          let unread = !a.ok || a.abstain;
          if (!unread && a.hasStatus) {
            const p = parseImpact(await factory(wt, 'impact', t.file, '--json', '--depth', '1'), t.file);
            unread = !p.ok || p.abstain;
          } else if (!unread) unread = !READ_EXT.test(t.file) || !READ_EXT.test(seed);
          t.cause = unread ? 'unread' : farSet.has(t.file) ? 'too-far' : 'unexplained';
          if (t.cause === 'unexplained') needChild.push({ seed, t });
        }
      }
      out.instances.push(inst);
    }
    // The child's map, with the parent's history: did the commit itself
    // create the missing link?
    if (needChild.length) {
      await git(wt, 'checkout', '-q', '-f', '--detach', c.h);
      installConfig(wt, o.config);
      if (cochange !== null) writeFileSync(cochangePath, cochange);
      if ((await factory(wt, 'map', 'build')).code === 0) {
        for (const seed of [...new Set(needChild.map((x) => x.seed))]) {
          const a = parseImpact(await factory(wt, 'impact', seed, '--json', '--depth', String(FAR_DEPTH)), seed);
          for (const x of needChild) if (x.seed === seed && a.ok && a.list.includes(x.t.file)) x.t.cause = 'added-by-commit';
        }
      }
    }
    return out;
  } finally {
    await removeWorktree(repo, wt);
  }
}

// Misses at cut-off k, one cause each: ranked-out (in the list, below k), or
// the full-list cause: unread (the map can't read the file or the seed),
// too-far (only reached at FAR_DEPTH), added-by-commit (a path only in the
// child's map), unexplained (a blind spot, or a tangled commit).
function causesAt(instances, k) {
  const c = { misses: 0, unread: 0, 'ranked-out': 0, 'too-far': 0, 'added-by-commit': 0, unexplained: 0 };
  for (const inst of instances) {
    inst.truth.forEach((t, i) => {
      const r = inst.ranks.tool[i];
      if (r !== null && r <= k) return;
      c.misses++;
      c[r !== null ? 'ranked-out' : t.cause]++;
    });
  }
  return c;
}

const countBy = (xs) => Object.fromEntries([...new Set(xs)].sort().map((x) => [x, xs.filter((y) => y === x).length]));

function summarize(instances, seed) {
  const truth = instances.flatMap((i) => i.truth.map((t, j) => ({ ...t, rank: i.ranks.tool[j] })));
  const missed = truth.filter((t) => t.rank === null);
  const s = {
    instances: instances.length,
    commits: new Set(instances.map((i) => i.commit)).size,
    errors: instances.filter((i) => i.status === 'error').length,
    truth_files: truth.length,
    list_size: { mean: round(mean(instances.map((i) => i.sizes.tool)), 1), median: median(instances.map((i) => i.sizes.tool)) },
    repo_files_mean: round(mean(instances.map((i) => i.repo_files)), 1),
    tool: recallTable(instances, 'tool', seed),
    baselines: Object.fromEntries(BASELINES.map((b) => [b, recallTable(instances, b, seed, CUTS.slice(0, -1))])),
    curve: Object.fromEntries(['tool', ...BASELINES].map((l) => [l, curve(instances, l)])),
    lift: {},
    miss_causes: { at10: causesAt(instances, 10), at20: causesAt(instances, 20), full: causesAt(instances, Infinity) },
    // Silent: a miss whose answer named neither the seed nor the file as
    // unknown. Abstaining answers are counted apart, never as hits.
    silent: {
      misses: missed.length,
      silent: missed.filter((t) => t.silent).length,
      silent_miss_rate: round(missed.filter((t) => t.silent).length / (truth.length || 1)),
      unread_misses: missed.filter((t) => t.cause === 'unread').length,
      unread_silent: missed.filter((t) => t.cause === 'unread' && t.silent).length,
      abstained_queries: instances.filter((i) => i.abstain).length,
    },
    // How each query was ranked; leaked: a learned order trained on this
    // commit or later.
    ranking: {
      ...countBy(instances.map((i) => i.ranking?.status || 'none')),
      leaked: instances.filter((i) => i.ranking?.leak).length,
    },
    by_label: {},
  };
  const mr = instances.filter((i) => i.ranks.must_review);
  if (mr.length) s.must_review = recallTable(mr, 'must_review', seed, ['full']).full;
  for (const cut of ['at10', 'at20']) {
    const best = BASELINES.reduce((x, b) => (s.baselines[b][cut].micro.value > s.baselines[x][cut].micro.value ? b : x));
    s.lift[cut] = { over: best, ...pairedDiff(instances, 'tool', best, cut, seed) };
  }
  for (const l of [...new Set(truth.map((t) => t.label))].sort()) {
    const ts = truth.filter((t) => t.label === l);
    s.by_label[l] = { truth: ts.length, at10: round(ts.filter((t) => t.rank !== null && t.rank <= 10).length / ts.length), at20: round(ts.filter((t) => t.rank !== null && t.rank <= 20).length / ts.length), full: round(ts.filter((t) => t.rank !== null).length / ts.length) };
  }
  return s;
}

// ---------- the testers' v4 method (--legacy) ----------
// Seed: the alphabetically first JS/TS file of the commit that existed in the
// parent; truth: the other such files. Config copied as is, no history
// rebuild, depths 2 and 3; same-folder yardstick: code files directly in the
// seed's folder.
async function legacyCommit(repo, c, o, factory) {
  const parent = (await git(repo, 'rev-parse', `${c.h}^`)).trim();
  const wt = await addWorktree(repo, parent);
  try {
    installConfig(wt, o.config, true);
    await factory(wt, 'map', 'build');
    const files = await treeFiles(repo, parent);
    const fileSet = new Set(files);
    const [seed, ...truth] = c.code_files.filter((f) => fileSet.has(f)).sort();
    const inst = { commit: c.h, seed: seed || null, truth, lists: {} };
    if (seed && truth.length) {
      for (const d of [2, 3]) {
        const a = parseImpact(await factory(wt, 'impact', seed, '--json', '--depth', String(d)), seed);
        inst.lists[`d${d}`] = a.ok ? { size: a.list.length, ranks: rankIn(a.list, truth) } : { error: a.error };
      }
      const folder = files.filter((f) => f !== seed && dirOf(f) === dirOf(seed) && LEGACY_CODE.test(f));
      inst.same_folder = { size: folder.length, hits: folder.filter((f) => truth.includes(f)).length };
    }
    return { commit: c.h, instances: [inst] };
  } finally {
    await removeWorktree(repo, wt);
  }
}

// The testers' aggregates (analyze-cands.js, dir-baseline.js), same names.
function legacySummary(instances) {
  const scored = instances.filter((r) => r.truth.length && r.lists.d2 && !r.lists.d2.error);
  const rate = (xs, v) => round(xs.filter((x) => x === v).length / (xs.length || 1));
  const res = { commits: instances.length, scored: scored.length };
  for (const d of [2, 3]) {
    for (const [name, n] of [['all', Infinity], ['top10', 10], ['top20', 20]]) {
      const rec = [];
      const prec = [];
      const sizes = [];
      const ranks = [];
      for (const r of scored) {
        const l = r.lists[`d${d}`];
        if (l.error) continue;
        const hits = l.ranks.filter((x) => x !== null && x <= n);
        const size = Math.min(n, l.size);
        rec.push(hits.length / r.truth.length);
        sizes.push(size);
        if (size) prec.push(hits.length / size);
        ranks.push(...hits);
      }
      const actual = scored.reduce((s, r) => s + r.truth.length, 0);
      res[`d${d}_${name}`] = {
        recallMedian: round(median(rec)),
        recallMean: round(mean(rec)),
        pooledRecall: round(ranks.length / actual),
        caught: ranks.length,
        actual,
        precisionMedian: round(median(prec)),
        precisionMean: round(mean(prec)),
        recall0: rate(rec, 0),
        recall1: rate(rec, 1),
        avgSize: round(mean(sizes), 2),
        medianRankTrueHits: median(ranks),
      };
    }
  }
  const sf = instances.filter((r) => r.same_folder);
  const rec = sf.map((r) => r.same_folder.hits / r.truth.length);
  const caught = sf.reduce((s, r) => s + r.same_folder.hits, 0);
  const actual = sf.reduce((s, r) => s + r.truth.length, 0);
  res.same_folder = {
    recallMedian: round(median(rec)),
    recallMean: round(mean(rec)),
    pooledRecall: round(caught / (actual || 1)),
    caught,
    actual,
    precisionMean: round(mean(sf.filter((r) => r.same_folder.size).map((r) => r.same_folder.hits / r.same_folder.size))),
    recall0: rate(rec, 0),
    avgSize: round(mean(sf.map((r) => r.same_folder.size)), 2),
  };
  return res;
}

export function formatReplay(r) {
  const f = (x) => (x === null || x === undefined ? '-' : x.toFixed(3));
  const s = r.summary;
  const L = [];
  if (r.kind === 'legacy') {
    L.push(`Legacy (testers' v4 method): ${s.scored} of ${s.commits} commits scored.`);
    L.push('| Depth | List | Recall med | Recall mean | Pooled | Prec med | Prec mean | R=0 | R=1 | Avg size | Median rank of hits |', '|---|---|---|---|---|---|---|---|---|---|---|');
    for (const d of [2, 3]) {
      for (const n of ['all', 'top10', 'top20']) {
        const k = s[`d${d}_${n}`];
        L.push(`| ${d} | ${n} | ${f(k.recallMedian)} | ${f(k.recallMean)} | ${f(k.pooledRecall)} (${k.caught}/${k.actual}) | ${f(k.precisionMedian)} | ${f(k.precisionMean)} | ${Math.round(k.recall0 * 100)}% | ${Math.round(k.recall1 * 100)}% | ${k.avgSize} | ${k.medianRankTrueHits ?? '-'} |`);
      }
    }
    const b = s.same_folder;
    L.push(`Same-folder yardstick: recall med ${f(b.recallMedian)} mean ${f(b.recallMean)} pooled ${f(b.pooledRecall)} (${b.caught}/${b.actual}), prec mean ${f(b.precisionMean)}, avg size ${b.avgSize}`);
    return L.join('\n');
  }
  const ci = (m) => `${f(m.value)} [${f(m.ci[0])}, ${f(m.ci[1])}]`;
  const cuts = ['at5', 'at10', 'at20', 'at50', 'budget1pct', 'budget5pct', 'full'];
  L.push(`Replay: ${s.instances} queries on ${s.commits} commits (split ${r.settings.split}), ${s.truth_files} true files, ${s.errors} error(s).`);
  L.push(`List size: mean ${s.list_size.mean}, median ${s.list_size.median}; repo files: mean ${s.repo_files_mean}.`, '');
  L.push('Micro recall, 95% CI (bootstrap over commits):', '| List | @5 | @10 | @20 | @50 | 1% of files | 5% of files | full |', '|---|---|---|---|---|---|---|---|');
  for (const [name, t] of [['factory impact', s.tool], ...BASELINES.map((b) => [b, s.baselines[b]])]) L.push(`| ${name} | ${cuts.map((c) => (t[c] ? ci(t[c].micro) : '-')).join(' | ')} |`);
  L.push('');
  for (const [cut, l] of Object.entries(s.lift)) L.push(`Lift ${cut} over the best baseline (${l.over}): ${ci(l)}`);
  for (const [cut, c] of Object.entries(s.miss_causes)) L.push(`Misses ${cut}: ${c.misses} = unread ${c.unread}, ranked-out ${c['ranked-out']}, too-far ${c['too-far']}, added-by-commit ${c['added-by-commit']}, unexplained ${c.unexplained}`);
  const v = s.silent;
  if (s.ranking.leaked) L.push(`LEAK: ${s.ranking.leaked} quer${s.ranking.leaked === 1 ? 'y was' : 'ies were'} ranked by a model trained on the commit or later; "eval gate" fails this run.`);
  const ranked = Object.entries(s.ranking).filter(([k]) => k !== 'leaked');
  if (ranked.length) L.push(`Ranking: ${ranked.map(([k, v]) => `${k} ${v}`).join(', ')}.`);
  L.push(`Silent misses: ${v.silent} of ${s.truth_files} true files (rate ${f(v.silent_miss_rate)}); unread misses ${v.unread_misses}, silent ${v.unread_silent}; abstained queries ${v.abstained_queries}.`);
  return L.join('\n');
}
