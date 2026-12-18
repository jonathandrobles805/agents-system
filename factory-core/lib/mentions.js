// The text fallback for code the map could not read: which of those files
// MENTION a target by name. These are search hits, not links. They are kept in
// their own list and never merged into the ranked candidates.

import { spawnSync } from 'node:child_process';
import { join, posix } from 'node:path';
import { CONFIG_DIR, isGitRepo } from './repo.js';
import { readText } from './map/coverage.js';

const INDEX_NAMES = new Set(['index', 'main', 'mod', 'init', '__init__', 'lib', 'app', 'route', 'routes', 'page']);

// Words a file written in another language would use to reach a target.
export function mentionTerms(target) {
  const terms = new Set();
  const m = /^(route|page|env|table|event|key|consumer):(.*)$/.exec(target);
  if (m) {
    const [, kind, rest] = m;
    if (kind === 'route' || kind === 'page') {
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

export const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// git grep -F for any of the words: [{ file, line, text }]. With a long list
// the tracked tree is searched once and filtered (a spawn per 200 paths would
// cost more); without git each file is read.
// The map's own outputs (factory/map/*.json) name every file: never search them.
const OWN = `${CONFIG_DIR}/map/`;

function grepLines(root, words, all, flags = []) {
  const files = all.filter((f) => !f.startsWith(OWN));
  const out = [];
  if (!isGitRepo(root)) {
    for (const f of files) {
      readText(join(root, f))?.split('\n').forEach((text, i) => {
        if (words.some((w) => text.includes(w))) out.push({ file: f, line: i + 1, text });
      });
    }
    return out;
  }
  const run = (paths) => {
    const r = spawnSync(
      'git',
      ['grep', '-n', '-z', '-I', '-F', '--no-color', ...flags, ...words.flatMap((t) => ['-e', t]), '--', ...paths],
      { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 },
    );
    if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed: ${(r.stderr || '').trim()}`);
    for (const l of r.stdout.split('\n')) {
      if (!l) continue;
      const [file, n, ...rest] = l.split('\0');
      out.push({ file, line: Number(n), text: rest.join('\0') });
    }
  };
  if (files.length <= 2000) {
    for (let i = 0; i < files.length; i += 200) run(files.slice(i, i + 200).map((f) => `:(literal)${f}`));
    return out;
  }
  run([`:(exclude)${OWN}`]);
  const keep = new Set(files);
  return out.filter((h) => keep.has(h.file));
}

const byFileLine = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);

// Returns [{ file, hit, line }] sorted, one entry per file line. Byte limits only.
// A path term "api/history" also matches the path built in pieces on one line,
// File.join(ROOT, 'src', 'api', 'history.js'): git grep finds lines with the
// last part as a word, the pattern keeps those with both parts quoted in order.
export function findMentions(root, terms, files) {
  if (!terms.length || !files.length) return [];
  const pairs = terms.filter((t) => /^[^/]+\/[^/]+$/.test(t)).map((t) => t.split('/'));
  const pieces = pairs.map(([a, b]) => `['"]${escape(a)}['"]\\s*,\\s*['"]${escape(b)}(?:\\.[\\w.]+)?['"]`);
  const re = new RegExp([`(?<![A-Za-z0-9_])(?:${terms.map(escape).join('|')})(?![A-Za-z0-9_])`, ...pieces].join('|'));
  const words = [...new Set([...terms, ...pairs.map((p) => p[1])])];
  const out = [];
  for (const { file, line, text } of grepLines(root, words, files, ['-w', '--untracked'])) {
    const hit = re.exec(text)?.[0];
    if (hit) out.push({ file, hit, line });
  }
  return out.sort(byFileLine);
}

// ---------- the safety net: references by path ----------
// The map links what its extractors know; code also loads code in ways no
// extractor knows (a loader, a script, a config entry, a bundler feature). As
// code search backs precise navigation (Sourcegraph's search-based fallback),
// every code file is searched for string literals that name a target file by
// path or module name. Cheap fixed strings find the lines (every such literal
// holds the file's stem after a quote, a slash or a dot); each literal is then
// resolved like an import: relative to its file, to the root and to likely
// bases (package folders, src/), through aliases, tsconfig paths and workspace
// package names, as a Python dotted name, or joined from consecutive quoted
// pieces. Comments and test names are skipped.

// The quoted strings on one line, up to a comment.
function lineLiterals(text) {
  if (/^\s*(?:\*|\/\*|<!--|--\s)/.test(text)) return [];
  const out = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      out.push({ value: text.slice(i + 1, j), start: i, end: j + 1 });
      i = j;
    } else if ((c === '/' && text[i + 1] === '/') || (c === '#' && !/^\s*#\s*(?:include|import)\b/.test(text))) {
      if (i === 0 || /\s/.test(text[i - 1])) break;
    }
  }
  return out;
}
const TEST_NAME = /(?:^|[^\w$.])(?:it|test|describe|context|suite|bench|xit|fit|[ts]\.Run)(?:\.\w+)*\s*\(\s*$/;

// [{ file, target, hit, line }] sorted. `resolve` is the map's import resolver;
// `bases` the folders a bare path may start from ('' is the root; a bare word
// such as 'useQuery' is a name, not a path, so it needs a '/'); `roots`
// those a '/' path may start from (the root and package folders). In `bare`
// files (configs, shell, Makefiles) unquoted words count too; in `strict` ones
// (configs) a path must name the file itself: `jest src/api` names a folder.
export function findPathReferences(root, targets, files, { resolve, bases, roots, bare = new Set(), strict = new Set() }) {
  const stemOf = (t) => {
    const segs = t.split('/');
    const stem = segs.at(-1).replace(/\..*$/, '');
    return INDEX_NAMES.has(stem.toLowerCase()) && segs.length > 1 ? [stem, segs.at(-2)] : [stem];
  };
  const modOf = (f) => f.replace(/(?:\/__init__)?\.pyi?$/, '');
  const wanted = targets.map((t) => ({ t, stems: stemOf(t), py: /\.pyi?$/.test(t), mod: modOf(t) }));
  const words = [...new Set(wanted.flatMap(({ stems, py }) => stems.flatMap((s) => [`/${s}`, `'${s}`, `"${s}`, `\`${s}`, ...(py ? [`.${s}'`, `.${s}"`, `.${s}:`, `.${s}.`] : [])])))];
  // Every tail of every Python module path (a/b/c -> c, b/c, a/b/c): a dotted
  // name is a module when some file ends with it.
  const pyMods = new Set([...files, ...targets].filter((f) => /\.pyi?$/.test(f)).flatMap((f) => modOf(f).split('/').map((_, i, a) => a.slice(i).join('/'))));
  if (!words.length || !files.length) return [];
  const under = (t, b) => !b || t.startsWith(b + '/');
  // A base holds both files: a path in a package's script or test starts from
  // that package or the root, never from a sibling package.
  const names = (from, tok, w) => {
    const own = (b) => under(w.t, b) && under(from, b);
    // Jest's <rootDir> is the config's folder; ${workspaceFolder} and
    // $PROJECT_DIR$ a root, tried as a base.
    const p = tok.replace(/^<rootDir>(?=\/)/, '.').replace(/^(?:.*\}|\$PROJECT_DIR\$?)\/?/, '').replace(/(.)[?#].*$/, '$1');
    if (!p || !w.stems.some((s) => p.includes(s))) return false;
    // "pkg.mod.Attr" names pkg.mod: the longest prefix that is a module wins
    // ("pkg.mod:attr" names pkg.mod itself).
    if (w.py && /^\w+(?:\.\w+)+(?::[\w.]+)?$/.test(p)) {
      const parts = p.split(':')[0].split('.');
      for (let k = parts.length; k >= (p.includes(':') ? parts.length : 2); k--) {
        const m = parts.slice(0, k).join('/');
        if (!pyMods.has(m)) continue;
        if (w.mod === m || w.mod.endsWith('/' + m)) return true;
        break;
      }
    }
    if (strict.has(from) && !posix.basename(p).startsWith(w.stems[0])) return false;
    const at = (b) => (b ? `${b}/_` : '_');
    const tries = p.startsWith('.') ? [[from, p]]
      : p.startsWith('/') ? roots.filter(own).map((b) => [at(b), '.' + p])
        : [[from, p], ...(p.includes('/') ? bases.filter(own).map((b) => [at(b), './' + p]) : [])];
    return tries.some(([f, spec]) => resolve(f, spec).includes(w.t));
  };
  const out = [];
  // `python -m pkg.mod` names a module with no quote after it.
  const bareWords = [...new Set([...words, ...wanted.filter((w) => w.py).flatMap((w) => w.stems.map((s) => `.${s}`))])];
  const lines = [...grepLines(root, words, files.filter((f) => !bare.has(f))), ...grepLines(root, bareWords, files.filter((f) => bare.has(f)))];
  for (const { file, line, text } of lines) {
    // A test call sits right before its name: only the last few characters
    // matter, which keeps a line with thousands of strings linear.
    const lits = lineLiterals(text).filter((l) => !TEST_NAME.test(text.slice(Math.max(0, l.start - 80), l.start)));
    // Consecutive quoted pieces joined: File.join(ROOT, 'src', 'api', 'x.js').
    const values = lits.map((l) => l.value);
    if (bare.has(file)) values.push(...text.replace(/(^|\s)#.*$/, '').split(/[\s=]+/).map((w) => w.replace(/^[[('"`]+|[\]),;:'"`]+$/g, '')));
    for (let i = 0, j; i < lits.length; i = j) {
      for (j = i + 1; j < lits.length && /^\s*,\s*$/.test(text.slice(lits[j - 1].end, lits[j].start)); j++);
      if (j - i > 1) values.push(lits.slice(i, j).map((l) => l.value).join('/'));
    }
    for (const w of wanted) {
      if (w.t === file) continue;
      const hit = values.flatMap((v) => v.split(/[\s=]+/)).find((tok) => names(file, tok, w));
      if (hit) out.push({ file, target: w.t, hit, line });
    }
  }
  return out.sort(byFileLine);
}
