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

import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { configPath, listFiles, readJson } from '../repo.js';
import { classify, loadSections } from '../sections.js';
import { CODE_EXT, lineIndex, stripComments } from './source.js';
import { createResolver, mockTargets } from './packages.js';
import { findKeys } from './keys.js';
import {
  DEFAULT_IGNORED_EVENTS,
  findEnv,
  findEvents,
  findImports,
  findPrismaModels,
  findSqlTables,
  findTableUses,
  normalizeRoute,
  findConstantUses,
  findRouting,
  findStringConstants,
  findUrlCandidates,
  importTable,
  joinPath,
  localPrefixes,
  matchRoutes,
} from './extract.js';


const TEST_PATH = /(^|\/)(__tests__|__mocks__|e2e|tests?)\/|\.(test|spec|e2e)\.[^./]+$/;
const VENDORED = /(^|\/)(\.yarn|vendor|vendors|third[_-]party)\/|\.min\.[cm]?js$|\.bundle\.[cm]?js$/;
const MAX_SCAN_BYTES = 1024 * 1024;

function skipReason(root, f) {
  if (VENDORED.test(f)) return 'vendored';
  try {
    if (statSync(join(root, f)).size > MAX_SCAN_BYTES) return 'over 1 MB';
  } catch {
    return 'unreadable';
  }
  return null;
}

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

  const resolveAll = createResolver(root, files, tree.aliases, settings.platform_variants);

  // First pass: read every code file once. Files too big or generated to be
  // worth scanning stay in the map as files, marked "skipped" with the reason.
  const parsed = [];
  for (const f of files) {
    if (!CODE_EXT.test(f)) continue;
    const why = skipReason(root, f);
    if (why) {
      nodes[f].skipped = why;
      continue;
    }
    const raw = readFileSync(join(root, f), 'utf8');
    const firstLine = raw.slice(0, raw.indexOf('\n') === -1 ? raw.length : raw.indexOf('\n'));
    if (/@generated\b/.test(firstLine)) {
      nodes[f].skipped = 'generated';
      continue;
    }
    if (raw.length > 5000 && raw.split('\n', 4).length <= 3 && raw.split('\n').some((l) => l.length > 5000)) {
      nodes[f].skipped = 'minified';
      continue;
    }
    const code = stripComments(raw);
    parsed.push({ file: f, code, lineOf: lineIndex(code) });
  }

  // Imports.
  for (const p of parsed) {
    for (const imp of findImports(p.code, p.lineOf)) {
      for (const target of resolveAll(p.file, imp.spec)) {
        if (target !== p.file) add(p.file, target, 'imports', `${p.file}:${imp.line}`);
      }
    }
  }

  // Manual mocks stand in for the real module and must change with it.
  for (const [mock, real] of mockTargets(files)) add(mock, real, 'mocks', `${mock}:1`);

  // ----- Routes -----
  // Each file: its routers, the routes they define, and what they mount where.
  for (const p of parsed) {
    p.imports = importTable(p.code);
    p.consts = findStringConstants(p.code);
    p.routing = findRouting(p.code, p.lineOf);
  }
  const byFile = new Map(parsed.map((p) => [p.file, p]));
  const resolveImport = (p, local) => {
    const imp = p.imports.get(local);
    return imp ? resolveAll(p.file, imp.spec) : [];
  };

  // Mounts between files: parent.use('/prefix', childRouter).
  const mounts = []; // { parent, child, prefix }
  for (const p of parsed) {
    if (TEST_PATH.test(p.file)) continue; // a test mounting a router is not the app
    for (const u of p.routing.uses) {
      for (const t of u.targets) {
        let children = [];
        if (t.spec) children = resolveAll(p.file, t.spec);
        else if (t.ns) children = resolveImport(p, t.ns);
        else if (t.name && p.imports.has(t.name)) children = resolveImport(p, t.name);
        for (const child of children) {
          if (child === p.file) continue;
          for (const lp of localPrefixes(p.routing.uses, u.recv)) mounts.push({ parent: p.file, child, prefix: joinPath(lp, u.prefix) });
        }
      }
    }
  }
  const prefixMemo = new Map();
  const filePrefixes = (file, seen = new Set()) => {
    if (prefixMemo.has(file)) return prefixMemo.get(file);
    if (seen.has(file)) return [''];
    seen.add(file);
    const incoming = mounts.filter((m) => m.child === file);
    let out = incoming.length
      ? [...new Set(incoming.flatMap((m) => filePrefixes(m.parent, new Set(seen)).map((pp) => joinPath(pp, m.prefix))))]
      : [''];
    out = out.slice(0, 20);
    prefixMemo.set(file, out);
    return out;
  };

  const routeIndex = new Map(); // pattern -> { segs, id, files:Set }
  for (const p of parsed) {
    if (TEST_PATH.test(p.file)) continue; // mock servers in tests are not the app's routes
    for (const d of p.routing.defs) {
      for (const fp of filePrefixes(p.file)) {
        for (const lp of localPrefixes(p.routing.uses, d.recv)) {
          const pattern = d.path === '*' ? normalizeRoute(joinPath(joinPath(fp, lp), '*')) : normalizeRoute(joinPath(joinPath(fp, lp), d.path));
          const id = `route:${pattern}`;
          nodes[id] ||= { kind: 'route', methods: [] };
          if (!nodes[id].methods.includes(d.method)) nodes[id].methods.push(d.method);
          if (!routeIndex.has(pattern)) routeIndex.set(pattern, { id, segs: pattern.split('/').filter(Boolean), files: new Set() });
          routeIndex.get(pattern).files.add(p.file);
          add(p.file, id, 'defines', `${p.file}:${d.line}`, { method: d.method });
        }
      }
    }
  }

  // Callers: strings and constants that name one of our routes.
  // A catch-all route ("*") would match every URL, so callers are never linked to it.
  const routeList = [...routeIndex.values()].filter((r) => r.segs.length && !r.segs.includes('*'));
  if (routeList.length) {
    const constOf = (file, name, depth = 0) => {
      const p = byFile.get(file);
      if (!p || depth > 3) return null;
      if (p.consts.has(name)) return p.consts.get(name);
      const imp = p.imports.get(name);
      if (!imp || imp.imported === '*' || imp.imported === 'default') return null;
      for (const f of resolveAll(file, imp.spec)) {
        const v = constOf(f, imp.imported, depth + 1);
        if (v !== null && v !== undefined) return v;
      }
      return null;
    };
    for (const p of parsed) {
      const resolveConst = (name) => constOf(p.file, name);
      const imported = [];
      for (const [local, imp] of p.imports) {
        if (imp.imported === '*' || imp.imported === 'default') continue;
        const v = constOf(p.file, local);
        if (typeof v === 'string') imported.push([local, v]);
      }
      const urls = [
        ...findUrlCandidates(p.code, p.lineOf, p.routing.consumed, resolveConst),
        ...findConstantUses(p.code, p.lineOf, imported),
      ];
      for (const u of urls) {
        for (const r of matchRoutes(routeList, u)) {
          if (r.files.has(p.file)) continue;
          add(p.file, r.id, 'calls', `${p.file}:${u.line}`);
        }
      }
    }
  }

  // Calls by text name (RPC handlers, IPC, modals, feature flags). A caller is
  // linked only to a handler of the same kind and name.
  for (const p of parsed) {
    const { defines, calls } = findKeys(p.code, p.lineOf);
    for (const d of defines) {
      const id = `key:${d.kind}:${d.key}`;
      nodes[id] ||= { kind: 'key' };
      add(p.file, id, 'defines', `${p.file}:${d.line}`);
    }
    for (const c of calls) {
      const id = `key:${c.kind}:${c.key}`;
      nodes[id] ||= { kind: 'key' };
      add(p.file, id, 'calls', `${p.file}:${c.line}`);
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
