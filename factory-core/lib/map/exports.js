// Barrel files: which file really defines a name that a module exports.
// exportRecord reads what one module exports; createExportResolver follows
// re-export chains across the map's files the way ECMA-262 ResolveExport does:
// the module's own names first, then `export { x } from`, then `export *`;
// `default` never comes through `export *`; the same name from two different
// star exports is ambiguous; a (module, name) pair seen again is a cycle.
// Limits count steps (chain depth, star targets), never time, so the answer
// is the same on every machine.

import { ID } from './extract.js';

const DECL = new RegExp(`\\bexport\\s+(?:declare\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:const\\s+enum|const|let|var|function\\s*\\*?|class|interface|type|enum|namespace|module)\\s+(${ID})`, 'g');
const LIST = /\bexport\s+(?:type\s+)?\{([^}]*)\}(\s*from\s*(['"])([^'"]+)\3)?/g;
const STAR = new RegExp(`\\bexport\\s+(?:type\\s+)?\\*\\s*(?:as\\s+(${ID})\\s*)?from\\s*(['"])([^'"]+)\\2`, 'g');
const MAX_CHAIN = 32;
const MAX_STAR_TARGETS = 5000;

// `imports` is the file's importTable: `import { a } from './a'; export { a }`
// re-exports a, it does not declare it.
export function exportRecord(code, imports) {
  const local = new Set();
  const named = new Map(); // exported name -> { spec, imported }; imported '*' is the module namespace
  const stars = [];
  for (const m of code.matchAll(DECL)) local.add(m[1]);
  if (/\bexport\s+default\b|\bexport\s*=/.test(code)) local.add('default');
  for (const m of code.matchAll(LIST)) {
    for (const part of m[1].split(',')) {
      const [orig, as] = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).map((x) => x.trim());
      if (!orig) continue;
      if (m[2]) named.set(as || orig, { spec: m[4], imported: orig });
      else if (imports.has(orig)) named.set(as || orig, imports.get(orig));
      else local.add(as || orig);
    }
  }
  for (const m of code.matchAll(STAR)) {
    if (m[1]) named.set(m[1], { spec: m[3], imported: '*' });
    else stars.push(m[3]);
  }
  return { local, named, stars };
}

// Results of several modules one path resolves to (platform variants): all of them.
function union(results) {
  const ok = results.filter((r) => r?.defs);
  if (!ok.length) return results.find((r) => r?.fallback) || null;
  if (ok.length === 1) return ok[0];
  const defs = new Map();
  for (const r of ok) for (const [f, d] of r.defs) if (!defs.has(f)) defs.set(f, d);
  return { defs };
}

// resolveExport(file, name) -> { defs: Map(defining file -> { res, via }) } or
// { fallback: reason }. res: exact | namespace | ambiguous. via: the barrels
// passed on the way, in order.
export function createExportResolver(recordOf, resolveAll) {
  const memo = new Map();
  const targetsOf = (file, spec) => [...resolveAll(file, spec)].sort();
  const viaOf = (stack) => stack.map((k) => k.slice(0, k.indexOf('\0')));
  const defsKey = (r) => [...r.defs.keys()].sort().join('\0');

  // fromStar: reached through `export *`, where a module that does not show
  // the name does not have it (one that was not read cannot say).
  function lookup(file, name, stack, steps, fromStar = false) {
    const key = `${file}\0${name}`;
    if (stack.includes(key)) return null;
    if (stack.length >= MAX_CHAIN) {
      steps.over = 'chain-too-deep';
      return null;
    }
    const rec = recordOf(file);
    if (fromStar && !rec) return { fallback: 'star-export-not-read' };
    // Imported by name with no re-export of it: the module has nowhere else to
    // get it from, so if the scanner missed its declaration it is still here.
    if (!rec || rec.local.has(name) || (!fromStar && !rec.named.has(name) && !rec.stars.length)) {
      return { defs: new Map([[file, { res: 'exact', via: viaOf(stack) }]]) };
    }
    stack.push(key);
    try {
      const ind = rec.named.get(name);
      if (ind) {
        const ts = targetsOf(file, ind.spec);
        if (!ts.length) return { fallback: 'outside-the-repo' };
        if (ind.imported === '*') return { defs: new Map(ts.map((t) => [t, { res: 'namespace', via: viaOf(stack) }])) };
        return union(ts.map((t) => lookup(t, ind.imported, stack, steps)));
      }
      if (name === 'default') return null;
      const found = [];
      let unsure = null;
      for (const spec of rec.stars) {
        const ts = targetsOf(file, spec);
        steps.stars += ts.length;
        if (steps.stars > MAX_STAR_TARGETS) steps.over = 'too-many-star-exports';
        if (steps.over) return null;
        if (!ts.length) unsure ||= 'star-export-outside-the-repo';
        const r = union(ts.map((t) => lookup(t, name, stack, steps, true)));
        if (r?.fallback) unsure ||= r.fallback;
        else if (r) found.push(r);
      }
      if (!found.length) return unsure ? { fallback: unsure } : null;
      if (found.every((r) => defsKey(r) === defsKey(found[0]))) return found[0];
      const defs = new Map();
      for (const r of found) for (const [f, d] of r.defs) if (!defs.has(f)) defs.set(f, { ...d, res: 'ambiguous' });
      return { defs };
    } finally {
      stack.pop();
    }
  }

  // Only lookups in modules that re-export are kept: the rest answer at once.
  return function resolveExport(file, name) {
    const key = `${file}\0${name}`;
    if (memo.has(key)) return memo.get(key);
    const steps = { stars: 0, over: null };
    const r = lookup(file, name, [], steps);
    const out = steps.over ? { fallback: steps.over } : r || { fallback: name === 'default' ? 'default-not-exported' : 'name-not-found' };
    const rec = recordOf(file);
    if (rec && (rec.stars.length || rec.named.size)) memo.set(key, out);
    return out;
  };
}
