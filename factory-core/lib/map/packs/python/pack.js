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
// More roots, as the interpreter gets them: a script's own folder (when it is
// no package), a constant `sys.path.insert/append(...)` or `site.addsitedir`
// anywhere (it changes the path of the whole process), and `pythonpath` /
// PYTHONPATH in pytest, tox and Makefile settings. `mock.patch("a.b.name")`
// links the module a.b as type mocks.
// A name whose first part exists in the repository but does not resolve is
// unresolved; so is one naming a first-party module that no root reaches (a
// module directly in a folder that is neither a package nor a root, or any
// module name after a sys.path change the map cannot fold) unless the standard
// library or a declared dependency has that name. Anything else is outside the
// repository.

import { posix } from 'node:path';
import { detectFiles, grammar, lineOf, parseAll } from '../tree-sitter.js';

export const g = await grammar('tree-sitter-python', import.meta.url);
const query = g?.query(`
(import_statement name: [(dotted_name) @module (aliased_import name: (dotted_name) @module)])
(import_from_statement module_name: (_) @from)
(call function: [(identifier) (attribute)] @dynamic (#match? @dynamic "^(__import__|(importlib\\.)?import_module)$"))
(import_from_statement module_name: (dotted_name) @lib (#eq? @lib "importlib") name: (aliased_import name: (dotted_name) @fn (#eq? @fn "import_module") alias: (identifier) @rename))
(import_statement name: (aliased_import name: (dotted_name) @lib (#eq? @lib "importlib") alias: (identifier) @rename))
(call function: (attribute) @syspath (#match? @syspath "^(sys\\.path\\.(insert|append)|site\\.addsitedir)$"))
(call function: [(identifier) (attribute)] @patch (#match? @patch "^((unittest\\.)?mock\\.|mocker\\.)?patch(\\.dict)?$"))
`);
// Only for a file that renames import_module or importlib (`as im`).
const calls = g?.query('(call function: [(identifier) (attribute)] @call)');

const ENTRY_FILE = /(^|\/)(pyproject\.toml|setup\.cfg|setup\.py)$/;
const PATH_FILE = /(^|\/)(pyproject\.toml|setup\.cfg|pytest\.ini|tox\.ini|Makefile)$/;
const DEP_FILE = /(^|\/)(requirements[^/]*\.(?:txt|in)|pyproject\.toml|setup\.(?:py|cfg)|Pipfile(?:\.lock)?|[\w-]+\.lock)$/;
// Top-level modules of the standard library (sys.stdlib_module_names, 3.13,
// and those removed since 3.11), which a first-party module may share a name with.
const STDLIB = new Set(`abc aifc antigravity argparse array ast asynchat asyncio asyncore atexit audioop base64 bdb binascii bisect builtins bz2 calendar cgi cgitb chunk cmath cmd code codecs codeop collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg cProfile crypt csv ctypes curses dataclasses datetime dbm decimal difflib dis distutils doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib imghdr imp importlib inspect io ipaddress itertools json keyword lib2to3 linecache locale logging lzma mailbox mailcap marshal math mimetypes mmap modulefinder msilib msvcrt multiprocessing netrc nis nntplib nt ntpath nturl2path numbers opcode operator optparse os ossaudiodev pathlib pdb pickle pickletools pipes pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtpd smtplib sndhdr socket socketserver spwd sqlite3 sre_compile sre_constants sre_parse ssl stat statistics string stringprep struct subprocess sunau symtable sys sysconfig syslog tabnanny tarfile telnetlib tempfile termios textwrap this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest urllib uu uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xdrlib xml xmlrpc zipapp zipfile zipimport zlib zoneinfo`.split(' '));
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
    } else if (name === 'syspath') {
      const args = node.parent.childForFieldName('arguments').namedChildren;
      out.push({ syspath: foldPath(node.text.endsWith('insert') ? args[1] : args[0]), line: lineOf(node) });
    } else if (name === 'patch') {
      const arg = node.parent.childForFieldName('arguments').namedChildren[0];
      const v = arg?.type === 'string' && foldPath(arg);
      if (v && /^\w+(?:\.\w+)+$/.test(v)) out.push({ patch: v, line: lineOf(node) });
    } else if (name === 'lib' || name === 'fn' || name === 'rename') {
      continue;
    } else if (node.parent.type === 'import_from_statement') {
      const names = node.parent.childrenForFieldName('name').map((n) => (n.childForFieldName('name') || n).text);
      out.push({ module: node.text, names, line: lineOf(node) });
    } else out.push({ module: node.text, names: null, line: lineOf(node) });
  }
  return out;
}

// The folder a constant path expression names, `__file__` standing for the
// file: literals, os.path.join/dirname/abspath/realpath/normpath, Path(...),
// .parent, .parents[n], / and .resolve(). null when any piece is computed.
function foldPath(n) {
  const args = () => n.childForFieldName('arguments').namedChildren;
  switch (n?.type) {
    case 'identifier':
      return n.text === '__file__' ? '__file__' : null;
    case 'string': {
      const parts = n.namedChildren.filter((c) => !/^string_(start|end)$/.test(c.type));
      return parts.length === 0 ? '' : parts.length === 1 && parts[0].type === 'string_content' ? parts[0].text : null;
    }
    case 'parenthesized_expression':
      return foldPath(n.namedChildren[0]);
    case 'attribute': {
      const v = n.childForFieldName('attribute').text === 'parent' ? foldPath(n.childForFieldName('object')) : null;
      return v === null ? null : `${v}/..`;
    }
    case 'subscript': {
      const obj = n.childForFieldName('value');
      const k = n.childForFieldName('subscript');
      const v = obj.type === 'attribute' && obj.childForFieldName('attribute').text === 'parents' && k?.type === 'integer' ? foldPath(obj.childForFieldName('object')) : null;
      return v === null ? null : v + '/..'.repeat(Number(k.text) + 1);
    }
    case 'binary_operator': {
      const [a, b] = [foldPath(n.childForFieldName('left')), foldPath(n.childForFieldName('right'))];
      return n.childForFieldName('operator').text === '/' && a !== null && b !== null ? `${a}/${b}` : null;
    }
    case 'call': {
      const fn = n.childForFieldName('function');
      const name = fn.text.replace(/^(?:os\.path|pathlib)\./, '');
      const vals = args().map(foldPath);
      if (vals.includes(null)) return null;
      if (fn.type === 'attribute' && /^(resolve|absolute)$/.test(fn.childForFieldName('attribute').text) && !vals.length) return foldPath(fn.childForFieldName('object'));
      if (/^(abspath|realpath|normpath|Path|str)$/.test(name) && vals.length === 1) return vals[0];
      if (name === 'dirname' && vals.length === 1) return `${vals[0]}/..`;
      if (name === 'join' && vals.length) return vals.reduce((a, b) => (b.startsWith('/') ? b : `${a}/${b}`));
      return null;
    }
    default:
      return null;
  }
}

function project(ctx, added, opaque) {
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
  for (const f of ctx.files.filter((x) => PATH_FILE.test(x))) {
    for (const m of (ctx.read(f) || '').matchAll(/\b(?:pythonpath|PYTHONPATH)\s*[=:]\s*(.+)/g)) {
      for (const v of m[1].replace(/\{toxinidir\}\/?|\$[({]?(?:PWD|CURDIR)[)}]?\/?/g, '').split(/[\s,:;[\]"']+/)) if (v && !/[${]/.test(v)) added.push(join(dirOf(f), v));
    }
  }
  for (const d of added.map((a) => posix.normalize(a).replace(/^\.$|\/$/g, ''))) if (!d.startsWith('/') && !d.startsWith('..') && (!d || dirs.has(d))) roots.add(d);
  for (const r of [...roots]) if (dirs.has(join(r, 'src'))) roots.add(join(r, 'src'));
  const isPackage = (d) => files.has(join(d, '__init__.py'));
  // First-party names no root may reach, and what is installed under a name.
  const loose = new Set();
  const anyName = new Set();
  for (const p of [...files, ...[...dirs].map((d) => `${d}/`)]) {
    const name = posix.basename(p).replace(/\.pyi?$/, '');
    if (name === '__init__') continue;
    anyName.add(name);
    if (!isPackage(dirOf(p)) && !roots.has(dirOf(p))) loose.add(name);
  }
  const installed = new Set();
  for (const f of ctx.files.filter((x) => DEP_FILE.test(x))) {
    for (const m of (ctx.read(f) || '').matchAll(/(?:^\s*(?:name\s*=\s*)?|["'])([A-Za-z0-9][\w.-]*)(?=\s*(?:\[[^\]\n]*\])?\s*(?:[<>=!~;,"'@]|$))/gm)) {
      const n = m[1].toLowerCase().replace(/[-.]/g, '_');
      installed.add(n).add(n.split('_')[0]);
    }
  }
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
    let bases = isPackage(dirOf(from)) ? roots : new Set([...roots, dirOf(from)]);
    if (dots) {
      let base = dirOf(from);
      for (let i = 1; i < dots; i++) base = dirOf(base);
      bases = [base];
    }
    const { out, weak, found } = targets(bases, parts, imp.names);
    if (found) return { files: out, weak };
    const head = parts[0];
    const ours = (loose.has(head) || (opaque.has(from) && anyName.has(head))) && !STDLIB.has(head) && !installed.has(head.toLowerCase());
    return dots || ours || [...roots].some((r) => module(r, parts.slice(0, 1))) ? { missing: true } : null;
  };
}

export default {
  id: 'python',
  version: 4,
  detect: (ctx) => detectFiles(g, pyFiles(ctx), '.py'),
  produce(ctx) {
    const { coverage, data } = parseAll(ctx, g, pyFiles(ctx), extract);
    const added = [];
    const opaque = new Set();
    for (const [f, imports] of data) {
      for (const { syspath } of imports.filter((i) => 'syspath' in i)) (syspath === null ? opaque.add(f) : added.push(syspath.replace(/^__file__/, f)));
    }
    const resolve = project(ctx, added, opaque);
    const edges = [];
    const unresolved = [];
    const weakLinked = new Set(); // one weak link per pair of files: the first site
    for (const [f, imports] of data) {
      for (const imp of imports) {
        if ('syspath' in imp) continue;
        if (imp.patch) {
          // The target's last part is a name in a module: the longest prefix that resolves.
          const parts = imp.patch.split('.');
          for (let k = parts.length - 1; k > 0; k--) {
            const r = resolve(f, { module: parts.slice(0, k).join('.'), names: null });
            if (!r?.files?.size) continue;
            for (const t of [...r.files].sort()) if (t !== f) edges.push({ from: f, to: t, type: 'mocks', at: `${f}:${imp.line}`, confidence: 1 });
            break;
          }
          continue;
        }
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
