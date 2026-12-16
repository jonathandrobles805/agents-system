// Solidity: imports and contract definitions, read with tree-sitter-solidity (optional add-on).
//
// Resolution follows solc with Foundry and Hardhat project files: `./` and
// `../` are relative to the importing file; otherwise the closest
// remappings.txt (or foundry.toml `remappings`) up the tree applies, its
// longest matching prefix winning; otherwise the path is tried from the
// project folder, its `lib/` (Foundry, with `lib/<name>/src`) and
// `node_modules/` (Hardhat). A relative or remapped path whose target folder
// is in the repository but names no file is unresolved; anything else
// (packages installed outside git, submodules) is outside the repository.
//
// `contract A is B` also links the file to the file defining B, found through
// the imports, since B may come in through another file's imports.

import { posix } from 'node:path';
import { detectFiles, grammar, lineOf, parseAll } from '../tree-sitter.js';

export const g = await grammar('tree-sitter-solidity', import.meta.url);
const query = g?.query(`
(import_directive source: (string) @import)
(import_directive alias: (identifier) @alias)
(source_file [(contract_declaration name: (identifier) @def) (interface_declaration name: (identifier) @def) (library_declaration name: (identifier) @def)])
(inheritance_specifier ancestor: (user_defined_type) @base)
`);

const solFiles = (ctx) => ctx.files.filter((f) => f.endsWith('.sol'));
const dirOf = (f) => (f.includes('/') ? posix.dirname(f) : '');
const join = (...parts) => posix.normalize(parts.filter(Boolean).join('/'));
const ancestors = (f) => {
  const out = [];
  for (let d = dirOf(f); ; d = dirOf(d)) {
    out.push(d);
    if (!d) return out;
  }
};
const PROJECT_FILE = /(^|\/)(foundry\.toml|remappings\.txt|package\.json|hardhat\.config\.[cm]?[jt]s)$/;

export function extract(root) {
  const out = { imports: [], defs: new Set(), aliases: new Set(), bases: [] };
  for (const { name, node } of query.captures(root)) {
    if (name === 'import') out.imports.push({ spec: node.text.slice(1, -1), line: lineOf(node) });
    else if (name === 'def') out.defs.add(node.text);
    else if (name === 'alias') out.aliases.add(node.text);
    else out.bases.push({ name: node.text.split('.')[0], line: lineOf(node) });
  }
  return out;
}

// `context:prefix=target` lines, from remappings.txt or a foundry.toml array.
function readRemappings(text, toml) {
  const lines = toml ? [.../remappings\s*=\s*\[([^\]]*)\]/.exec(text)?.[1].matchAll(/["']([^"']+)["']/g) ?? []].map((m) => m[1]) : text.split('\n');
  return lines
    .map((l) => /^\s*(?:([^:=\s]*):)?([^=\s]+)=(\S*)\s*$/.exec(l))
    .filter(Boolean)
    .map(([, context = '', prefix, target]) => ({ context, prefix, target }));
}

function project(ctx) {
  const files = new Set(ctx.files);
  const dirs = new Set(ctx.files.flatMap((f) => ancestors(f)));
  const remaps = new Map(); // folder -> rules
  const projects = new Set();
  for (const f of ctx.files) {
    if (!PROJECT_FILE.test(f)) continue;
    projects.add(dirOf(f));
    const name = posix.basename(f);
    if (name !== 'remappings.txt' && name !== 'foundry.toml') continue;
    const text = ctx.read(f);
    const rules = text === null ? [] : readRemappings(text, name === 'foundry.toml');
    if (rules.length) remaps.set(dirOf(f), [...(remaps.get(dirOf(f)) || []), ...rules]);
  }
  // -> { file } | { missing } | null (outside the repository)
  return function resolve(from, spec) {
    if (spec.startsWith('./') || spec.startsWith('../')) {
      const t = join(dirOf(from), spec);
      return files.has(t) ? { file: t } : { missing: true };
    }
    const dir = ancestors(from).find((d) => remaps.has(d));
    if (dir !== undefined) {
      const rel = dir ? from.slice(dir.length + 1) : from;
      const rule = remaps
        .get(dir)
        .filter((r) => spec.startsWith(r.prefix) && rel.startsWith(r.context))
        .sort((a, b) => b.prefix.length - a.prefix.length || b.context.length - a.context.length)[0];
      if (rule) {
        const t = join(dir, rule.target + spec.slice(rule.prefix.length));
        if (files.has(t)) return { file: t };
        return dirs.has(join(dir, rule.target).replace(/\/$/, '')) ? { missing: true } : null;
      }
    }
    const base = ancestors(from).find((d) => projects.has(d)) ?? '';
    const [first, ...rest] = spec.split('/');
    const tries = [join(base, spec), join(base, 'lib', first, 'src', ...rest), join(base, 'lib', spec), ...ancestors(from).map((d) => join(d, 'node_modules', spec))];
    const t = tries.find((c) => files.has(c));
    return t ? { file: t } : null;
  };
}

export default {
  id: 'solidity',
  version: 1,
  detect: (ctx) => detectFiles(g, solFiles(ctx), '.sol'),
  produce(ctx) {
    const { coverage, data } = parseAll(ctx, g, solFiles(ctx), extract);
    const resolve = project(ctx);
    const edges = [];
    const unresolved = [];
    const deps = new Map(); // file -> { files, outside }: what its imports reach
    for (const [f, d] of data) {
      const dep = { files: [], outside: false };
      for (const imp of d.imports) {
        const r = resolve(f, imp.spec);
        if (!r || r.missing) dep.outside = true; // a base may come through it
        if (r?.missing) unresolved.push({ from: f, kind: 'unresolved-import', at: `${f}:${imp.line}`, detail: imp.spec });
        else if (r && r.file !== f) {
          dep.files.push(r.file);
          edges.push({ from: f, to: r.file, type: 'imports', at: `${f}:${imp.line}`, confidence: 1 });
        }
      }
      deps.set(f, dep);
    }
    // `is B`: the nearest file, through the imports, that defines B.
    for (const [f, d] of data) {
      for (const base of d.bases) {
        if (d.defs.has(base.name) || d.aliases.has(base.name)) continue; // an alias names a direct import
        const seen = new Set([f]);
        const queue = [...deps.get(f).files];
        let outside = deps.get(f).outside;
        let found = null;
        while (queue.length && !found) {
          const t = queue.shift();
          if (seen.has(t)) continue;
          seen.add(t);
          if (data.get(t)?.defs.has(base.name)) found = t;
          else {
            queue.push(...(deps.get(t)?.files || []));
            outside ||= !data.has(t) || deps.get(t).outside;
          }
        }
        if (found && !deps.get(f).files.includes(found)) edges.push({ from: f, to: found, type: 'imports', at: `${f}:${base.line}`, confidence: 1, basis: 'inherits' });
        else if (!found && !outside) unresolved.push({ from: f, kind: 'unknown-name', at: `${f}:${base.line}`, detail: base.name });
      }
    }
    return { edges, coverage, unresolved };
  },
};
