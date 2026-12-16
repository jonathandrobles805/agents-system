// Go: imports and package-level definitions, read with tree-sitter-go (optional add-on).
//
// An import names a package (a directory); a file importing it is linked to the
// files of that package that define the names it uses (`pkg.Name`), not to all
// of them. Files of one package see each other without imports, so a file is
// also linked to the sibling files defining the package-level names it uses.
//
// Resolution follows the go command: the longest module path wins among the
// modules in use (the file's own module, the go.work `use` list, local
// `replace` targets); a directory inside a nested module is not part of the
// outer one; otherwise `vendor/` when vendor/modules.txt proves it; anything
// else is outside the repository (standard library, third-party).

import { posix } from 'node:path';
import { detectFiles, grammar, lineOf, parseAll } from '../tree-sitter.js';

const g = await grammar('tree-sitter-go');
const query = g?.query(`
(package_clause (package_identifier) @package)
(import_spec name: (_)? @alias path: (_) @import)
(source_file (function_declaration name: (identifier) @def))
(source_file (type_declaration [(type_spec name: (type_identifier) @def) (type_alias name: (type_identifier) @def)]))
(source_file (var_declaration [(var_spec name: (identifier) @def) (var_spec_list (var_spec name: (identifier) @def))]))
(source_file (const_declaration (const_spec name: (identifier) @def)))
(selector_expression operand: (identifier) @qual field: (field_identifier) @sel)
(qualified_type package: (package_identifier) @qual name: (type_identifier) @sel)
(keyed_element key: (literal_element (identifier) @key))
(identifier) @ref
(type_identifier) @ref
`);

const goFiles = (ctx) => ctx.files.filter((f) => f.endsWith('.go'));
const isTestFile = (f) => f.endsWith('_test.go');
const dirOf = (f) => (f.includes('/') ? posix.dirname(f) : '');
const under = (dir, f) => !dir || f === dir || f.startsWith(dir + '/');
const inRepo = (dir, rel) => {
  const p = posix.join(dir || '.', rel);
  return p === '.' ? '' : p.startsWith('../') ? null : p;
};

function extract(root) {
  const out = { package: null, imports: [], defs: new Set(), quals: new Map(), refs: new Map() };
  const keys = new Set();
  for (const m of query.matches(root)) {
    const c = Object.fromEntries(m.captures.map((x) => [x.name, x.node]));
    if (c.package) out.package = c.package.text;
    else if (c.import) out.imports.push({ path: c.import.text.slice(1, -1), alias: c.alias?.text, line: lineOf(c.import) });
    else if (c.def) out.defs.add(c.def.text);
    else if (c.qual) {
      if (!out.quals.has(c.qual.text)) out.quals.set(c.qual.text, new Set());
      out.quals.get(c.qual.text).add(c.sel.text);
    } else if (c.key) keys.add(c.key.startIndex);
    else if (!keys.has(c.ref.startIndex) && !out.refs.has(c.ref.text)) out.refs.set(c.ref.text, lineOf(c.ref));
  }
  return out;
}

// go.mod / go.work: module path, `use` directories and local `replace` targets.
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
    for (const d of dirs) if (mods.get(d)?.module) out.set(mods.get(d).module, d);
    for (const r of [...(mods.get(modDir)?.replace || []), ...((work && work.replace) || [])]) out.set(r.path, r.dir);
    visibleMemo.set(modDir, out);
    return out;
  };
  // -> { files } for an in-repo package, { missing } for a first-party path with no package, or null (outside).
  return function resolve(from, path) {
    const modDir = deepest(mods, from);
    if (modDir === undefined) return null;
    let best = null;
    for (const [mod, dir] of visible(modDir)) {
      if ((path === mod || path.startsWith(mod + '/')) && (!best || mod.length > best.mod.length)) best = { mod, dir };
    }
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
  version: 1,
  detect: (ctx) => detectFiles(g, goFiles(ctx), '.go'),
  produce(ctx) {
    const files = goFiles(ctx);
    const { coverage, data } = parseAll(ctx, g, files, extract);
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

    // Package-level names per package (directory + package clause).
    const groups = new Map();
    for (const [f, d] of data) {
      const key = `${dirOf(f)}\0${d.package}`;
      if (!groups.has(key)) groups.set(key, new Map());
      for (const name of d.defs) {
        const by = groups.get(key);
        if (!by.has(name)) by.set(name, []);
        by.get(name).push(f);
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
        const name = imp.alias || data.get(r.files.find((t) => data.has(t)))?.package || posix.basename(imp.path);
        const used = [...(d.quals.get(name) || [])];
        const definers = r.files.filter((t) => used.some((n) => data.get(t)?.defs.has(n)));
        // A name no read file defines may live in a file that could not be read;
        // blank and dot imports name nothing: then link those files, or the whole package.
        const allFound = used.length && used.every((n) => definers.some((t) => data.get(t).defs.has(n)));
        const targets = allFound ? definers : [...definers, ...r.files.filter((t) => !data.has(t))];
        for (const t of targets.length ? targets : r.files) link(f, t, imp.line);
      }
      // Same package: a test file sees the package's other files, never the other way round.
      const defs = groups.get(`${dirOf(f)}\0${d.package}`);
      for (const [name, line] of d.refs) {
        if (d.defs.has(name)) continue;
        for (const t of defs.get(name) || []) if (isTestFile(f) || !isTestFile(t)) link(f, t, line, { basis: 'same-package' });
      }
    }
    return { edges, coverage, unresolved };
  },
};
