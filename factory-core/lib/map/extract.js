// What each scanner finds in one source file. Every finding carries the line it
// came from, so every link in the map can be checked by a person.

import { posix } from 'node:path';
import { stringLiterals, stringSpans } from './source.js';

// ---------- imports ----------
// Groups: 1 keyword, 2 the binding clause (empty when there is none), 4 the path.
const IMPORT_PATTERNS = [
  /\b(import)\s+(?:type\s+)?([\w*{}\s,$]*?)\s*from\s*(['"])([^'"]+)\3/g,
  /\b(import)\s*()(['"])([^'"]+)\3/g,
  /\b(export)\s+(?:type\s+)?([\w*{}\s,$]*?)\s*from\s*(['"])([^'"]+)\3/g,
  /\b(require)\s*\(\s*()(['"])([^'"]+)\3\s*,?\s*\)/g,
  /\b(import)\s*\(\s*()(['"])([^'"]+)\3\s*,?\s*\)/g,
  // A module worker or asset: new Worker(new URL('./w.js', import.meta.url)).
  /\bnew\s+(URL)\s*\(\s*()(['"])([^'"]+)\3\s*,\s*import\.meta\.url\s*,?\s*\)/g,
];
export const ID = '[A-Za-z_$][\\w$]*';

// The exported names one import or re-export statement uses, or null when it
// uses the whole module (`import 'x'`, `import()`, `export * from`, a bare
// require, a namespace passed around as a value).
function usedNames(code, kind, clause, at, end) {
  if (kind === 'require') {
    const d = /(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*$/.exec(code.slice(Math.max(0, at - 300), at));
    return d ? d[1].split(',').map((p) => p.split(':')[0].trim()).filter(Boolean) : null;
  }
  if (!clause) return null;
  const names = [];
  const braces = /\{([^}]*)\}/.exec(clause);
  for (const part of braces ? braces[1].split(',') : []) {
    const orig = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
    if (orig) names.push(orig);
  }
  const rest = clause.replace(/\{[^}]*\}/, '');
  if (kind === 'export') return braces ? names : null;
  if (new RegExp(`^\\s*${ID}\\s*(?:,|$)`).test(rest)) names.push('default');
  const ns = new RegExp(`\\*\\s*as\\s+(${ID})`).exec(rest)?.[1];
  if (ns) {
    // Knip's rule: `ns.x` uses x; any other use of ns uses everything.
    for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${ns.replace(/\$/g, '\\$')}(?![\\w$])(\\s*\\.\\s*(${ID}))?`, 'g'))) {
      if (m.index >= at && m.index < end) continue; // the import statement itself
      if (!m[2]) return null;
      names.push(m[2]);
    }
  }
  return names;
}

// Per imported path: one entry for the statements that name what they use
// (the names merged) and one for those that use the whole module (names null),
// each at its first line, so a whole-module use never hides a followed name.
// Import text inside a string (a code sample in a test) is no import.
export function findImports(code, lineOf) {
  const seen = new Map();
  let quoted = null;
  const own = requireAliases(code).map((a) => new RegExp(`(?<![\\w$.])(${a.replace(/\$/g, '\\$')})\\s*\\(\\s*()(['"])([^'"]+)\\3\\s*,?\\s*\\)`, 'g'));
  for (const re of [...IMPORT_PATTERNS, ...own]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code))) {
      if ((quoted ||= stringSpans(code))(m.index)) continue;
      const kind = own.includes(re) ? 'require' : m[1];
      const names = usedNames(code, kind, m[2].trim(), m.index, m.index + m[0].length);
      // A URL is relative to the file even without "./".
      const spec = kind === 'URL' && !/^(?:\.|\/|[a-z][\w+.-]*:)/i.test(m[4]) ? `./${m[4]}` : m[4];
      const key = `${spec}\0${!names}`;
      const prev = seen.get(key);
      if (!prev) seen.set(key, { spec, line: lineOf(m.index), offset: m.index, names });
      else if (names) prev.names.push(...names);
    }
  }
  return [...seen.values()].map((i) => ({ ...i, names: i.names && [...new Set(i.names)].sort() }));
}

// `const req = createRequire(import.meta.url)`: req('./x') is require('./x').
const requireAliases = (code) =>
  [...code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:module\s*\.\s*)?createRequire\s*\(/g)].map((m) => m[1]);

// import(x) / require(x) (or a createRequire alias) / new URL(x, import.meta.url)
// whose argument is not one whole quoted string (the only form findImports
// links): a computed path, a literal joined with +, a template.
export function findDynamicImports(code, lineOf) {
  const aliases = requireAliases(code).map((a) => `|(?<![\\w$.])${a.replace(/\$/g, '\\$')}`).join('');
  const lit = `\\s*(?:'[^'\\\\\\n]*'|"[^"\\\\\\n]*")\\s*`;
  const re = new RegExp(`(?:\\b(?:import|require)${aliases})\\s*\\((?!${lit},?\\s*\\))(?!\\s*\\))|\\bnew\\s+URL\\s*\\((?!${lit},)(?=(?:[^()]|\\([^()]*\\))*,\\s*import\\.meta\\.url\\s*,?\\s*\\))`, 'g');
  return [...code.matchAll(re)].map((m) => ({ offset: m.index, line: lineOf(m.index) }));
}

// Vite's import.meta.glob('./dir/*.js') (or an array of patterns, '!' to
// exclude): { patterns } when every pattern is a quoted literal, else { patterns: null }.
// webpack's require.context('./dir', recursive = true, /regex/) is the folder's
// files (all depths, or one), kept when `test` matches './' + their path in it.
export function findGlobImports(code, lineOf) {
  const contexts = [...code.matchAll(/\brequire\.context\s*\((?:\s*('[^'\n]*'|"[^"\n]*")\s*(?:,\s*(true|false)\s*)?(?:,\s*\/((?:\\.|[^/\n])+)\/([a-z]*)\s*)?(?=[,)]))?/g)].map((m) => ({
    patterns: m[1] ? [`${m[1].slice(1, -1)}/${m[2] === 'false' ? '*' : '**'}`] : null,
    dir: m[1]?.slice(1, -1),
    test: m[3] ? new RegExp(m[3], m[4].replace(/[gy]/g, '')) : null,
    offset: m.index,
    line: lineOf(m.index),
  }));
  return [...code.matchAll(/\bimport\.meta\.glob(?:Eager)?\s*\(\s*(\[[^\]]*\]|'[^'\n]*'|"[^"\n]*")?/g)].map((m) => {
    const whole = m[1] && !m[1].replace(/(['"])[^'"\n]*\1|[[\],\s]/g, '');
    return { patterns: whole ? stringLiterals(m[1]).map((l) => l.value) : null, offset: m.index, line: lineOf(m.index) };
  }).concat(contexts);
}

// `/// <reference path="x.d.ts" />` (TypeScript; relative to the file even
// without "./") and, in a Vue or Svelte file, `<script src="x">`, read from the
// text before comments are stripped.
// jest.mock('./db') / vi.mock / requireActual / importActual: the test depends
// on that module's shape, so it links like an import, as type 'mocks'.
export function findMockCalls(code, lineOf) {
  return [...code.matchAll(/\b(?:jest|vi)\.(?:mock|doMock|unmock|setMock|requireActual|requireMock|importActual|importMock)\(\s*(['"`])([^'"`\n]+)\1/g)]
    .map((m) => ({ spec: m[2], line: lineOf(m.index), offset: m.index, names: null, type: 'mocks' }));
}

export function findReferencePaths(raw, lineOf, sfc) {
  const ref = (m, spec) => ({ spec, line: lineOf(m.index), offset: m.index, names: null });
  return [
    ...[...raw.matchAll(/^[ \t]*\/\/\/[ \t]*<reference[ \t]+path[ \t]*=[ \t]*(['"])([^'"]+)\1/gm)].map((m) => ref(m, /^\.{0,2}\//.test(m[2]) ? m[2] : `./${m[2]}`)),
    ...(sfc ? [...raw.matchAll(/<script\b[^>]*?\ssrc[ \t]*=[ \t]*(['"])([^'"]+)\1/g)].map((m) => ref(m, m[2])) : []),
  ];
}

// ---------- import table (local name -> where it comes from) ----------
// `imported` is the exported name: 'default', '*' (namespace / CommonJS module)
// or a named export. Used to follow mounts and URL constants across files.
// Names from `import type` statements carry `type: true`: they never hold a
// value, but they name contracts (packs read them). Entries are frozen:
// packs share them with the core.
export function importTable(code) {
  const map = new Map();
  const put = (local, entry) => map.set(local, Object.freeze(entry));
  let m;
  const full = /\bimport\s+(?:(type)\s+)?(?!type\b)([^'";]*?)\s+from\s*(['"])([^'"]+)\3/g;
  while ((m = full.exec(code))) {
    const clause = m[2].trim();
    const spec = m[4];
    const set = (local, imported) => put(local, m[1] ? { spec, imported, type: true } : { spec, imported });
    const ns = /\*\s*as\s+([A-Za-z_$][\w$]*)/.exec(clause);
    if (ns) set(ns[1], '*');
    const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause);
    if (def) set(def[1], 'default');
    const named = /\{([^}]*)\}/.exec(clause);
    if (named) {
      for (const part of named[1].split(',')) {
        const p = part.trim().replace(/^type\s+/, '');
        if (!p) continue;
        const [orig, local] = p.split(/\s+as\s+/).map((x) => x.trim());
        set(local || orig, orig);
      }
    }
  }
  const req = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\s*\(\s*(['"])([^'"]+)\2\s*\)/g;
  while ((m = req.exec(code))) put(m[1], { spec: m[3], imported: '*' });
  const reqd = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\s*\(\s*(['"])([^'"]+)\2\s*\)/g;
  while ((m = reqd.exec(code))) {
    for (const part of m[1].split(',')) {
      const [orig, local] = part.split(':').map((x) => x.trim());
      if (orig) put(local || orig, { spec: m[3], imported: orig });
    }
  }
  return map;
}

// String constants a file declares: `export const ORDERS_URL = '/api/orders'`.
export function findStringConstants(code) {
  const out = new Map();
  const re = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[\w<>[\]| ]+)?=\s*(['"`])((?:\\.|(?!\2)[^\\\n$])*)\2\s*(?=[;,\n)]|$)/g;
  let m;
  while ((m = re.exec(code))) out.set(m[1], m[3]);
  return out;
}

// ---------- small parsing helpers (comments are already stripped) ----------
export function skipString(code, i) {
  const q = code[i];
  i++;
  while (i < code.length) {
    const c = code[i];
    if (c === '\\') i += 2;
    else if (c === q) return i + 1;
    else if (q === '`' && c === '$' && code[i + 1] === '{') i = matchBrace(code, i + 1) + 1;
    else i++;
  }
  return i;
}

function matchBrace(code, i) {
  let depth = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(code, i) - 1;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return code.length;
}

// The template literal starting at code[i] as a path: each `${}` hole is a
// :param, nested templates included; a hole that adds a query string
// (`${q ? `?${q}` : ''}`) ends the path. null when it never closes.
export function templateText(code, i) {
  let text = '';
  let query = false;
  for (let k = i + 1; k < code.length; k++) {
    const c = code[k];
    if (c === '`') return text;
    if (c === '$' && code[k + 1] === '{') {
      const close = matchBrace(code, k + 1);
      query ||= /[`'"]\?/.test(code.slice(k + 2, close));
      if (!query) text += ':param';
      k = close;
    } else if (!query) text += c === '\\' ? code[k++] + (code[k] ?? '') : c;
  }
  return null;
}

// Index of the ")" that closes the "(" at `i`.
export function matchParen(code, i) {
  let depth = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(code, i) - 1;
    } else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (--depth === 0) return i;
    }
  }
  return code.length;
}

// Top-level arguments between "(" at open and ")" at close (or the parts
// between another separator).
export function splitArgs(code, open, close, sep = ',') {
  const args = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open + 1; i < close; i++) {
    const c = code[i];
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(code, i) - 1;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === sep && depth === 0) {
      args.push({ text: code.slice(start, i).trim(), start });
      start = i + 1;
    }
  }
  const last = code.slice(start, close).trim();
  if (last) args.push({ text: last, start });
  return args;
}

// ---------- loaders: code run by a path built at runtime ----------
// new Worker(x), require(x) / import(x), new URL(x, import.meta.url), and
// child_process fork(x), spawn|execFile('node', [x]) and exec('node x'). x is
// folded from literals, templates, `+`, the file's own consts, __dirname,
// __filename, import.meta.{dirname,filename,url}, path.join/resolve/dirname,
// fileURLToPath, require.resolve and new URL(.., import.meta.url). A fold is a
// string (IN_REPO starts a path from the repository root), null when a piece
// is unknown, or false when it leaves the repository. A whole literal is left
// to findImports (a module) or to the impact safety net (a path relative to
// the working folder), and a data read (readFile(x)) is no loader.
const IN_REPO = '\0';
const PATH_MODULE = /^(?:node:)?path(?:\/posix)?$/;
const CP_MODULE = /^(?:node:)?child_process$/;
const CP_FNS = 'fork|spawn|spawnSync|execFile|execFileSync|exec|execSync';
const isQuoted = (t) => /^(['"])[^'"\n]*\1$/.test(t);
const isLiteral = (t) => isQuoted(t) || /^`[^`$]*`$/.test(t);

// A folded value as a path from the repository root, or null.
export function repoPath(v) {
  const n = posix.normalize(v);
  return n === IN_REPO ? '' : n.startsWith(`${IN_REPO}/`) ? n.slice(2) : null;
}

// The end of the expression starting at i: a `;` or `,` at depth 0, a closing
// bracket, or a line break that neither ends nor starts with an operator.
function exprEnd(code, i) {
  let depth = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"' || c === '`') i = skipString(code, i) - 1;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (--depth < 0) return i;
    } else if (depth === 0 && (c === ';' || c === ',')) return i;
    else if (depth === 0 && c === '\n' && !/[+(,=?:]\s*$/.test(code.slice(Math.max(0, i - 40), i)) && !/^\s*[+.?:]/.test(code.slice(i + 1, i + 40))) return i;
  }
  return i;
}

// name -> the expression of `const name = ...`; null when declared twice.
function constExprs(code) {
  const out = new Map();
  for (const m of code.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]*)?=(?![=>])/g)) {
    const start = m.index + m[0].length;
    out.set(m[1], out.has(m[1]) ? null : code.slice(start, exprEnd(code, start)));
  }
  return out;
}

export function pathFolder(code, file, imports, resolve, unknown = null) {
  const bound = (mod) => {
    const recv = new Set();
    const fns = new Map();
    for (const [local, i] of imports) if (mod.test(i.spec)) (i.imported === '*' || i.imported === 'default' ? recv.add(local) : fns.set(local, i.imported));
    return { recv, fns };
  };
  const path = bound(PATH_MODULE);
  path.recv.add('path');
  const dir = posix.dirname(file) === '.' ? IN_REPO : `${IN_REPO}/${posix.dirname(file)}`;
  let consts = null;
  const fold = (text, depth = 0) => {
    const e = text.trim().replace(/\s*\.\s*pathname$/, '');
    if (!e || depth > 8) return unknown;
    const plus = splitArgs(e, -1, e.length, '+');
    if (plus.length > 1) {
      const vals = plus.map((x) => fold(x.text, depth + 1));
      return vals.includes(null) ? null : vals.includes(false) ? false : vals.join('');
    }
    if (/^['"`]/.test(e) && skipString(e, 0) === e.length) {
      if (e[0] !== '`') return e.slice(1, -1).replace(/\\(.)/g, '$1');
      let out = '';
      for (let k = 1; k < e.length - 1; k++) {
        if (e[k] === '$' && e[k + 1] === '{') {
          const close = matchBrace(e, k + 1);
          const v = fold(e.slice(k + 2, close), depth + 1);
          if (typeof v !== 'string') return v;
          out += v;
          k = close;
        } else out += e[k] === '\\' ? e[++k] : e[k];
      }
      return out;
    }
    if (e[0] === '(' && matchParen(e, 0) === e.length - 1) return fold(e.slice(1, -1), depth + 1);
    if (/^[A-Za-z_$][\w$]*$/.test(e)) {
      consts ||= constExprs(code);
      if (consts.has(e)) return consts.get(e) === null ? unknown : fold(consts.get(e), depth + 1);
      return e === '__dirname' ? dir : e === '__filename' ? `${IN_REPO}/${file}` : unknown;
    }
    if (e === 'import.meta.dirname') return dir;
    if (e === 'import.meta.filename' || e === 'import.meta.url') return `${IN_REPO}/${file}`;
    const call = /^(new\s+)?([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/.exec(e);
    if (!call || matchParen(e, call[0].length - 1) !== e.length - 1) return unknown;
    const args = splitArgs(e, call[0].length - 1, e.length - 1).map((a) => a.text);
    const callee = call[2].replace(/\s+/g, '');
    if (call[1]) {
      if (callee !== 'URL' || args[1] !== 'import.meta.url') return unknown;
      const v = fold(args[0], depth + 1);
      return typeof v !== 'string' || v.startsWith(IN_REPO) ? v : v.startsWith('/') || /^[a-z][\w+.-]*:/i.test(v) ? false : posix.join(dir, v);
    }
    if (callee === 'require.resolve') {
      const v = fold(args[0], depth + 1);
      if (typeof v !== 'string' || v.startsWith(IN_REPO)) return v;
      const hits = resolve(v);
      return hits.length ? `${IN_REPO}/${hits[0]}` : v.startsWith('.') || hits.reason ? posix.join(dir, v) : false;
    }
    const dot = callee.lastIndexOf('.');
    const fn = dot < 0 ? path.fns.get(callee) || callee : callee.slice(dot + 1);
    if (fn === 'fileURLToPath') return args.length === 1 ? fold(args[0], depth + 1) : unknown;
    const ofPath = dot < 0 ? path.fns.has(callee) : path.recv.has(callee.slice(0, dot).replace(/\.posix$/, ''));
    if (!ofPath || !['join', 'resolve', 'dirname'].includes(fn) || !args.length) return unknown;
    const vals = args.map((a) => fold(a, depth + 1));
    if (vals.includes(null)) return unknown;
    if (vals.includes(false)) return false;
    if (fn === 'dirname') return vals[0] === IN_REPO ? false : posix.dirname(vals[0]);
    // resolve starts from its last absolute piece; with none, from the working folder.
    const from = fn === 'resolve' ? vals.findLastIndex((v) => v.startsWith(IN_REPO) || v.startsWith('/')) : 0;
    if (from < 0) return unknown;
    return vals[from].startsWith('/') ? false : posix.join(...vals.slice(from));
  };
  return fold;
}

// [{ offset, line, spec } | { offset, line, dynamic: true, pattern? }]: a spec
// is resolved like an import from the file. A pattern is the path from the
// root with each unknown piece as '*' (`../src/${n}/index.js` -> src/*/index.js),
// kept only when the call's static part names a folder or a file: `./${x}`,
// '*' or '*.js' could be any file.
const ANY = '\x01';
export function findLoaders(code, lineOf, { file, imports, resolve }) {
  const cp = [...imports].filter(([, i]) => CP_MODULE.test(i.spec));
  const recv = cp.filter(([, i]) => i.imported === '*' || i.imported === 'default').map(([l]) => l);
  const fns = new Map(cp.filter(([, i]) => new RegExp(`^(?:${CP_FNS})$`).test(i.imported)).map(([l, i]) => [l, i.imported]));
  const esc = (n) => n.replace(/\$/g, '\\$');
  const cpSite = [
    ...(fns.size ? [`(?<![\\w$.])(?:${[...fns.keys()].map(esc).join('|')})`] : []),
    ...(recv.length ? [`(?<![\\w$.])(?:${recv.map(esc).join('|')})\\s*\\.\\s*(?:${CP_FNS})`] : []),
  ];
  const re = new RegExp(`(?<w>\\bnew\\s+(?:Shared)?Worker)\\s*\\(|(?<m>(?<![\\w$.])(?:require|import))\\s*\\(|(?<u>\\bnew\\s+URL)\\s*\\(${cpSite.length ? `|(?<c>${cpSite.join('|')})\\s*\\(` : ''}`, 'g');
  const fold = pathFolder(code, file, imports, resolve);
  const loose = pathFolder(code, file, imports, resolve, ANY);
  const dir = posix.dirname(file);
  let quoted = null;
  const out = [];
  for (const m of code.matchAll(re)) {
    if ((quoted ||= stringSpans(code))(m.index)) continue;
    const open = m.index + m[0].length - 1;
    const close = matchParen(code, open);
    const args = splitArgs(code, open, close).map((a) => a.text);
    let text = args[0];
    let module = false;
    if (m.groups.m) {
      if (!text || isQuoted(text)) continue;
      module = true;
    } else if (m.groups.u) {
      if (args[1] !== 'import.meta.url' || isLiteral(text)) continue;
      text = code.slice(m.index, close + 1);
    } else if (m.groups.c) {
      const fn = fns.get(m.groups.c) || m.groups.c.replace(/^.*\./, '');
      if (/^(?:spawn|execFile)/.test(fn)) {
        if (!(args[0] === 'process.execPath' || fold(args[0]) === 'node')) continue;
        const list = args[1]?.startsWith('[') ? splitArgs(args[1], 0, matchParen(args[1], 0)).map((a) => a.text) : null;
        text = list ? list.find((x) => !/^-/.test(fold(x) || '')) : null;
        if (list && !text) continue;
      } else if (/^exec/.test(fn)) {
        const cmd = text && fold(text);
        if (cmd === null && /^[`'"]node\s/.test(text)) out.push({ offset: m.index, line: lineOf(m.index), dynamic: true });
        const script = typeof cmd === 'string' && /^node\s/.test(cmd) && cmd.split(/\s+/).slice(1).find((x) => !x.startsWith('-'));
        const r = script && !isLiteral(text) && site(m.index, script, false);
        if (r) out.push(r);
        continue;
      }
    }
    if (!text) {
      out.push({ offset: m.index, line: lineOf(m.index), dynamic: true });
      continue;
    }
    if (!module && isLiteral(text)) continue;
    const v = fold(text);
    if (v === false) continue;
    const r = site(m.index, v, module, text);
    if (r) out.push(r);
  }
  return out;

  function patternOf(text, module) {
    const v = loose(text);
    if (typeof v !== 'string' || !v.includes(ANY)) return undefined;
    const p = v.includes(IN_REPO) ? repoPath(v) : v.startsWith('.') ? repoPath(posix.join(IN_REPO, dir, v)) : v.startsWith(ANY) || !(module || v.startsWith('/')) ? posix.normalize(v) : null;
    if (!p) return undefined;
    // The folders it shares with the file come from where the file is, not from the call.
    const own = `${dir}/`.split('/');
    const segs = p.split('/');
    const rest = segs.slice(segs.findIndex((x, i) => x !== own[i])).join('/');
    const named = rest.slice(0, rest.indexOf(ANY)) || /[^\W_]/.test(rest.slice(rest.lastIndexOf(ANY) + 1).replace(/\.\w+$/, ''));
    return named ? p.replace(/\x01+/g, '*') : undefined;
  }

  function site(offset, v, module, text) {
    const line = lineOf(offset);
    if (v === null) return { offset, line, dynamic: true, pattern: patternOf(text, module) };
    if (v.includes(IN_REPO)) {
      const p = repoPath(v);
      if (p === null) return null;
      const rel = posix.relative(dir, p || '.');
      return { offset, line, spec: rel.startsWith('.') ? rel : `./${rel}` };
    }
    if (module) return { offset, line, spec: v };
    // A path relative to the working folder is not certain: unknown when it
    // names a file from the root, else outside (node_modules/x, a URL).
    if (v.startsWith('/') || /^[a-z][\w+.-]*:/i.test(v)) return null;
    return resolve(`./${posix.relative(dir, v)}`).length ? { offset, line, dynamic: true } : null;
  }
}

const IDENT = /[A-Za-z0-9_$]/;

// What a method chain is called on: for `api.use(x)` it is "api"; for
// `const api = Router().use(a).use(b)` it is "api"; for
// `export default Router().use('/api', api)` it is "<default>".
function chainReceiver(code, dot) {
  let i = dot - 1;
  let head = null;
  let calledHead = false;
  for (;;) {
    while (i >= 0 && /\s/.test(code[i])) i--;
    let called = false;
    if (code[i] === ')') {
      let depth = 0;
      for (; i >= 0; i--) {
        if (code[i] === ')') depth++;
        else if (code[i] === '(' && --depth === 0) break;
      }
      i--;
      while (i >= 0 && /\s/.test(code[i])) i--;
      called = true;
    }
    const end = i + 1;
    while (i >= 0 && IDENT.test(code[i])) i--;
    const name = code.slice(i + 1, end);
    if (!name) return { name: null, start: i + 1 };
    let j = i;
    while (j >= 0 && /\s/.test(code[j])) j--;
    if (code[j] === '.') {
      i = j - 1;
      head = name;
      calledHead = called;
      continue;
    }
    if (j >= 3 && code.slice(j - 2, j + 1) === 'new') j -= 3;
    head = name;
    calledHead = called || calledHead;
    if (!called && head && !calledHead) return { name: head, start: i + 1 };
    // Only a router factory makes the chain a new object: `request(app).get('/x')`
    // (supertest) is a test client, `page.context().request` is still `page`.
    if (!FACTORY_CALL.test(code.slice(i + 1, dot))) return { name: called ? null : head, start: i + 1 };
    // The chain starts with a call such as Router() or express(): the object is
    // whatever that expression is assigned to.
    const before = code.slice(Math.max(0, i - 200), i + 1);
    const assign = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]*)?=\s*(?:new\s+)?$/.exec(before);
    if (assign) return { name: assign[1], start: i + 1 };
    if (/export\s+default\s+(?:new\s+)?$/.test(before)) return { name: '<default>', start: i + 1 };
    if (/module\.exports\s*=\s*(?:new\s+)?$/.test(before)) return { name: '<default>', start: i + 1 };
    return { name: `<anon:${i + 1}>`, start: i + 1 };
  }
}

// ---------- routes ----------
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all'];
const ROUTER_FACTORY = '(?:express(?:\\s*\\.\\s*Router)?|Router|Hono|Koa|KoaRouter|Fastify|fastify|Elysia|createRouter|polka|restify\\.createServer|require\\s*\\(\\s*[\'"]express[\'"]\\s*\\)(?:\\s*\\.\\s*Router)?)';
const FACTORY_CALL = new RegExp(`^${ROUTER_FACTORY}\\s*\\(`);
const ROUTER_DECL = new RegExp(`\\b(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=]*)?=\\s*(?:new\\s+)?${ROUTER_FACTORY}\\s*(?:<[^>()]*>\\s*)?\\(`, 'g');
// `const api = new Hono().basePath('/api')` (or `= app.basePath(...)`): api is
// mounted at that path on whatever it was made from.
const BASE_PATH = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]*)?=\s*(?:new\s+)?([A-Za-z_$][\w$]*)\b[^;\n]*?\.\s*basePath\s*\(\s*(['"`])(\/[^'"`$]*)\3\s*\)/g;
const CLIENT_DECL = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]*)?=\s*(?:axios\s*\.\s*create|ky\s*\.\s*(?:create|extend)|new\s+HttpClient|ofetch\s*\.\s*create|wretch)\s*\(/g;
// Names that read as a server-side router when nothing else says what they are.
const ROUTER_NAME = /^(?:app|router|server|routes?)$|(?:Router|App|Routes|Server)$/;
const NEVER_ROUTER = /^(?:axios|fetch|http|https|client|request|superagent|ky|got|\$http|httpClient|apiClient|map|cache|headers|params|searchParams|store|storage|db|res|req|response|ctx|page|cy|window|document|url|router\.query)$/i;

export function findRouting(code, lineOf) {
  const declared = new Set();
  const clients = new Set();
  let m;
  ROUTER_DECL.lastIndex = 0;
  while ((m = ROUTER_DECL.exec(code))) declared.add(m[1]);
  CLIENT_DECL.lastIndex = 0;
  while ((m = CLIENT_DECL.exec(code))) clients.add(m[1]);
  const defs = [];
  const uses = [];
  const consumed = new Set(); // offsets of strings that define or mount, never calls
  for (const b of code.matchAll(BASE_PATH)) {
    declared.add(b[1]);
    uses.push({ recv: b[2], prefix: b[4], targets: [{ name: b[1] }], line: lineOf(b.index) });
    consumed.add(b.index + b[0].lastIndexOf(b[3] + b[4]));
  }
  const isRouter = (name) =>
    !!name && !clients.has(name) && (declared.has(name) || name.startsWith('<') || (ROUTER_NAME.test(name) && !NEVER_ROUTER.test(name)));

  // router.get('/x', ...)
  const direct = new RegExp(`\\.\\s*(${HTTP_METHODS.join('|')})\\s*\\(\\s*(['"\`])(/[^'"\`$]*|\\*)\\2`, 'g');
  while ((m = direct.exec(code))) {
    const recv = chainReceiver(code, m.index);
    if (!isRouter(recv.name)) continue;
    const strAt = m.index + m[0].lastIndexOf(m[2] + m[3]);
    consumed.add(strAt);
    defs.push({ recv: recv.name, method: m[1].toUpperCase(), path: m[3], line: lineOf(m.index) });
  }

  // router.route('/x').get(...).post(...)
  const chain = /\.\s*route\s*\(\s*(['"`])(\/[^'"`$]*)\1\s*\)/g;
  while ((m = chain.exec(code))) {
    const recv = chainReceiver(code, m.index);
    if (!isRouter(recv.name)) continue;
    consumed.add(m.index + m[0].indexOf(m[1]));
    let i = m.index + m[0].length;
    for (;;) {
      const next = /^\s*\.\s*([A-Za-z]+)\s*\(/.exec(code.slice(i, i + 200));
      if (!next || !HTTP_METHODS.includes(next[1].toLowerCase())) break;
      defs.push({ recv: recv.name, method: next[1].toUpperCase(), path: m[2], line: lineOf(i + next[0].indexOf(next[1])) });
      i = matchParen(code, i + next[0].length - 1) + 1;
    }
  }

  // x.use('/prefix', a, b), x.use(a) and Hono's x.route('/prefix', sub)
  const use = /\.\s*(use|route)\s*\(/g;
  while ((m = use.exec(code))) {
    const open = m.index + m[0].length - 1;
    const close = matchParen(code, open);
    const args = splitArgs(code, open, close);
    if (m[1] === 'route' ? args.length < 2 : !args.length) continue;
    const recv = chainReceiver(code, m.index);
    if (!isRouter(recv.name)) continue;
    let prefix = '';
    let rest = args;
    const first = /^(['"`])(\/[^'"`$]*)\1$/.exec(args[0].text);
    if (first) {
      prefix = first[2];
      rest = args.slice(1);
    } else if (/^['"`]/.test(args[0].text)) {
      continue; // a prefix built at runtime: unknown
    }
    const targets = [];
    for (const a of rest) {
      const t = a.text;
      let r;
      if ((r = /^require\s*\(\s*(['"])([^'"]+)\1\s*\)(?:\s*\.\s*([A-Za-z_$][\w$]*))?$/.exec(t))) targets.push({ spec: r[2] });
      else if ((r = /^([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)$/.exec(t))) targets.push({ ns: r[1], member: r[2] });
      else if ((r = /^([A-Za-z_$][\w$]*)$/.exec(t))) targets.push({ name: r[1] });
    }
    uses.push({ recv: recv.name, prefix, targets, line: lineOf(m.index) });
  }
  // A use() or route() prefix string is a mount, never a call; nor is a decorator's
  // route (NestJS `@Get('/x')`, `@Controller('v2/x')`).
  const useStr = /\.\s*(?:use|route)\s*\(\s*(['"`])\/[^'"`$]*\1|@(?:Get|Post|Put|Patch|Delete|All|Options|Head|Controller)\s*\(\s*(['"`])/g;
  while ((m = useStr.exec(code))) consumed.add(m.index + m[0].indexOf(m[1] || m[2]));

  return { defs, uses, consumed };
}

// Prefixes a router variable gets from mounts inside the same file:
// `const api = Router().use(tags); export default Router().use('/api', api)`
// gives api the local prefix "/api".
export function localPrefixes(uses, name, seen = new Set()) {
  if (seen.has(name)) return [''];
  seen.add(name);
  const out = [];
  for (const u of uses) {
    if (!u.targets.some((t) => t.name === name)) continue;
    for (const p of localPrefixes(uses, u.recv, new Set(seen))) out.push(joinPath(p, u.prefix));
  }
  return out.length ? [...new Set(out)] : [''];
}

export function joinPath(a, b) {
  const s = `${a || ''}/${b || ''}`.replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}

export function normalizeRoute(path) {
  if (path === '*' || path === '/*' || /\/\*$/.test(path) && path.replace(/\/\*$/, '') === '') return '/*';
  const segs = path.split('/').filter(Boolean).map((s) => (s.startsWith(':') || s === '*' || s.includes(':param') ? ':param' : s));
  return '/' + segs.join('/');
}

// ---------- URLs in code that may call a route ----------
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?$/;

// Turns a URL-looking value into { segs, literal } or null.
function urlShape(value) {
  if (value[0] !== '/' && !value.startsWith('http')) return null; // most strings: decided before any splitting
  let v = value.split('?')[0].split('#')[0];
  const abs = /^https?:\/\/([^/]+)/.exec(v);
  if (abs) {
    if (!LOCAL_HOST.test(abs[1])) return null; // another service, not ours
    v = v.slice(abs[0].length) || '/';
  }
  if (!v.startsWith('/')) return null;
  if (/\s/.test(v)) return null;
  if (/\.(?:css|png|jpe?g|svg|gif|ico|webp|woff2?|js|mjs|map|html?|json|txt|md|sqlite|db)$/i.test(v)) return null;
  const segs = v.split('/').filter(Boolean).map((s) => (s.includes(':param') || s.startsWith(':') || s === '*' ? ':param' : s));
  if (!segs.length) return null;
  if (!segs.every((s) => s === ':param' || /^[A-Za-z0-9_.~@-]+$/.test(s))) return null;
  if (!segs.some((s) => s !== ':param')) return null; // no literal evidence at all
  return { segs, path: '/' + segs.join('/') };
}

// Every string that could be a call to one of our routes. `resolveConst(name)`
// returns the string value of a constant visible in this file, or null.
// mode "exact": the string is the whole path. mode "suffix": something unknown
// comes before it (`base + '/x'`, `${server}/x`), so it matches route endings.
export function findUrlCandidates(code, lineOf, consumed, resolveConst) {
  const out = [];
  const bases = clientBases(code, resolveConst);
  const re = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1|`((?:\\.|[^\\`])*)`/g;
  let m;
  while ((m = re.exec(code))) {
    if (consumed.has(m.index)) continue;
    const end = m.index + m[0].length;
    let k = m.index - 1;
    while (k >= 0 && /\s/.test(code[k])) k--;
    const afterPlus = code[k] === '+';
    const client = bases.get(m.index);
    // A plain string is a URL only when it starts like one, follows a known
    // constant or is a based client's path: most strings (import paths, words) stop here.
    if (m[3] === undefined && !afterPlus && !client && m[2][0] !== '/' && !m[2].startsWith('http')) continue;
    let n = end;
    while (n < code.length && /\s/.test(code[n])) n++;
    const beforePlus = code[n] === '+';
    let mode = 'exact';
    let text;
    let hint = '';
    if (m[3] !== undefined) {
      const raw = m[3];
      const parts = raw.split(/\$\{([^}]*)\}/);
      // parts: [text, expr, text, expr, ...]
      let prefix = parts[0];
      let startIdx = 1;
      if (parts[0] === '' && parts.length > 1) {
        const head = parts[1].trim();
        const val = /^[A-Za-z_$][\w$]*$/.test(head) ? resolveConst(head) : null;
        if (val !== null && val !== undefined) prefix = val;
        else {
          mode = 'suffix';
          hint = head;
        }
        startIdx = 3;
        prefix += parts[2] ?? '';
      }
      text = prefix;
      for (let i = startIdx; i < parts.length; i += 2) text += ':param' + (parts[i + 1] ?? '');
      if (startIdx === 1) {
        text = parts[0];
        for (let i = 1; i < parts.length; i += 2) text += ':param' + (parts[i + 1] ?? '');
      }
    } else {
      text = m[2];
    }
    if (afterPlus) {
      // `X + '/path'`: use X when it is a known constant, otherwise unknown base.
      const before = /([A-Za-z_$][\w$]*)\s*\+\s*$/.exec(code.slice(Math.max(0, m.index - 80), m.index));
      const val = before ? resolveConst(before[1]) : null;
      if (val !== null && val !== undefined && !/[.)\]]\s*$/.test(code.slice(Math.max(0, m.index - 81), m.index - before[0].length + before[1].length))) text = val + text;
      else {
        mode = 'suffix';
        hint = (/([\w$.()]+)\s*\+\s*$/.exec(code.slice(Math.max(0, m.index - 120), m.index)) || [, ''])[1];
      }
    }
    if (beforePlus && text.endsWith('/')) text += ':param';
    let base;
    if (client && mode === 'exact' && !text.startsWith('http')) {
      const path = `/${text.replace(/^\//, '')}`;
      if (client.base !== undefined) text = client.base.replace(/\/$/, '') + path;
      else [text, mode, hint, base] = [path, 'suffix', client.computed, client.computed];
    }
    if (mode === 'suffix' && !text.startsWith('/')) continue;
    const shape = urlShape(text);
    if (!shape) continue;
    out.push({ ...shape, mode, hint, line: lineOf(m.index), ...(base ? { base } : {}) });
  }
  return out;
}

// HTTP clients made with a base URL (`axios.create({ baseURL })`, ky's
// `prefixUrl`, ofetch's `baseURL`): the offset of the first argument of each
// call through one -> { base } when the base is known, else { computed }.
const BASED_CLIENT = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]*)?=\s*(?:axios\s*\.\s*create|ky\s*\.\s*(?:create|extend)|ofetch\s*\.\s*create)\s*\(\s*\{/g;
function clientBases(code, resolveConst) {
  const at = new Map();
  if (!/\b(?:axios|ky|ofetch)\s*\.\s*(?:create|extend)\b/.test(code)) return at;
  for (const m of code.matchAll(BASED_CLIENT)) {
    const open = m.index + m[0].length - 1;
    const value = /\b(?:baseURL|baseUrl|prefixUrl)\s*:\s*([^,}\n]+)/.exec(code.slice(open, matchParen(code, open)))?.[1].trim();
    if (!value) continue;
    const lit = /^(['"`])([^'"`$]*)\1$/.exec(value)?.[2] ?? (/^[A-Za-z_$][\w$]*$/.test(value) ? resolveConst(value) : null);
    const client = typeof lit === 'string' ? { base: lit } : { computed: value };
    const call = new RegExp(`(?<![\\w$.])${m[1].replace(/\$/g, '\\$')}\\s*(?:\\.\\s*(?:get|post|put|patch|delete|head|options)\\s*)?(?:<[^>()]*>\\s*)?\\(\\s*`, 'g');
    for (const c of code.matchAll(call)) at.set(c.index + c[0].length, client);
  }
  return at;
}

// Bare uses of an imported URL constant: `url: ORDERS_URL`.
export function findConstantUses(code, lineOf, names) {
  const out = [];
  for (const [name, value] of names) {
    const shape = urlShape(value);
    if (!shape) continue;
    const re = new RegExp(`(?<![\\w$.{])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
    let m;
    while ((m = re.exec(code))) {
      const lineStart = code.lastIndexOf('\n', m.index) + 1;
      const lineText = code.slice(lineStart, code.indexOf('\n', m.index) === -1 ? undefined : code.indexOf('\n', m.index));
      if (/^\s*(?:import\b|export\s*\{|.*\brequire\s*\()/.test(lineText)) continue;
      if (code.slice(Math.max(0, m.index - 2), m.index) === '${') continue;
      const after = code.slice(m.index + name.length).match(/^\s*(\+)?/);
      const before = code.slice(Math.max(0, m.index - 3), m.index);
      if (after[1] || /\+\s*$/.test(before)) continue;
      out.push({ ...shape, mode: 'exact', line: lineOf(m.index) });
    }
  }
  return out;
}

// More candidates than this and a call is "unknown, check", never a guess.
export const MAX_TARGETS = 3;
// A Next.js catch-all ([...x]) as the last route segment: one or more segments.
export const REST = ':param*';

// The routes a URL calls: same shape, at least one literal segment equal at the
// same place, and a URL parameter only where the route has one (`url.holes`:
// anywhere, for a template a known client sends). Only the most specific routes
// win. A "suffix" URL is matched against route endings,
// never into a tRPC endpoint (procedures are called by name, not by URL).
// Every hit is returned: callers apply MAX_TARGETS and report the rest.
export function matchRoutes(routes, url) {
  let best = 0;
  let hits = [];
  const n = url.segs.length;
  // A base named as an origin adds no path: the URL is the whole path
  // (`${WEBAPP_URL}/apps/x` is /apps/:slug, not /settings/admin/apps/:category;
  // `${WEBAPP_URL}/login` is not /auth/login). `${location.pathname}/embed` stays open,
  // and so does a client's computed `baseURL`, which often holds a path (`API_URL` = .../api).
  const base = url.hint?.replace(/\([^()]*\)\s*$/, '').split(/[^\w$]+/).filter(Boolean).pop();
  const mode = url.mode === 'suffix' && !url.base && /(?:url|origin|host|domain)$/i.test(base || '') ? 'exact' : url.mode;
  for (const r of routes) {
    const rest = r.segs.at(-1) === REST;
    const rs = rest ? r.segs.slice(0, -1) : r.segs;
    if (rest ? mode !== 'exact' || n <= rs.length : mode === 'exact' ? rs.length !== n : rs.length < n) continue;
    const off = rest ? 0 : rs.length - n;
    if (off && rs.slice(0, off).includes('trpc')) continue;
    let score = 0;
    let ok = true;
    for (let i = 0; i < rs.length - off; i++) {
      const u = url.segs[i];
      const s = rs[i + off];
      if (u === ':param') {
        if (s !== ':param' && !url.holes) { ok = false; break; }
      } else if (s === ':param') {
        // a literal value in a parameter slot is fine
      } else if (s === u) score++;
      else { ok = false; break; }
    }
    if (!ok || score === 0) continue;
    if (score > best) {
      best = score;
      hits = [r];
    } else if (score === best) hits.push(r);
  }
  if (mode === 'suffix' && hits.length > 1 && url.hint) {
    // `AKAHU_SERVER + '/accounts'`: prefer the route whose leading part the
    // base's name mentions (route /akahu/accounts over /pluggyai/accounts).
    const words = url.hint.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
    const named = hits.filter((r) =>
      r.segs.slice(0, r.segs.length - n).some((seg) => seg !== ':param' && words.some((w) => norm(w) === norm(seg) || norm(w).includes(norm(seg)) && norm(seg).length > 3)),
    );
    if (named.length) hits = named;
  }
  return hits;
}

// Kept for compatibility: exact-shape match of two paths.
export function routeMatches(routePattern, urlPath) {
  const shape = urlShape(urlPath);
  if (!shape) return false;
  return matchRoutes([{ segs: normalizeRoute(routePattern).split('/').filter(Boolean) }], { ...shape, mode: 'exact' }).length > 0;
}

// ---------- environment variables ----------
const ENV = /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)|\bprocess\.env\[\s*(['"])([A-Za-z_][A-Za-z0-9_]*)\2\s*\]|\bimport\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g;

export function findEnv(code, lineOf) {
  const found = [];
  let m;
  ENV.lastIndex = 0;
  while ((m = ENV.exec(code))) found.push({ name: m[1] || m[3] || m[4], line: lineOf(m.index) });
  // const { A, B: b, C = 'x', ...rest } = process.env  (or import.meta.env)
  const destructure = /\{([^{}]*)\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g;
  while ((m = destructure.exec(code))) {
    for (const part of m[1].split(',')) {
      const key = part.trim().replace(/^\.\.\..*/, '').split(/[:=]/)[0].trim().replace(/^['"]|['"]$/g, '');
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) found.push({ name: key, line: lineOf(m.index) });
    }
  }
  return found;
}

// ---------- database tables ----------
// A model is its table: `@@map("space_members")` names the table, else the model's name.
export function findPrismaModels(schemaText, lineOf) {
  const found = [];
  for (const m of schemaText.matchAll(/^[ \t]*model\s+([A-Za-z_]\w*)\s*\{([\s\S]*?)^[ \t]*\}/gm)) {
    const mapped = /@@map\(\s*(?:name\s*:\s*)?"([^"]+)"/.exec(m[2])?.[1];
    found.push({ table: (mapped || m[1]).toLowerCase(), model: m[1].toLowerCase(), line: lineOf(m.index) });
  }
  return found;
}

const PRISMA_USE = /\b(?:prisma|db|tx)\.([a-z][A-Za-z0-9_]*)\.(?:findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|create|createMany|update|updateMany|upsert|delete|deleteMany|count|aggregate|groupBy)\b/g;
const SQL_TABLE = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE(?:\s+IF\s+(?:NOT\s+)?EXISTS)?)\s+["`]?([A-Za-z_][A-Za-z0-9_]*)/gi;
// A string counts as SQL only when it reads like a statement: keywords in
// capitals anywhere ("... SELECT id FROM users"), or any case when the string
// starts with the statement ("select * from users"). Plain sentences such as
// "delete from the list" or "update it" are not SQL.
const SQL_STATEMENT = [
  /\bSELECT\b[\s\S]*?\bFROM\s+["`]?[A-Za-z_]/,
  /\bINSERT\s+INTO\s+["`]?[A-Za-z_]/,
  /\bUPDATE\s+["`]?[A-Za-z_]\w*["`]?\s+SET\b/,
  /\bDELETE\s+FROM\s+["`]?[A-Za-z_]/,
  /\b(?:CREATE|ALTER|DROP)\s+TABLE\b/,
];
const SQL_START = /^\s*(?:select\b[\s\S]*?\bfrom|insert\s+into|update\s+\S+\s+set|delete\s+from|(?:create|alter|drop)\s+table)\s/i;
const NOT_TABLES = new Set([
  'the', 'a', 'an', 'and', 'or', 'it', 'this', 'that', 'yet', 'which', 'as', 'is', 'if', 'not', 'exists', 'null',
  'on', 'set', 'values', 'select', 'where', 'table', 'key', 'primary', 'references', 'default', 'unique', 'index',
  'cascade', 'constraint', 'foreign', 'check', 'only', 'all', 'distinct', 'using', 'with', 'returning', 'temp',
  'temporary', 'lateral', 'cross', 'inner', 'outer', 'left', 'right', 'natural', 'full', 'join', 'from', 'into',
  'update', 'delete', 'insert', 'create', 'alter', 'drop', 'when', 'then', 'else', 'end', 'case', 'by', 'order', 'group', 'of',
]);

// SQL comments become spaces, so line numbers stay right and no comment word
// is ever read as a table.
export function stripSqlComments(text) {
  const blank = (x) => x.replace(/[^\n]/g, ' ');
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/--[^\n]*/g, blank)
    // quoted values ('from elsewhere') are data, not table names
    .replace(/'(?:[^'\\\n]|''|\\.)*'/g, blank);
}
// Table-valued SQL functions and system catalogs that read like tables after FROM/JOIN.
const SQL_FUNCTIONS = /^(?:json_each|json_tree|jsonb_each|jsonb_array_elements|json_array_elements|generate_series|unnest|pragma_\w+|sqlite_master|sqlite_schema|sqlite_sequence|information_schema|pg_\w+|dual)$/;

export function looksLikeSql(text) {
  return SQL_START.test(text) || SQL_STATEMENT.some((re) => re.test(text));
}

// The tables a SQL text names: a word in table position, less the names the
// text makes for itself (WITH x AS (...), CREATE TEMP TABLE x). FROM inside a
// function's parentheses (extract(dow FROM x)) and IS DISTINCT FROM are not
// table position; inside a subquery's they are.
function sqlTables(text) {
  const sql = stripSqlComments(text);
  const own = new Set([...sql.matchAll(/(?:\bWITH(?:\s+RECURSIVE)?|,)\s*["`]?(\w+)["`]?\s+AS\s*(?:NOT\s+)?(?:MATERIALIZED\s*)?\(|\bCREATE\s+TEMP(?:ORARY)?\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?(\w+)/gi)].map((m) => (m[1] || m[2]).toLowerCase()));
  const found = [];
  const opens = []; // offsets of the "(" still open at the scan position
  let at = 0;
  for (const m of sql.matchAll(SQL_TABLE)) {
    for (; at < m.index; at++) {
      if (sql[at] === '(') opens.push(at);
      else if (sql[at] === ')') opens.pop();
    }
    const table = m[1].toLowerCase();
    const inner = opens.length ? sql.slice(opens.at(-1) + 1, m.index) : null;
    if (inner !== null && !/^\s*(?:SELECT|WITH)\b/i.test(inner)) continue;
    if (/\bDISTINCT\s+$/i.test(sql.slice(Math.max(0, m.index - 20), m.index))) continue;
    if (!NOT_TABLES.has(table) && !SQL_FUNCTIONS.test(table) && !own.has(table)) found.push({ table, index: m.index });
  }
  return found;
}

// A string is SQL only where code hands it to a database: a sql`` or
// Prisma.sql`` template, $queryRaw / $executeRaw, or a query-builder call
// (.query, .execute, .exec, .raw, .prepare, .unsafe). Elsewhere a SELECT may be
// another language (HogQL, a log line). In a migration folder every string counts.
const SQL_SINK = /(?:\bsql|\$(?:query|execute)Raw(?:Unsafe)?|\b(?:query|execute|exec|raw|prepare|unsafe)\s*(?:<[^<>()]*>)?\s*\()\s*$/;

// `prisma: true` marks a Prisma client call: its name is the model's, mapped to its table by the map.
export function findTableUses(code, lineOf, anySql = false) {
  const found = [];
  for (const m of code.matchAll(PRISMA_USE)) found.push({ table: m[1].toLowerCase(), prisma: true, line: lineOf(m.index) });
  for (const s of stringLiterals(code)) {
    if (!(anySql || SQL_SINK.test(code.slice(Math.max(0, s.offset - 40), s.offset))) || !looksLikeSql(s.value)) continue;
    for (const t of sqlTables(s.value)) found.push({ table: t.table, line: lineOf(s.offset) });
  }
  return found;
}

// Plain .sql files (migrations, queries).
export function findSqlTables(text, lineOf) {
  return sqlTables(text).map((t) => ({ table: t.table, line: lineOf(t.index) }));
}

// ---------- events ----------
// `send` and `add` are left out on purpose: Set.add('x') and res.send('ok')
// are far more common than message topics.
const EMIT = /\.(?:emit|publish|dispatch|produce|enqueue)\s*\(\s*(['"])([A-Za-z0-9_.:/-]+)\1/g;
const LISTEN = /\.(?:on|once|addListener|subscribe|consume|process|listen)\s*\(\s*(['"])([A-Za-z0-9_.:/-]+)\1/g;

export const DEFAULT_IGNORED_EVENTS = [
  'click', 'change', 'submit', 'input', 'keydown', 'keyup', 'focus', 'blur', 'load', 'error',
  'data', 'end', 'close', 'open', 'finish', 'ready', 'connection', 'message', 'resize', 'scroll',
  // Built-in Node.js, HTTP and browser-automation events, not app topics.
  'SIGINT', 'SIGTERM', 'SIGHUP', 'exit', 'beforeExit', 'uncaughtException', 'unhandledRejection',
  'spawn', 'timeout', 'listening', 'request', 'response', 'upgrade', 'drain', 'pipe', 'unpipe',
  'console', 'pageerror', 'requestfailed', 'requestfinished', 'framenavigated', 'dialog',
  // Stream events.
  'pause', 'resume', 'readable', 'prefinish', 'abort', 'aborted', 'cork', 'uncork',
];

export function findEvents(code, lineOf, ignored) {
  const out = { emits: [], listens: [] };
  for (const [re, bucket] of [[EMIT, out.emits], [LISTEN, out.listens]]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code))) {
      if (ignored.includes(m[2])) continue;
      // `.send('/path')` and `.add('/x')` are not topics.
      if (m[2].startsWith('/')) continue;
      bucket.push({ topic: m[2], line: lineOf(m.index) });
    }
  }
  return out;
}
