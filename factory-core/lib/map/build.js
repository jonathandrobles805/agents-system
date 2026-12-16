// Part 3: the system map.
//
// Reads the repository with scripts (no agent, no guessing) and writes
// factory/map/map.json: every file with its section and read state, every
// other thing files connect through (API routes, env vars, tables, events,
// outside consumers), and every link with the file and line it came from, the
// producer that found it and how sure that producer is.
//
// Producers: "core" (the built-in scanners in this file), "pack:<id>@<v>"
// (framework and language packs, see packs/README.md), "declared" and
// "consumers" (written by people).
//
// It also writes factory/map/coverage.json: how much of the code was read, and
// every ignored file. A file the map could not read is never silently "no links".
//
// The output has no timestamp and is sorted, so the same code always gives
// byte-for-byte the same map. Limits are in bytes, never in time.

import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { configPath, listFiles, readJson } from '../repo.js';
import { matchesAny } from '../glob.js';
import { isSecretPath } from '../scope.js';
import { classify, loadSections } from '../sections.js';
import { CODE_EXT, lineIndex, stringSpans, stripComments } from './source.js';
import { createResolver, mockTargets } from './packages.js';
import { findKeys } from './keys.js';
import { CLASSIFIER_VERSION, createClassifier, readAttributes, workspaceDirs } from './classify.js';
import { HEAD_BYTES, MAX_SCAN_BYTES, buildCoverage, decodeUtf8, isBinary, languageOf, stronger } from './coverage.js';
import { PACKS, runPacks } from './packs/index.js';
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
// The map's own outputs are never part of the map, or it could never be up to date with itself.
export const MAP_OUTPUTS = new Set(['factory/map/map.json', 'factory/map/cochange.json', 'factory/map/coverage.json']);

// How sure the core scanners are of each kind of link.
const CORE_CONFIDENCE = { imports: 1, mocks: 1, defines: 1, reads: 1, declares: 1, 'uses-table': 0.9, emits: 0.8, listens: 0.8 };
// Non-literal import(x) / require(x): the target can't be named.
const DYNAMIC_IMPORT = /\b(?:import|require)\s*\(\s*(?!['"\s)]|`[^`$]*`)/g;

function readHead(abs) {
  const fd = openSync(abs, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = readSync(fd, buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

export function buildMap(root, opts = {}) {
  return buildAll(root, opts).map;
}

// Returns { map, coverage }.
export function buildAll(root, { packs = PACKS } = {}) {
  const tree = loadSections(root);
  const all = listFiles(root, []).filter((f) => !MAP_OUTPUTS.has(f));
  const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
  const ignoredEvents = settings.ignored_events || DEFAULT_IGNORED_EVENTS;

  // Ignored files are listed in coverage.json, never silently dropped.
  const files = [];
  const ignoredBy = new Map();
  for (const f of all) {
    if (tree.ignore.length && matchesAny(f, tree.ignore)) {
      const pat = tree.ignore.find((p) => !p.startsWith('!') && matchesAny(f, [p]));
      if (!ignoredBy.has(pat)) ignoredBy.set(pat, []);
      ignoredBy.get(pat).push(f);
    } else {
      files.push(f);
    }
  }
  const ignored = [...ignoredBy].sort(([a], [b]) => (a < b ? -1 : 1)).map(([pattern, list]) => ({ pattern, count: list.length, files: list }));

  const nodes = {};
  const edges = [];
  const unresolved = [];
  const add = (from, to, type, at, extra, confidence, producer = 'core') =>
    edges.push({ from, to, type, at, ...(extra || {}), producer, confidence: confidence ?? CORE_CONFIDENCE[type] ?? 1 });

  for (const f of files) {
    const { section } = classify(tree, f);
    nodes[f] = { kind: 'file', section: section || null, lang: languageOf(f).lang };
  }

  const resolveAll = createResolver(root, files, tree.aliases, settings.platform_variants);
  const classifier = createClassifier({ files, attrs: readAttributes(root, files), workspaces: workspaceDirs(root, all) });

  // ----- First pass: one read state per file. -----
  const texts = new Map(); // files the core scanners read: full text
  const unread = (f, reason) => {
    nodes[f].read = 'unread';
    nodes[f].reason = reason;
  };
  for (const f of files) {
    const n = nodes[f];
    const { extractor } = languageOf(f);
    if (isSecretPath(f)) {
      unread(f, 'secret-never-read');
      continue;
    }
    const abs = join(root, f);
    // Evidence from the path alone (ignore rules, attributes, vendoring proof)
    // explains a skip better than a size or encoding limit does.
    const byPath = classifier(f, {});
    const physical = (reason) => unread(f, byPath.decision === 'skip' ? byPath.reason : reason);
    let st;
    try {
      st = statSync(abs);
    } catch {
      physical('unreadable');
      continue;
    }
    if (!st.isFile()) {
      physical('not-a-regular-file');
      continue;
    }
    if (st.size > MAX_SCAN_BYTES) {
      physical('too-large');
      continue;
    }
    let buf;
    try {
      buf = extractor ? readFileSync(abs) : readHead(abs);
    } catch {
      physical('unreadable');
      continue;
    }
    if (isBinary(buf)) {
      physical('binary');
      continue;
    }
    const text = decodeUtf8(buf, !extractor && st.size > buf.length);
    if (text === null) {
      physical('invalid-utf8');
      continue;
    }
    const cls = classifier(f, { head: text.slice(0, 4096), text: extractor ? text : null });
    if (cls.tags.length) n.tags = cls.tags;
    if (cls.evidence.length) n.evidence = cls.evidence;
    if (cls.decision === 'skip') {
      unread(f, cls.reason);
    } else if (extractor) {
      n.read = 'syntactic';
      n.extractor = 'core';
      texts.set(f, text);
    } else {
      n.read = 'text-only';
      n.reason = 'no-extractor-for-language';
    }
  }

  // An extractor that throws on a file marks it "extractor-error" instead of
  // stopping the build or leaving the file looking scanned.
  // FACTORY_FAULT=extract:<path> plants such a throw (tests only).
  const fault = (process.env.FACTORY_FAULT || '').startsWith('extract:') ? process.env.FACTORY_FAULT.slice(8) : null;
  const failed = new Set();
  const guard = (file, fn) => {
    if (failed.has(file)) return;
    try {
      if (file === fault) throw new Error('planted fault');
      fn();
    } catch {
      failed.add(file);
      unread(file, 'extractor-error');
      delete nodes[file].extractor;
    }
  };

  const parsed = [];
  for (const [f, raw] of texts) {
    if (!CODE_EXT.test(f)) continue;
    const p = { file: f, code: '', lineOf: () => 1, imports: new Map(), consts: new Map(), routing: { defs: [], uses: [], consumed: new Set() } };
    guard(f, () => {
      p.code = stripComments(raw);
      p.lineOf = lineIndex(p.code);
    });
    if (!failed.has(f)) parsed.push(p);
  }
  const live = () => parsed.filter((p) => !failed.has(p.file));

  // Imports. A computed path, or a relative path that names no file, is
  // recorded as unresolved: the file is then "partial", never complete.
  for (const p of live()) {
    guard(p.file, () => {
      let inString = null; // built only when needed
      const quoted = (offset) => (inString ||= stringSpans(p.code))(offset);
      for (const imp of findImports(p.code, p.lineOf)) {
        const targets = resolveAll(p.file, imp.spec);
        if (!targets.length && imp.spec.startsWith('.') && !quoted(imp.offset)) {
          unresolved.push({ from: p.file, kind: 'unresolved-import', at: `${p.file}:${imp.line}`, detail: imp.spec, producer: 'core' });
        }
        for (const target of targets) {
          if (target !== p.file) add(p.file, target, 'imports', `${p.file}:${imp.line}`);
        }
      }
      DYNAMIC_IMPORT.lastIndex = 0;
      let m;
      while ((m = DYNAMIC_IMPORT.exec(p.code))) {
        if (quoted(m.index)) continue;
        unresolved.push({ from: p.file, kind: 'dynamic-import', at: `${p.file}:${p.lineOf(m.index)}`, producer: 'core' });
      }
    });
  }

  // Manual mocks stand in for the real module and must change with it.
  for (const [mock, real] of mockTargets(files)) add(mock, real, 'mocks', `${mock}:1`);

  // ----- Routes -----
  // Each file: its routers, the routes they define, and what they mount where.
  for (const p of live()) {
    guard(p.file, () => {
      p.imports = importTable(p.code);
      p.consts = findStringConstants(p.code);
      p.routing = findRouting(p.code, p.lineOf);
    });
  }
  const byFile = new Map(live().map((p) => [p.file, p]));
  const resolveImport = (p, local) => {
    const imp = p.imports.get(local);
    return imp ? resolveAll(p.file, imp.spec) : [];
  };

  // Mounts between files: parent.use('/prefix', childRouter).
  const mounts = []; // { parent, child, prefix }
  for (const p of live()) {
    if (TEST_PATH.test(p.file)) continue; // a test mounting a router is not the app
    guard(p.file, () => {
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
    });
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
  const indexRoute = (pattern, file) => {
    if (!routeIndex.has(pattern)) routeIndex.set(pattern, { id: `route:${pattern}`, segs: pattern.split('/').filter(Boolean), files: new Set() });
    routeIndex.get(pattern).files.add(file);
  };
  for (const p of live()) {
    if (TEST_PATH.test(p.file)) continue; // mock servers in tests are not the app's routes
    guard(p.file, () => {
      for (const d of p.routing.defs) {
        for (const fp of filePrefixes(p.file)) {
          for (const lp of localPrefixes(p.routing.uses, d.recv)) {
            const pattern = d.path === '*' ? normalizeRoute(joinPath(joinPath(fp, lp), '*')) : normalizeRoute(joinPath(joinPath(fp, lp), d.path));
            const id = `route:${pattern}`;
            nodes[id] ||= { kind: 'route', methods: [] };
            if (!nodes[id].methods.includes(d.method)) nodes[id].methods.push(d.method);
            indexRoute(pattern, p.file);
            add(p.file, id, 'defines', `${p.file}:${d.line}`, { method: d.method });
          }
        }
      }
    });
  }

  // Calls by text name (RPC handlers, IPC, modals, feature flags). A caller is
  // linked only to a handler of the same kind and name.
  for (const p of live()) {
    guard(p.file, () => {
      const { defines, calls } = findKeys(p.code, p.lineOf);
      for (const d of defines) {
        const id = `key:${d.kind}:${d.key}`;
        nodes[id] ||= { kind: 'key' };
        add(p.file, id, 'defines', `${p.file}:${d.line}`, undefined, 0.9);
      }
      for (const c of calls) {
        const id = `key:${c.kind}:${c.key}`;
        nodes[id] ||= { kind: 'key' };
        add(p.file, id, 'calls', `${p.file}:${c.line}`, undefined, 0.8);
      }
    });
  }

  // Environment variables.
  for (const p of live()) {
    guard(p.file, () => {
      for (const e of findEnv(p.code, p.lineOf)) {
        const id = `env:${e.name}`;
        nodes[id] ||= { kind: 'env' };
        add(p.file, id, 'reads', `${p.file}:${e.line}`);
      }
    });
  }
  // Only example env files are read. A real .env holds secrets and is never opened.
  for (const [f, text] of texts) {
    if (!/(^|\/)\.env\.(example|sample|template)$/.test(f)) continue;
    guard(f, () => {
      const lineOf = lineIndex(text);
      const re = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm;
      let m;
      while ((m = re.exec(text))) {
        const id = `env:${m[1]}`;
        nodes[id] ||= { kind: 'env' };
        add(f, id, 'declares', `${f}:${lineOf(m.index)}`);
      }
    });
  }

  // Database tables.
  for (const [f, text] of texts) {
    if (f.endsWith('.prisma')) {
      guard(f, () => {
        const lineOf = lineIndex(text);
        for (const t of findPrismaModels(text, lineOf)) {
          const id = `table:${t.table}`;
          nodes[id] ||= { kind: 'table' };
          add(f, id, 'declares', `${f}:${t.line}`);
        }
      });
    } else if (f.endsWith('.sql')) {
      guard(f, () => {
        const lineOf = lineIndex(text);
        const seen = new Set();
        for (const t of findSqlTables(text, lineOf)) {
          if (seen.has(t.table)) continue;
          seen.add(t.table);
          const id = `table:${t.table}`;
          nodes[id] ||= { kind: 'table' };
          add(f, id, 'uses-table', `${f}:${t.line}`);
        }
      });
    }
  }
  for (const p of live()) {
    guard(p.file, () => {
      const seen = new Set();
      for (const t of findTableUses(p.code, p.lineOf)) {
        const key = `${t.table}:${t.line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const id = `table:${t.table}`;
        nodes[id] ||= { kind: 'table' };
        add(p.file, id, 'uses-table', `${p.file}:${t.line}`);
      }
    });
  }

  // Events.
  for (const p of live()) {
    guard(p.file, () => {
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
    });
  }

  // ----- Packs -----
  // Every pack sees the same core view, so pack order never changes the result.
  const readCache = new Map();
  const snapshot = {};
  const ctx = {
    root,
    files: Object.freeze([...files]),
    settings,
    // A frozen snapshot of the core map, made once on first use.
    get nodes() {
      return (snapshot.nodes ||= Object.freeze(Object.fromEntries(Object.entries(nodes).map(([id, n]) => [id, Object.freeze(structuredClone(n))]))));
    },
    get edges() {
      return (snapshot.edges ||= Object.freeze(edges.map((e) => Object.freeze({ ...e }))));
    },
    isNode: (id) => Object.hasOwn(nodes, id),
    isTest: (f) => TEST_PATH.test(f),
    resolve: (from, spec) => resolveAll(from, spec),
    // Text of a file, with the same limits as the core scanners. null when the
    // file is unread (secret, too large, binary, not UTF-8, vendored...).
    read(f) {
      if (texts.has(f)) return texts.get(f);
      if (readCache.has(f)) return readCache.get(f);
      let out = null;
      const n = nodes[f];
      if (n?.kind === 'file' && n.read !== 'unread') {
        try {
          const buf = readFileSync(join(root, f));
          if (buf.length <= MAX_SCAN_BYTES && !isBinary(buf)) out = decodeUtf8(buf);
        } catch {
          out = null;
        }
      }
      readCache.set(f, out);
      return out;
    },
    // Comment-stripped JS/TS code (line numbers kept), as the core scanners saw it.
    code: (f) => byFile.get(f)?.code ?? null,
    lineOf: (f) => byFile.get(f)?.lineOf ?? null,
  };
  const { report: packReport, outputs } = runPacks(packs, ctx, settings);
  for (const { pack, producer, out } of outputs) {
    const row = packReport.find((r) => r.id === pack.id);
    const clash = Object.entries(out.nodes).find(([id, n]) => nodes[id] && nodes[id].kind !== n.kind);
    if (clash) {
      Object.assign(row, { status: 'error', error: `node ${clash[0]} is a ${nodes[clash[0]].kind}, the pack says ${clash[1].kind}` });
      delete row.counts;
      continue;
    }
    for (const [id, n] of Object.entries(out.nodes)) {
      if (!nodes[id]) nodes[id] = structuredClone(n);
      else {
        for (const [k, v] of Object.entries(n)) if (!(k in nodes[id])) nodes[id][k] = structuredClone(v);
        if (Array.isArray(n.methods)) nodes[id].methods = [...new Set([...(nodes[id].methods || []), ...n.methods])];
      }
    }
    for (const e of out.edges) {
      edges.push(e);
      if (e.type === 'defines' && e.to.startsWith('route:')) indexRoute(e.to.slice(6), e.from);
    }
    for (const [f, c] of Object.entries(out.coverage)) {
      if (!stronger(c.read, nodes[f].read)) continue;
      nodes[f].read = c.read;
      nodes[f].extractor = producer;
      if (c.read === 'precise' || c.read === 'syntactic') delete nodes[f].reason;
      else nodes[f].reason = c.reason;
    }
    unresolved.push(...out.unresolved);
  }

  // ----- Route callers (after packs, so routes a pack defines are linked too) -----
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
    for (const p of live()) {
      guard(p.file, () => {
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
            add(p.file, r.id, 'calls', `${p.file}:${u.line}`, undefined, u.mode === 'suffix' ? 0.7 : 0.9);
          }
        }
      });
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
        add(id, rid, 'calls', 'factory/map/consumers.json', undefined, 1, 'consumers');
      } else {
        add(id, target, 'uses', 'factory/map/consumers.json', undefined, 1, 'consumers');
      }
    }
  }
  const declared = readJson(configPath(root, 'map', 'declared.json')) || [];
  for (const d of declared) {
    add(d.from, d.to, 'declared', 'factory/map/declared.json', d.why ? { why: d.why } : undefined, 1, 'declared');
  }

  // ----- Partial flags: what could not be followed in each file -----
  const ukey = (u) => `${u.from}\0${u.at}\0${u.kind}\0${u.detail || ''}\0${u.producer}`;
  const unres = [...new Map(unresolved.map((u) => [ukey(u), u])).values()].sort((a, b) => (ukey(a) < ukey(b) ? -1 : 1));
  for (const u of unres) {
    const n = nodes[u.from];
    if (n?.kind !== 'file') continue;
    n.partial = [...new Set([...(n.partial || []), u.kind])].sort();
  }

  // Deterministic output.
  for (const n of Object.values(nodes)) if (n.methods) n.methods.sort();
  const sortedNodes = Object.fromEntries(Object.entries(nodes).sort(([a], [b]) => (a < b ? -1 : 1)));
  const key = (e) => `${e.from}\0${e.to}\0${e.type}\0${e.at}\0${e.method || ''}`;
  // The same link from two producers is kept once: the surer one, then core first.
  const best = new Map();
  for (const e of edges) {
    const k = key(e);
    const prev = best.get(k);
    if (!prev || e.confidence > prev.confidence || (e.confidence === prev.confidence && e.producer < prev.producer)) best.set(k, e);
  }
  const unique = [...best.values()].sort((a, b) => (key(a) < key(b) ? -1 : 1));

  const map = { version: 2, nodes: sortedNodes, edges: unique, unresolved: unres, packs: packReport };
  const coverage = { ...buildCoverage(map, ignored, settings), classifier_version: CLASSIFIER_VERSION };
  return { map, coverage };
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

export function coverageFile(root) {
  return configPath(root, 'map', 'coverage.json');
}

export function readMap(root) {
  const m = readJson(mapFile(root));
  if (!m) throw new Error('No factory/map/map.json yet. Run "factory map build".');
  return m;
}

export function readCoverage(root) {
  return readJson(coverageFile(root)) || null;
}
