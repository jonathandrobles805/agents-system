// Go: imports and package-level definitions, read with tree-sitter-go (optional add-on).
//
// An import names a package (a directory); a file importing it is linked to the
// files of that package that define the names it uses (`pkg.Name`), not to all
// of them. Files of one package see each other without imports, so a file is
// also linked to the sibling files defining the package-level names it uses.
//
// Resolution follows the go command: the longest module path wins among the
// modules in use (the file's own module, the go.work `use` list, local
// `replace` targets, and `require`d modules, which are outside the repository
// even under the main module's path: gitea.dev/actionslib in module gitea.dev);
// a directory inside a nested module is not part of the outer one; otherwise
// `vendor/` when vendor/modules.txt proves it; anything else is outside the
// repository (standard library, third-party).

import { posix } from 'node:path';
import { globToRegex } from '../../../glob.js';
import { lineIndex } from '../../source.js';
import { detectFiles, grammar, lineOf, parseAll } from '../tree-sitter.js';

export const g = await grammar('tree-sitter-go', import.meta.url);
// The tree gives imports, declarations, and what to blank out (comments,
// strings, the package clause and import block, and the names of interface
// methods, methods and struct fields: no name in them is a use);
// names used are then read from the remaining text (capturing every
// identifier through the query costs more than parsing).
const query = g?.query(`
(package_clause (package_identifier) @package)
(import_spec) @import
(source_file (function_declaration name: (identifier) @def))
(source_file (type_declaration [(type_spec name: (type_identifier) @def) (type_alias name: (type_identifier) @def)]))
(source_file (var_declaration [(var_spec name: (identifier) @def) (var_spec_list (var_spec name: (identifier) @def))]))
(source_file (const_declaration (const_spec name: (identifier) @def)))
[(comment) (interpreted_string_literal) (raw_string_literal) (rune_literal) (package_clause) (import_declaration)] @blank
[(method_elem name: (field_identifier) @blank) (method_declaration name: (field_identifier) @blank) (field_declaration name: (field_identifier) @blank)]
`);
// A name not after a dot, and not a struct key, label or new variable (`x:`, `x :=`).
const NAME = /(?<![.\w])[A-Za-z_]\w*(?!\w|\s*:)/g;
const SELECTOR = /(?<![.\w])([A-Za-z_]\w*)\.([A-Za-z_]\w*)/g;

const goFiles = (ctx) => ctx.files.filter((f) => f.endsWith('.go'));
const isTestFile = (f) => f.endsWith('_test.go');
const dirOf = (f) => (f.includes('/') ? posix.dirname(f) : '');
const under = (dir, f) => !dir || f === dir || f.startsWith(dir + '/');
const inRepo = (dir, rel) => {
  const p = posix.join(dir || '.', rel);
  return p === '.' ? '' : p.startsWith('../') ? null : p;
};
// The names an import is likely used under: its alias, or the last path element (`/v2` skipped).
const aliasesOf = (imp) => {
  if (imp.alias) return [imp.alias];
  const parts = imp.path.split('/');
  const last = /^v\d+$/.test(parts.at(-1)) && parts.length > 1 ? parts.at(-2) : parts.at(-1);
  return [...new Set([last, last.replace(/^go-|[.-]go$/g, '').replace(/\W/g, '')])];
};

export function extract(root, text) {
  const out = { package: null, imports: [], defs: new Set(), quals: new Map(), words: '', embeds: [], generates: [] };
  let blanked = '';
  let done = 0;
  for (const { name, node } of query.captures(root)) {
    if (name === 'blank') {
      if (node.type === 'comment' && node.text.startsWith('//go:embed ')) {
        out.embeds.push({ patterns: [...node.text.slice(11).matchAll(/"([^"]*)"|`([^`]*)`|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]), line: lineOf(node) });
      }
      const run = node.type === 'comment' && /^\/\/go:generate\s+go\s+run\s+(?:-\S+\s+)*(\S+)/.exec(node.text);
      if (run) out.generates.push({ path: run[1], line: lineOf(node) });
      if (node.startIndex < done) continue; // inside one already blanked
      blanked += text.slice(done, node.startIndex) + text.slice(node.startIndex, node.endIndex).replace(/[^\n]/g, ' ');
      done = node.endIndex;
    } else if (name === 'package') out.package = node.text;
    else if (name === 'import') {
      const path = node.childForFieldName('path');
      out.imports.push({ path: path.text.slice(1, -1), alias: node.childForFieldName('name')?.text, line: lineOf(path) });
    } else if (node.text !== '_') out.defs.add(node.text); // `var _ = x` names nothing
  }
  blanked += text.slice(done);
  const lines = lineIndex(blanked);
  const aliases = new Set(out.imports.flatMap(aliasesOf));
  for (const m of blanked.matchAll(SELECTOR)) {
    if (!aliases.has(m[1])) continue;
    if (!out.quals.has(m[1])) out.quals.set(m[1], new Set());
    out.quals.get(m[1]).add(m[2]);
  }
  const words = new Map();
  for (const m of blanked.matchAll(NAME)) if (!out.defs.has(m[0]) && !words.has(m[0])) words.set(m[0], lines(m.index));
  // One string, not a Map: millions of small entries cost hundreds of MB on a large repository.
  out.words = [...words].map(([w, line]) => `${w} ${line}`).join('\n');
  return out;
}

// go.mod / go.work: module path, `use` directories, `require`d module paths and local `replace` targets.
function readModFile(text, dir) {
  const strip = text.replace(/\/\/.*$/gm, '');
  const block = (kw) => [...strip.matchAll(new RegExp(`^${kw}\\s*\\(([^)]*)\\)`, 'gm'))].flatMap((m) => m[1].split('\n'));
  const single = (kw) => [...strip.matchAll(new RegExp(`^${kw}\\s+([^(\\s].*)$`, 'gm'))].map((m) => m[1]);
  const lines = (kw) => [...block(kw), ...single(kw)].map((l) => l.trim()).filter(Boolean);
  const replace = [];
  for (const l of lines('replace')) {
    const m = /^(\S+)(?:\s+\S+)?\s*=>\s*(\.\.?\/\S*|\.\.?)$/.exec(l);
    const target = m && inRepo(dir, m[2]);
    if (target !== null && m) replace.push({ path: m[1], dir: target });
  }
  return {
    module: /^module\s+(\S+)/m.exec(strip)?.[1].replace(/"/g, ''),
    use: lines('use').map((u) => inRepo(dir, u.replace(/"/g, ''))).filter((u) => u !== null),
    require: lines('require').map((l) => l.split(/\s+/)[0]),
    replace,
  };
}

function project(ctx) {
  const mods = new Map(); // dir -> go.mod
  const works = new Map(); // dir -> go.work
  for (const f of ctx.files) {
    const name = posix.basename(f);
    if (name !== 'go.mod' && name !== 'go.work') continue;
    const text = ctx.read(f);
    if (text !== null) (name === 'go.mod' ? mods : works).set(dirOf(f), readModFile(text, dirOf(f)));
  }
  const memo = new Map();
  // The deepest go.mod / go.work directory holding a path, memoized by its directory.
  const deepest = (table, f) => {
    const key = `${table === mods}\0${f.endsWith('.go') ? dirOf(f) : f}`;
    if (!memo.has(key)) memo.set(key, [...table.keys()].filter((d) => under(d, f)).sort((a, b) => b.length - a.length)[0]);
    return memo.get(key);
  };
  const listed = new Set(ctx.files);
  const packages = new Map(); // dir -> non-test .go files
  for (const f of goFiles(ctx)) {
    if (isTestFile(f)) continue;
    if (!packages.has(dirOf(f))) packages.set(dirOf(f), []);
    packages.get(dirOf(f)).push(f);
  }
  const visibleMemo = new Map();
  // Module path -> directory, as the go command sees it from this module.
  const visible = (modDir) => {
    if (visibleMemo.has(modDir)) return visibleMemo.get(modDir);
    const out = new Map();
    const workDir = deepest(works, modDir);
    const work = workDir !== undefined && works.get(workDir);
    const dirs = work && work.use.includes(modDir) ? work.use : [modDir];
    for (const d of dirs) for (const r of mods.get(d)?.require || []) out.set(r, null);
    for (const d of dirs) if (mods.get(d)?.module) out.set(mods.get(d).module, d);
    for (const r of [...(mods.get(modDir)?.replace || []), ...((work && work.replace) || [])]) out.set(r.path, r.dir);
    visibleMemo.set(modDir, out);
    return out;
  };
  // -> { files } for an in-repo package, { missing } for a first-party path with no package, or null (outside).
  // A module directory of null is a required module from outside the repository.
  return function resolve(from, path) {
    const modDir = deepest(mods, from);
    if (modDir === undefined) return null;
    let best = null;
    for (const [mod, dir] of visible(modDir)) {
      if ((path === mod || path.startsWith(mod + '/')) && (!best || mod.length > best.mod.length)) best = { mod, dir };
    }
    if (best?.dir === null) return null;
    if (best) {
      const pkg = posix.join(best.dir || '.', path.slice(best.mod.length + 1) || '.').replace(/^\.$/, '');
      const files = packages.get(pkg) || [];
      const own = files.filter((f) => deepest(mods, f) === best.dir); // a nested module is not part of this one
      return own.length ? { files: own } : { missing: true };
    }
    if (listed.has(posix.join(modDir, 'vendor/modules.txt'))) {
      const files = packages.get(posix.join(modDir, 'vendor', path));
      if (files) return { files };
    }
    return null;
  };
}

export default {
  id: 'go',
  version: 3,
  detect: (ctx) => detectFiles(g, goFiles(ctx), '.go'),
  produce(ctx) {
    const resolve = project(ctx);
    const edges = [];
    const unresolved = [];
    const linked = new Set();
    // One link per pair of files: the first site that shows it.
    const link = (from, to, line, extra) => {
      if (to === from || linked.has(`${from}\0${to}`)) return;
      linked.add(`${from}\0${to}`);
      edges.push({ from, to, type: 'imports', at: `${from}:${line}`, confidence: extra ? 0.8 : 1, ...extra });
    };

    // Files of one package (folder + package clause) see each other's
    // package-level names; a test file sees the others, never the other way round.
    const { coverage, data } = parseAll(ctx, g, goFiles(ctx), extract);
    for (const list of Map.groupBy(data.keys(), dirOf).values()) {
      const definedBy = new Map(); // package clause + name -> files
      for (const t of list) {
        for (const name of data.get(t).defs) {
          const key = `${data.get(t).package}\0${name}`;
          definedBy.set(key, [...(definedBy.get(key) || []), t]);
        }
      }
      for (const f of list) {
        const d = data.get(f);
        for (const [name, line] of d.words.split('\n').map((w) => w.split(' '))) {
          for (const t of definedBy.get(`${d.package}\0${name}`) || []) if (isTestFile(f) || !isTestFile(t)) link(f, t, line, { basis: 'same-package' });
        }
        d.words = null; // no longer needed: free it
      }
    }

    for (const [f, d] of data) {
      for (const imp of d.imports) {
        const r = resolve(f, imp.path);
        if (!r) continue;
        if (r.missing) {
          unresolved.push({ from: f, kind: 'unresolved-import', at: `${f}:${imp.line}`, detail: imp.path });
          continue;
        }
        const name = imp.alias || data.get(r.files.find((t) => data.has(t)))?.package;
        const used = [...(d.quals.get(name) || [])];
        const definers = r.files.filter((t) => used.some((n) => data.get(t)?.defs.has(n)));
        // A name no read file defines may live in a file that could not be read;
        // blank and dot imports name nothing: then link those files, or the whole package.
        const allFound = used.length && used.every((n) => definers.some((t) => data.get(t).defs.has(n)));
        const targets = allFound ? definers : [...definers, ...r.files.filter((t) => !data.has(t))];
        for (const t of targets.length ? targets : r.files) link(f, t, imp.line);
      }
    }
    // //go:embed patterns, relative to the file's folder: a file, a glob, or a
    // folder (all its files). One that matches nothing fails the build.
    for (const [f, d] of data) {
      for (const { patterns, line } of d.embeds) {
        for (const pat of patterns) {
          const re = globToRegex(posix.join(dirOf(f), pat.replace(/^all:/, '')));
          const hits = ctx.files.filter((x) => x !== f && under(dirOf(f), x) && (re.test(x) || x.split('/').some((_, i, segs) => i && re.test(segs.slice(0, i).join('/')))));
          if (!hits.length) unresolved.push({ from: f, kind: 'unresolved-import', at: `${f}:${line}`, detail: pat });
          for (const t of hits) edges.push({ from: f, to: t, type: 'embeds', at: `${f}:${line}`, confidence: 1 });
        }
      }
    }
    // //go:generate go run <file.go | ./folder | package path>: the program it
    // runs. A local path is from the file's folder, else from the root (a
    // directive copied from a Makefile).
    for (const [f, d] of data) {
      for (const { path, line } of d.generates) {
        const pick = (p) => ctx.files.filter((x) => (path.endsWith('.go') ? x === p : dirOf(x) === p && x.endsWith('.go') && !isTestFile(x)));
        const local = path.startsWith('.') && [posix.join(dirOf(f), path), posix.normalize(path)].map(pick).find((l) => l.length);
        const r = path.startsWith('.') ? (local ? { files: local } : { missing: true }) : resolve(f, path.replace(/@.*$/, ''));
        if (r?.missing) unresolved.push({ from: f, kind: 'unresolved-import', at: `${f}:${line}`, detail: path });
        for (const t of r?.files || []) if (!isTestFile(t)) edges.push({ from: f, to: t, type: 'runs', at: `${f}:${line}`, confidence: 1 });
      }
    }
    return { edges, coverage, unresolved };
  },
};
