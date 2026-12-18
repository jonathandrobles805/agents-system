// Shared by the route packs: which package folders use a framework, file path
// -> route pattern, exported HTTP verbs, and linking a call site to routes
// behind the ambiguity gate. Each pack keeps only its own grammar.

import { posix } from 'node:path';
import { MAX_TARGETS, matchRoutes } from '../extract.js';

const VERBS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

// detect and produce see the same frozen file list, so work done for detect
// is kept for produce instead of scanning the repository twice.
const cache = new WeakMap();
export function once(ctx, key, fn) {
  if (!cache.has(ctx.files)) cache.set(ctx.files, new Map());
  const memo = cache.get(ctx.files);
  if (!memo.has(key)) memo.set(key, fn());
  return memo.get(key);
}

// Folders whose package.json depends on one of `deps`: dir -> evidence.
// `owner(file)` is the folder of the file's nearest package.json, as Node
// finds it, when that folder is one of them.
export function packageRoots(ctx, deps) {
  return once(ctx, `roots:${deps}`, () => findRoots(ctx, deps));
}

function findRoots(ctx, deps) {
  const dirs = new Set();
  const roots = new Map();
  for (const f of ctx.files) {
    if (posix.basename(f) !== 'package.json') continue;
    const dir = posix.dirname(f);
    dirs.add(dir);
    let pkg;
    try {
      pkg = JSON.parse(ctx.read(f) || '{}');
    } catch {
      continue; // not JSON: no proof the framework is used
    }
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const dep = deps.find((d) => pkg[field]?.[d]);
      if (dep && !roots.has(dir)) roots.set(dir, `${f}:${field}.${dep}`);
    }
  }
  // Up from the file's folder, as Node looks: called for every file, so never a scan of all folders.
  const owner = (file) => {
    let dir = file;
    while ((dir = posix.dirname(dir)) !== '.' && !dirs.has(dir));
    return roots.has(dir) ? dir : null;
  };
  return { roots, owner, rel: (dir, file) => (dir === '.' ? file : file.slice(dir.length + 1)) };
}

// Folder names -> route patterns. `rule(segment)` returns the URL segment, ''
// to leave it out, a list for alternatives (an optional catch-all), or null
// when the folder is not part of any route.
export function routesOf(segments, rule) {
  let out = [''];
  for (const seg of segments) {
    const alt = rule(seg);
    if (alt === null) return [];
    out = out.flatMap((p) => [].concat(alt).map((a) => (a ? `${p}/${a}` : p)));
  }
  return [...new Set(out.map((p) => p || '/'))];
}

// `export const GET`, `export async function POST`, `export { h as PATCH }`.
export function exportedVerbs(code, lineOf) {
  const found = new Map();
  const add = (verb, at) => VERBS.includes(verb) && !found.has(verb) && found.set(verb, lineOf(at));
  for (const m of code.matchAll(/\bexport\s+(?:const|let|var|(?:async\s+)?function)\s+([A-Z]+)\b/g)) add(m[1], m.index);
  for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) add(part.trim().split(/\s+as\s+/).pop(), m.index);
  }
  return [...found].sort().map(([method, line]) => ({ method, line }));
}

// Collects one pack's output. Routes the pack defines and routes already in
// the core map are both link targets.
export function routeOutput(ctx) {
  const out = { nodes: {}, edges: [], unresolved: [] };
  const define = (file, pattern, method, line, confidence = 0.9, extra = {}, kind = 'route') => {
    const id = `${kind}:${pattern}`;
    const n = (out.nodes[id] ||= { kind, methods: [] });
    if (!n.methods.includes(method)) n.methods.push(method);
    out.edges.push({ from: file, to: id, type: 'defines', at: `${file}:${line}`, method, confidence, ...extra });
  };
  // Route ids for matchRoutes, built on the first call: define every route first.
  let list;
  const targets = () =>
    (list ||= [...new Set([...Object.keys(ctx.nodes), ...Object.keys(out.nodes)])]
      .filter((id) => id.startsWith('route:') && id.length > 7)
      .map((id) => ({ id, segs: id.slice(6).split('/').filter(Boolean) })));
  // One call site: 1 to 3 candidates are linked; none is a dangling call;
  // more is ambiguous. Either way the site is recorded, never dropped.
  const link = (file, line, candidates, what, confidence) => {
    const at = `${file}:${line}`;
    const ids = [...new Set(candidates)].sort();
    if (!ids.length) out.unresolved.push({ from: file, kind: 'unresolved-call', at, detail: `dangling: no route for ${what}` });
    else if (ids.length > MAX_TARGETS) out.unresolved.push({ from: file, kind: 'ambiguous-call', at, candidates: ids.length, detail: `could reach ${ids.length} routes (${what}): unknown, check` });
    else for (const to of ids) out.edges.push({ from: file, to, type: 'calls', at, confidence });
  };
  // A client's template hole can hold any segment: `/store/${kind}/list` is
  // tried against literal routes too when no route has a parameter there.
  const matchPath = (path) => {
    const url = { segs: path.split('/').filter(Boolean), mode: 'exact' };
    const hits = matchRoutes(targets(), url);
    return (hits.length ? hits : matchRoutes(targets(), { ...url, holes: true })).map((r) => r.id);
  };
  return { out, define, link, matchPath };
}
