// Part 3: the system map.
//
// Reads the repository with scripts (no agent, no guessing) and writes
// factory/map/map.json: every file with its section, every other thing files
// connect through (API routes, env vars, tables, events, outside consumers),
// and every link with the file and line it came from.
//
// The output has no timestamp and is sorted, so the same code always gives
// byte-for-byte the same map. CI rebuilds it and fails if the committed copy
// is out of date.

import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { configPath, listFiles, readJson } from '../repo.js';
import { classify, loadSections } from '../sections.js';
import { CODE_EXT, lineIndex, stripComments } from './source.js';
import {
  DEFAULT_IGNORED_EVENTS,
  findEnv,
  findEvents,
  findImports,
  findMounts,
  findPrismaModels,
  findRouteDefinitions,
  findSqlTables,
  findTableUses,
  findUrlStrings,
  normalizeRoute,
  routeMatches,
} from './extract.js';

const RESOLVE_EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.json'];

export function buildMap(root) {
  const tree = loadSections(root);
  // The map's own generated files are never part of the map, or it could
  // never be up to date with itself.
  const GENERATED = new Set(['factory/map/map.json', 'factory/map/cochange.json']);
  const files = listFiles(root, tree.ignore).filter((f) => !GENERATED.has(f));
  const fileSet = new Set(files);
  const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
  const ignoredEvents = settings.ignored_events || DEFAULT_IGNORED_EVENTS;

  const nodes = {};
  const edges = [];
  const add = (from, to, type, at, extra) => edges.push({ from, to, type, at, ...(extra || {}) });

  for (const f of files) {
    const { section } = classify(tree, f);
    nodes[f] = { kind: 'file', section: section || null };
  }

  const resolveSpec = (fromFile, spec) => {
    let base = null;
    if (spec.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(fromFile), spec));
    else {
      for (const [prefix, target] of Object.entries(tree.aliases)) {
        if (spec.startsWith(prefix)) {
          base = posix.normalize(target + spec.slice(prefix.length));
          break;
        }
      }
    }
    if (base === null) return null; // a package from node_modules, not our file
    for (const ext of RESOLVE_EXT) if (fileSet.has(base + ext)) return base + ext;
    for (const ext of RESOLVE_EXT.slice(1)) if (fileSet.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
    return null;
  };

  // First pass: read every code file once.
  const parsed = [];
  for (const f of files) {
    if (!CODE_EXT.test(f)) continue;
    const raw = readFileSync(join(root, f), 'utf8');
    const code = stripComments(raw);
    parsed.push({ file: f, code, lineOf: lineIndex(code) });
  }

  // Imports.
  for (const p of parsed) {
    for (const imp of findImports(p.code, p.lineOf)) {
      const target = resolveSpec(p.file, imp.spec);
      if (target && target !== p.file) add(p.file, target, 'imports', `${p.file}:${imp.line}`);
    }
  }

  // Route prefixes from app.use('/api', router).
  const prefixes = new Map(); // file -> [prefix]
  for (const p of parsed) {
    for (const m of findMounts(p.code, p.lineOf)) {
      const target = resolveSpec(p.file, m.spec);
      if (!target) continue;
      if (!prefixes.has(target)) prefixes.set(target, []);
      prefixes.get(target).push(m.prefix);
    }
  }

  // Route definitions.
  const routes = []; // { id, pattern, file }
  for (const p of parsed) {
    for (const d of findRouteDefinitions(p.code, p.lineOf)) {
      for (const prefix of prefixes.get(p.file) || ['']) {
        const pattern = normalizeRoute(prefix.replace(/\/$/, '') + d.path);
        const id = `route:${pattern}`;
        nodes[id] ||= { kind: 'route', methods: [] };
        if (!nodes[id].methods.includes(d.method)) nodes[id].methods.push(d.method);
        routes.push({ id, pattern, file: p.file });
        add(p.file, id, 'defines', `${p.file}:${d.line}`, { method: d.method });
      }
    }
  }

  // Route callers: any URL-looking string that matches a known route.
  if (routes.length) {
    for (const p of parsed) {
      for (const u of findUrlStrings(p.code, p.lineOf)) {
        for (const r of routes) {
          if (r.file === p.file) continue;
          if (routeMatches(r.pattern, u.path)) add(p.file, r.id, 'calls', `${p.file}:${u.line}`);
        }
      }
    }
  }

  // Environment variables.
  for (const p of parsed) {
    for (const e of findEnv(p.code, p.lineOf)) {
      const id = `env:${e.name}`;
      nodes[id] ||= { kind: 'env' };
      add(p.file, id, 'reads', `${p.file}:${e.line}`);
    }
  }
  // Only example env files are read. A real .env holds secrets and is never opened.
  for (const f of files) {
    if (!/(^|\/)\.env\.(example|sample|template)$/.test(f)) continue;
    const text = readFileSync(join(root, f), 'utf8');
    const lineOf = lineIndex(text);
    const re = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm;
    let m;
    while ((m = re.exec(text))) {
      const id = `env:${m[1]}`;
      nodes[id] ||= { kind: 'env' };
      add(f, id, 'declares', `${f}:${lineOf(m.index)}`);
    }
  }

  // Database tables.
  for (const f of files) {
    if (f.endsWith('.prisma')) {
      const text = readFileSync(join(root, f), 'utf8');
      const lineOf = lineIndex(text);
      for (const t of findPrismaModels(text, lineOf)) {
        const id = `table:${t.table}`;
        nodes[id] ||= { kind: 'table' };
        add(f, id, 'declares', `${f}:${t.line}`);
      }
    } else if (f.endsWith('.sql')) {
      const text = readFileSync(join(root, f), 'utf8');
      const lineOf = lineIndex(text);
      const seen = new Set();
      for (const t of findSqlTables(text, lineOf)) {
        if (seen.has(t.table)) continue;
        seen.add(t.table);
        const id = `table:${t.table}`;
        nodes[id] ||= { kind: 'table' };
        add(f, id, 'uses-table', `${f}:${t.line}`);
      }
    }
  }
  for (const p of parsed) {
    const seen = new Set();
    for (const t of findTableUses(p.code, p.lineOf)) {
      const key = `${t.table}:${t.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const id = `table:${t.table}`;
      nodes[id] ||= { kind: 'table' };
      add(p.file, id, 'uses-table', `${p.file}:${t.line}`);
    }
  }

  // Events.
  for (const p of parsed) {
    const { emits, listens } = findEvents(p.code, p.lineOf, ignoredEvents);
    for (const e of emits) {
      const id = `event:${e.topic}`;
      nodes[id] ||= { kind: 'event' };
      add(p.file, id, 'emits', `${p.file}:${e.line}`);
    }
    for (const e of listens) {
      const id = `event:${e.topic}`;
      nodes[id] ||= { kind: 'event' };
      add(p.file, id, 'listens', `${p.file}:${e.line}`);
    }
  }

  // Outside consumers and declared links (written by people, or added after a
  // reviewer finds a link no script could see).
  const consumers = readJson(configPath(root, 'map', 'consumers.json')) || [];
  for (const c of consumers) {
    const id = `consumer:${c.name}`;
    nodes[id] = { kind: 'consumer', ...(c.owner ? { owner: c.owner } : {}) };
    for (const target of c.uses || []) {
      if (target.startsWith('route:')) {
        const pattern = normalizeRoute(target.slice(6));
        const rid = `route:${pattern}`;
        nodes[rid] ||= { kind: 'route', methods: [] };
        add(id, rid, 'calls', 'factory/map/consumers.json');
      } else {
        add(id, target, 'uses', 'factory/map/consumers.json');
      }
    }
  }
  const declared = readJson(configPath(root, 'map', 'declared.json')) || [];
  for (const d of declared) {
    add(d.from, d.to, 'declared', 'factory/map/declared.json', d.why ? { why: d.why } : undefined);
  }

  // Deterministic output.
  for (const n of Object.values(nodes)) if (n.methods) n.methods.sort();
  const sortedNodes = Object.fromEntries(Object.entries(nodes).sort(([a], [b]) => (a < b ? -1 : 1)));
  const key = (e) => `${e.from}\0${e.to}\0${e.type}\0${e.at}\0${e.method || ''}`;
  const unique = [...new Map(edges.map((e) => [key(e), e])).values()];
  unique.sort((a, b) => (key(a) < key(b) ? -1 : 1));

  return { version: 1, nodes: sortedNodes, edges: unique };
}

export function mapProblems(map) {
  const problems = [];
  for (const e of map.edges) {
    if (e.type !== 'declared') continue;
    for (const end of [e.from, e.to]) {
      if (!map.nodes[end]) problems.push(`declared link points to "${end}", which is not in the map`);
    }
  }
  return problems;
}

export function serialize(map) {
  return JSON.stringify(map, null, 2) + '\n';
}

export function mapFile(root) {
  return configPath(root, 'map', 'map.json');
}

export function readMap(root) {
  const m = readJson(mapFile(root));
  if (!m) throw new Error('No factory/map/map.json yet. Run "factory map build".');
  return m;
}
