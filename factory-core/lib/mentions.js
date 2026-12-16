// The text fallback for code the map could not read: which of those files
// MENTION a target by name. These are search hits, not links. They are kept in
// their own list and never merged into the ranked candidates.

import { spawnSync } from 'node:child_process';
import { join, posix } from 'node:path';
import { isGitRepo } from './repo.js';
import { readText } from './map/coverage.js';

const INDEX_NAMES = new Set(['index', 'main', 'mod', 'init', '__init__', 'lib', 'app', 'route', 'routes', 'page']);

// Words a file written in another language would use to reach a target.
export function mentionTerms(target) {
  const terms = new Set();
  const m = /^(route|env|table|event|key|consumer):(.*)$/.exec(target);
  if (m) {
    const [, kind, rest] = m;
    if (kind === 'route') {
      const lit = [];
      for (const seg of rest.split('/').filter(Boolean)) {
        if (seg.startsWith(':') || seg === '*') break;
        lit.push(seg);
      }
      if (lit.length) terms.add('/' + lit.join('/'));
    } else if (kind === 'key') {
      terms.add(rest.slice(rest.indexOf(':') + 1));
    } else if (kind !== 'consumer') {
      terms.add(rest);
    }
  } else {
    const base = posix.basename(target);
    const stem = base.replace(/\..*$/, '');
    if (INDEX_NAMES.has(stem.toLowerCase())) {
      const dir = posix.basename(posix.dirname(target));
      if (dir && dir !== '.') terms.add(dir);
    } else {
      terms.add(stem);
    }
  }
  return [...terms].filter((t) => t.length >= 3).sort();
}

// Stricter words for a file target, used on files outside the scope and
// allow-listed ones, where a bare "history" or "api" would match everywhere:
// the last two parts of its path (src/api/history.js -> api/history,
// api.history; an index file also by its folder). A top-level file is
// searched by its whole name.
export function pathTerms(file) {
  const segs = file.replace(/\.[^./]*$/, '').split('/');
  if (segs.length === 1) return [file];
  const pairs = [segs.slice(-2)];
  if (INDEX_NAMES.has(segs.at(-1).toLowerCase()) && segs.length > 2) pairs.push(segs.slice(-3, -1));
  return [...new Set(pairs.flatMap((p) => [p.join('/'), p.join('.')]))].sort();
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Returns [{ file, hit, line }] sorted, one entry per file line. Byte limits only.
// A path term "api/history" also matches the path built in pieces on one line,
// File.join(ROOT, 'src', 'api', 'history.js'): git grep finds lines with the
// last part as a word, the pattern keeps those with both parts quoted in order.
export function findMentions(root, terms, files) {
  if (!terms.length || !files.length) return [];
  const pairs = terms.filter((t) => /^[^/]+\/[^/]+$/.test(t)).map((t) => t.split('/'));
  const pieces = pairs.map(([a, b]) => `['"]${escape(a)}['"]\\s*,\\s*['"]${escape(b)}(?:\\.[\\w.]+)?['"]`);
  const re = new RegExp([`(?<![A-Za-z0-9_])(?:${terms.map(escape).join('|')})(?![A-Za-z0-9_])`, ...pieces].join('|'));
  const hitOf = (text) => re.exec(text)?.[0];
  const words = [...new Set([...terms, ...pairs.map((p) => p[1])])];
  const out = [];
  if (isGitRepo(root)) {
    for (let i = 0; i < files.length; i += 200) {
      const chunk = files.slice(i, i + 200);
      const r = spawnSync(
        'git',
        ['grep', '-n', '-z', '-I', '-F', '-w', '--untracked', '--no-color', ...words.flatMap((t) => ['-e', t]), '--', ...chunk.map((f) => `:(literal)${f}`)],
        { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
      );
      if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed: ${(r.stderr || '').trim()}`);
      for (const line of r.stdout.split('\n')) {
        if (!line) continue;
        const [file, n, ...rest] = line.split('\0');
        const hit = hitOf(rest.join('\0'));
        if (hit) out.push({ file, hit, line: Number(n) });
      }
    }
  } else {
    for (const f of files) {
      readText(join(root, f))?.split('\n').forEach((l, i) => {
        const hit = hitOf(l);
        if (hit) out.push({ file: f, hit, line: i + 1 });
      });
    }
  }
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}
