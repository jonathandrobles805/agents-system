// Files that keep changing together in git history, even when no import,
// route or table links them. Kept in its own file (factory/map/cochange.json)
// because it depends on history, not on the code: it is rebuilt on a schedule
// (e.g. weekly), not checked on every pull request.

import { execFileSync } from 'node:child_process';
import { configPath, isGitRepo, readJson } from '../repo.js';

export const COCHANGE_DEFAULTS = {
  commits: 1000, // how far back to look
  max_files_per_commit: 30, // bigger commits are bulk edits, not real coupling
  min_together: 3, // changed together at least this many times
  min_ratio: 0.5, // ...in at least half the commits that touched the rarer file
};

export function buildCochange(root, mapNodes) {
  if (!isGitRepo(root)) throw new Error('"map cochange" reads git history, and this folder is not a git repository.');
  const s = { ...COCHANGE_DEFAULTS, ...(readJson(configPath(root, 'map', 'settings.json'))?.cochange || {}) };
  const log = execFileSync(
    'git',
    ['log', `-n${s.commits}`, '--no-merges', '--name-only', '--pretty=format:@@commit'],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  // Every commit counts toward each file's total, whatever its size, so a
  // file changed alone many times gets an honest (low) ratio. Pairs only come
  // from commits small enough to mean real coupling.
  const all = log
    .split('@@commit')
    .map((c) => {
      const raw = [...new Set(c.split('\n').map((x) => x.trim()).filter(Boolean))];
      return { size: raw.length, files: raw.filter((f) => mapNodes[f]?.kind === 'file') };
    })
    .filter((c) => c.files.length > 0);

  const solo = new Map();
  const pair = new Map();
  for (const { size, files: fs } of all) {
    for (const f of fs) solo.set(f, (solo.get(f) || 0) + 1);
    if (fs.length < 2 || size > s.max_files_per_commit) continue;
    fs.sort();
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        const k = `${fs[i]}\0${fs[j]}`;
        pair.set(k, (pair.get(k) || 0) + 1);
      }
    }
  }
  const pairs = [];
  for (const [k, n] of pair) {
    if (n < s.min_together) continue;
    const [a, b] = k.split('\0');
    const ratio = n / Math.min(solo.get(a), solo.get(b));
    if (ratio < s.min_ratio) continue;
    pairs.push({ a, b, together: n, ratio: Math.round(ratio * 100) / 100 });
  }
  pairs.sort((x, y) => y.together - x.together || (x.a + x.b < y.a + y.b ? -1 : 1));
  return { version: 1, settings: s, pairs };
}

export function readCochange(root) {
  return readJson(configPath(root, 'map', 'cochange.json'));
}
