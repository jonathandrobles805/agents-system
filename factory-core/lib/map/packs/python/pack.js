// Python: imports, read with tree-sitter-python (optional add-on).
//
// Resolution follows the import system: a dotted name is `a/b.py` or
// `a/b/__init__.py` under a source root; a directory without `__init__.py` is a
// namespace package whose portions may sit under several roots, so every
// portion found is linked. Roots: the repository root, every folder with
// pyproject.toml, setup.py or setup.cfg, the `src/` inside any root, and the
// parent of every top-level package (a folder with `__init__.py` whose parent
// has none), which covers layouts such as NetBox's `netbox/`. Leading dots are
// relative to the importing file's package. `from a import b` links the module
// `a.b` when there is one, otherwise `a` itself (b is a name defined in it).
// `__import__('a.b')` and `importlib.import_module('a.b')` (also renamed:
// `import importlib as il`, `import_module as im`) are imports of a.b; with a
// computed name they are dynamic-import sites, with the package folders a
// static prefix names (f"a.b.{x}" -> a/b/*).
// Importing `a.b.c` also runs `a/__init__.py` and `a/b/__init__.py`: those are
// linked too, marked weak (the importer uses no name from them).
// A name whose first part exists in the repository but does not resolve is
// unresolved; anything else is outside the repository.

import { posix } from 'node:path';
import { detectFiles, grammar, lineOf, parseAll } from '../tree-sitter.js';

export const g = await grammar('tree-sitter-python', import.meta.url);
const query = g?.query(`
(import_statement name: [(dotted_name) @module (aliased_import name: (dotted_name) @module)])
(import_from_statement module_name: (_) @from)
(call function: [(identifier) (attribute)] @dynamic (#match? @dynamic "^(__import__|(importlib\\.)?import_module)$"))
(import_from_statement module_name: (dotted_name) @lib (#eq? @lib "importlib") name: (aliased_import name: (dotted_name) @fn (#eq? @fn "import_module") alias: (identifier) @rename))
(import_statement name: (aliased_import name: (dotted_name) @lib (#eq? @lib "importlib") alias: (identifier) @rename))
`);
// Only for a file that renames import_module or importlib (`as im`).
const calls = g?.query('(call function: [(identifier) (attribute)] @call)');

const ENTRY_FILE = /(^|\/)(pyproject\.toml|setup\.cfg|setup\.py)$/;
const ENTRY_TABLE = /^\s*\[(?:project\.(?:scripts|gui-scripts|entry-points\.[^\]]+)|tool\.poetry\.scripts|options\.entry_points)\]/;
const pyFiles = (ctx) => ctx.files.filter((f) => /\.pyi?$/.test(f));
const dirOf = (f) => (f.includes('/') ? posix.dirname(f) : '');
const join = (...parts) => parts.filter(Boolean).join('/');

export function extract(root) {
  const out = [];
  const captures = query.captures(root);
  const renamed = new Set(captures.filter((c) => c.name === 'rename').map(({ node }) => (node.parent.parent.type === 'import_statement' ? `${node.text}.import_module` : node.text)));
  if (renamed.size) captures.push(...calls.captures(root).filter(({ node }) => renamed.has(node.text)).map(({ node }) => ({ name: 'dynamic', node })));
  for (const { name, node } of captures) {
    if (name === 'dynamic') {
      // A whole absolute literal is an import; anything else (a name joined
      // at runtime, a relative name with its package argument) is dynamic.
      const arg = node.parent.childForFieldName('arguments').namedChildren[0];
      const parts = arg?.type === 'string' ? arg.namedChildren.filter((c) => !/^string_(start|end)$/.test(c.type)) : [];
      const literal = parts.length === 1 && parts[0].type === 'string_content' && !parts[0].text.startsWith('.') && parts[0].text;
      // f"pkg.mod.{x}" or "pkg.mod." + x: the package it loads from.
      const head = arg?.type === 'binary_operator' ? arg.childForFieldName('left') : arg;
      const lead = head?.type === 'string' ? head.namedChildren.find((c) => c.type !== 'string_start') : null;
      const prefix = !literal && lead?.type === 'string_content' && /^\w+(?:\.\w+)*\.$/.exec(lead.text)?.[0].slice(0, -1);
      out.push(literal ? { module: literal, names: null, line: lineOf(node) } : { dynamic: true, ...(prefix ? { module: prefix } : {}), line: lineOf(node) });
    } else if (name === 'lib' || name === 'fn' || name === 'rename') {
      continue;
    } else if (node.parent.type === 'import_from_statement') {
      const names = node.parent.childrenForFieldName('name').map((n) => (n.childForFieldName('name') || n).text);
      out.push({ module: node.text, names, line: lineOf(node) });
    } else out.push({ module: node.text, names: null, line: lineOf(node) });
  }
  return out;
}

function project(ctx) {
  const files = new Set(pyFiles(ctx));
  const dirs = new Set(); // every folder holding Python code, at any depth
  const roots = new Set(['']);
  for (const f of files) {
    for (let d = dirOf(f); d && !dirs.has(d); d = dirOf(d)) dirs.add(d);
    if (posix.basename(f) === '__init__.py') {
      const parent = dirOf(dirOf(f));
      if (!files.has(join(parent, '__init__.py'))) roots.add(parent);
    }
  }
  for (const f of ctx.files) if (ENTRY_FILE.test(f)) roots.add(dirOf(f));
  for (const r of [...roots]) if (dirs.has(join(r, 'src'))) roots.add(join(r, 'src'));
  // -> { file } for a module or regular package, { namespace } for a folder, or null.
  const module = (base, parts) => {
    const p = join(base, ...parts);
    const pkg = [join(p, '__init__.py'), join(p, '__init__.pyi')];
    const candidates = parts.length ? [`${p}.py`, pkg[0], `${p}.pyi`, pkg[1]] : pkg;
    const file = candidates.find((c) => files.has(c));
    return file ? { file } : !p || dirs.has(p) ? { namespace: true } : null;
  };
  // The files one import statement names, the parent packages it runs, and
  // whether it resolved at all (a plain `import ns` of a namespace package
  // resolves to no file).
  const targets = (bases, parts, names) => {
    const out = new Set();
    const parents = new Set();
    let found = false;
    for (const base of bases) {
      const mod = module(base, parts);
      if (!mod) continue;
      for (let i = 1; i <= parts.length; i++) {
        const file = module(base, parts.slice(0, i))?.file;
        if (/__init__\.pyi?$/.test(file)) parents.add(file);
      }
      if (!names?.length) {
        found = true;
        if (mod.file) out.add(mod.file);
      }
      for (const name of names || []) {
        const file = module(base, [...parts, name])?.file || mod.file;
        if (file) out.add(file);
      }
    }
    return { out, weak: [...parents].filter((f) => !out.has(f)), found: found || out.size > 0 };
  };
  return function resolve(from, imp) {
    if (imp.dynamic) return { folders: [...roots].map((r) => join(r, ...imp.module.split('.'))).filter((d) => dirs.has(d)).sort() };
    const dots = /^\.*/.exec(imp.module)[0].length;
    const parts = imp.module.slice(dots).split('.').filter(Boolean);
    let bases = roots;
    if (dots) {
      let base = dirOf(from);
      for (let i = 1; i < dots; i++) base = dirOf(base);
      bases = [base];
    }
    const { out, weak, found } = targets(bases, parts, imp.names);
    if (found) return { files: out, weak };
    return dots || [...roots].some((r) => module(r, parts.slice(0, 1))) ? { missing: true } : null;
  };
}

export default {
  id: 'python',
  version: 3,
  detect: (ctx) => detectFiles(g, pyFiles(ctx), '.py'),
  produce(ctx) {
    const { coverage, data } = parseAll(ctx, g, pyFiles(ctx), extract);
    const resolve = project(ctx);
    const edges = [];
    const unresolved = [];
    const weakLinked = new Set(); // one weak link per pair of files: the first site
    for (const [f, imports] of data) {
      for (const imp of imports) {
        if (imp.dynamic) {
          const folders = imp.module ? resolve(f, imp).folders : [];
          for (const d of folders.length ? folders : [null]) unresolved.push({ from: f, kind: 'dynamic-import', at: `${f}:${imp.line}`, ...(d ? { detail: `${d}/*` } : {}) });
          continue;
        }
        const r = resolve(f, imp);
        if (r?.missing) unresolved.push({ from: f, kind: 'unresolved-import', at: `${f}:${imp.line}`, detail: imp.module });
        for (const t of [...(r?.files || [])].sort()) {
          if (t !== f) edges.push({ from: f, to: t, type: 'imports', at: `${f}:${imp.line}`, confidence: 1 });
        }
        for (const t of (r?.weak || []).sort()) {
          if (t === f || weakLinked.has(`${f}\0${t}`)) continue;
          weakLinked.add(`${f}\0${t}`);
          edges.push({ from: f, to: t, type: 'imports', at: `${f}:${imp.line}`, confidence: 1, weak: true });
        }
      }
    }
    // Console scripts and entry points run `module:attr`: pyproject.toml's
    // [project.scripts], [project.gui-scripts], [project.entry-points.*] and
    // [tool.poetry.scripts], setup.cfg's [options.entry_points], setup.py's entry_points.
    for (const f of ctx.files.filter((x) => ENTRY_FILE.test(x))) {
      const text = ctx.read(f);
      if (text === null) continue;
      let on = f.endsWith('setup.py');
      text.split('\n').forEach((l, i) => {
        if (!f.endsWith('setup.py') && /^\s*\[/.test(l)) on = ENTRY_TABLE.test(l);
        if (!on) return;
        for (const m of l.matchAll(/[\w.-]+["']?\s*=\s*["']?([A-Za-z_]\w*(?:\.\w+)*)\s*:\s*[A-Za-z_][\w.]*/g)) {
          const r = resolve(f, { module: m[1], names: null });
          if (r?.missing) unresolved.push({ from: f, kind: 'unresolved-import', at: `${f}:${i + 1}`, detail: m[1] });
          for (const t of [...(r?.files || [])].sort()) edges.push({ from: f, to: t, type: 'runs', at: `${f}:${i + 1}`, confidence: 1 });
        }
      });
    }
    return { edges, coverage, unresolved };
  },
};
