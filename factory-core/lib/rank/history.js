// Git history as the ranker sees it: one time-ordered pass of `git log`, and
// a sliding window of the WINDOW commits before the one being scored. Raw
// pair counts (no ratio filter), churn, last change and authors per file.
// Author emails stay in memory; nothing about them is written.

import { execFileSync } from 'node:child_process';

export const WINDOW = 1000; // as `map cochange`
export const MAX_FILES = 30; // bigger commits are bulk edits: they count as churn, never as pairs

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });

export const isShallow = (root) => git(root, 'rev-parse', '--is-shallow-repository').trim() === 'true';
export const isAncestor = (root, rev) => {
  try {
    git(root, 'merge-base', '--is-ancestor', rev, 'HEAD');
    return true;
  } catch {
    return false;
  }
};
export const commitsSince = (root, rev) => Number(git(root, 'rev-list', '--count', `${rev}..HEAD`).trim());
export const headCommit = (root) => git(root, 'rev-parse', 'HEAD').trim();

// The newest n non-merge commits, oldest first: { h, t, author, files }.
export function readHistory(root, n) {
  return git(root, '-c', 'core.quotepath=off', 'log', '--no-merges', `-n${n}`, '--name-only', '--format=%x01%H%x00%at%x00%ae')
    .split('\x01')
    .slice(1)
    .map((block) => {
      const [head, ...files] = block.split('\n');
      const [h, t, author] = head.split('\0');
      return { h, t: Number(t), author, files: [...new Set(files.filter(Boolean))].sort() };
    })
    .reverse();
}

// Counts over the commits in the window. Commits leave oldest first, so the
// last change of a file still in the window is always the newest one added.
export function historyWindow() {
  const count = new Map();
  const last = new Map();
  const authors = new Map();
  const pairs = new Map();
  const bump = (m, k, d) => {
    const v = (m.get(k) || 0) + d;
    if (v) m.set(k, v);
    else m.delete(k);
  };
  const inner = (m, k) => m.get(k) || m.set(k, new Map()).get(k);
  const step = (c, d) => {
    for (const f of c.files) {
      bump(count, f, d);
      if (d > 0) last.set(f, c.t);
      else if (!count.has(f)) last.delete(f);
      bump(inner(authors, f), c.author, d);
      if (c.files.length > MAX_FILES) continue;
      for (const o of c.files) if (o !== f) bump(inner(pairs, f), o, d);
    }
  };
  const empty = new Map();
  return {
    add: (c) => step(c, 1),
    remove: (c) => step(c, -1),
    count: (f) => count.get(f) || 0,
    last: (f) => last.get(f),
    pairs: (f) => pairs.get(f) || empty,
    authors: (f) => authors.get(f) || empty,
  };
}
