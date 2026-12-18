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

import { closeSync, lstatSync, openSync, readFileSync, readSync, readlinkSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import { configPath, listFiles, readJson } from '../repo.js';
import { matchesAny } from '../glob.js';
import { isSecretPath } from '../scope.js';
import { classify, loadSections } from '../sections.js';
import { CODE_EXT, lineIndex, stringSpans, stripComments } from './source.js';
import { createResolver, mockTargets, targetsOf, TEST_PATH } from './packages.js';
import { createExportResolver, exportRecord } from './exports.js';
import { findKeys } from './keys.js';
import { CLASSIFIER_VERSION, createClassifier, readAttributes, workspaceDirs } from './classify.js';
import { HEAD_BYTES, MAX_SCAN_BYTES, belowSyntactic, buildCoverage, decodeUtf8, isBinary, languageOf, readText, stronger } from './coverage.js';
import { PACKS, runPacks } from './packs/index.js';
import {
  DEFAULT_IGNORED_EVENTS,
  findEnv,
  findDynamicImports,
  findEvents,
  findGlobImports,
  findImports,
  findLoaders,
  findPrismaModels,
  findMockCalls,
  findReferencePaths,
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
  MAX_TARGETS,
  REST,
} from './extract.js';

// The factory's own outputs (map, coverage, ranker, caches) are never part of
// the map, or it could never be up to date with itself.
const MAP_OUTPUTS = /^(?:factory\/map|\.factory)\//;

// How sure the core scanners are of each kind of link.
const CORE_CONFIDENCE = { imports: 1, mocks: 1, defines: 1, reads: 1, declares: 1, 'uses-table': 0.9, emits: 0.8, listens: 0.8 };
// How surely a named import's link was resolved, surest first.
const RES_ORDER = ['exact', 'namespace', 'ambiguous', 'syntactic-fallback'];
// What a URL in code can reach: an HTTP route, or a UI page (kept apart: a page
// and an API route may share a path).
const ROUTE_ID = /^(?:route|page):/;
const MIGRATION = /(?:^|\/)migrations?\//;

const isDir = (abs) => {
  try {
    return statSync(abs).isDirectory();
  } catch {
    return false;
  }
};

function readHead(abs) {
  const fd = openSync(abs, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    return buf.subarray(0, readSync(fd, buf, 0, HEAD_BYTES, 0));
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
  const all = listFiles(root, []).filter((f) => !MAP_OUTPUTS.test(f));
  const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
  const ignoredEvents = settings.ignored_events || DEFAULT_IGNORED_EVENTS;

  // Ignored files are listed in coverage.json, never silently dropped.
  const files = [];
  const ignoredBy = new Map();
  for (const f of all) {
    if (matchesAny(f, tree.ignore)) {
      const pat = tree.ignore.find((p) => matchesAny(f, [p]));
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

  // The passes and the packs ask the same (file, path) questions over and over
  // (each import, mount and URL constant), so each is resolved once. Frozen: a
  // pack can never change the core's answer.
  const resolveSpec = createResolver(root, files, tree.aliases, settings.platform_variants);
  const resolved = new Map(); // from -> spec -> files
  const resolveAll = (from, spec) => {
    const byFrom = resolved.get(from) || resolved.set(from, new Map()).get(from);
    if (!byFrom.has(spec)) {
      // An import of an alias reaches the file it links to as well.
      const r = resolveSpec(from, spec);
      byFrom.set(spec, Object.freeze(r.length ? [...new Set(r.flatMap((f) => (symlinks.has(f) ? [f, symlinks.get(f)] : [f])))] : r));
    }
    return byFrom.get(spec);
  };
  const classifier = createClassifier({ files, attrs: readAttributes(root, files), workspaces: workspaceDirs(root, all) });

  // ----- First pass: one read state per file. -----
  const texts = new Map(); // files the core scanners read: full text
  const listed = new Set(files);
  const symlinks = new Map(); // alias -> the file it links to
  const unread = (f, reason) => {
    nodes[f].read = 'unread';
    nodes[f].reason = reason;
  };
  for (const f of files) {
    const { lang, extractor } = languageOf(f);
    const n = (nodes[f] = { kind: 'file', section: classify(tree, f).section || null, lang });
    if (isSecretPath(f)) {
      unread(f, 'secret-never-read');
      continue;
    }
    const abs = join(root, f);
    // Evidence from the path alone (attributes, vendoring proof) explains a
    // skip better than a size or encoding limit does.
    const physical = (reason) => {
      const byPath = classifier(f, {});
      unread(f, byPath.decision === 'skip' ? byPath.reason : reason);
    };
    let st;
    try {
      st = lstatSync(abs);
    } catch {
      physical('unreadable');
      continue;
    }
    if (!st.isFile()) {
      // A link is never followed: it could lead to a real .env or out of the
      // repo. Its target is named only when it stays inside the repo. A link
      // to a mapped regular file that is no secret is an alias of it: the
      // target is read as itself, and the alias links to it.
      const to = st.isSymbolicLink() ? relative(root, resolve(dirname(abs), readlinkSync(abs))).replace(/\\/g, '/') : '';
      const inside = to && !/^\.\.(\/|$)/.test(to) && !isAbsolute(to);
      if (inside && listed.has(to) && !isSecretPath(to) && lstatSync(join(root, to)).isFile()) {
        n.read = 'alias';
        n.link = to;
        symlinks.set(f, to);
        continue;
      }
      physical(st.isSymbolicLink() && isDir(abs) ? 'symlink-dir' : 'not-a-regular-file');
      if (inside) n.link = to;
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
    const cls = classifier(f, { head: text.slice(0, 4096), text: extractor === 'core' ? text : null });
    if (cls.tags.length) n.tags = cls.tags;
    if (cls.evidence.length) n.evidence = cls.evidence;
    if (cls.decision === 'skip') {
      unread(f, cls.reason);
    } else if (extractor) {
      n.read = extractor === 'data' ? 'data' : 'syntactic';
      if (extractor === 'core') n.extractor = 'core';
      texts.set(f, text);
    } else {
      n.read = 'text-only';
      n.reason = 'no-extractor-for-language';
    }
  }

  // An extractor that throws on a file marks it "extractor-error" instead of
  // stopping the build or leaving the file looking scanned.
  // FACTORY_FAULT=extract:<path> plants such a throw (tests only).
  const fault = /^extract:(.*)/.exec(process.env.FACTORY_FAULT || '')?.[1];
  const failed = new Set();
  const guard = (file, fn) => {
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
    const p = { file: f };
    guard(f, () => {
      p.code = stripComments(raw);
      p.lineOf = lineIndex(p.code);
    });
    if (!failed.has(f)) parsed.push(p);
  }
  const live = () => parsed.filter((p) => !failed.has(p.file));

  // What each file exports, so a named import is linked to the file that
  // defines the name, not only to the barrel it was imported through.
  const exportsOf = new Map();
  for (const p of live()) {
    guard(p.file, () => {
      p.allImports = importTable(p.code);
      p.imports = new Map([...p.allImports].filter(([, i]) => !i.type));
      exportsOf.set(p.file, exportRecord(p.code, p.imports));
    });
  }
  const resolveExport = createExportResolver((f) => (failed.has(f) ? undefined : exportsOf.get(f)), resolveAll);

  // Imports. A computed path, or a relative path that names no file, is
  // recorded as unresolved: the file is then "partial", never complete.
  // A named import gets one link per defining file ({ res, and names and via
  // when it went through a barrel or was not followed exactly});
  // the link to a barrel that only passes the names on stays, marked weak. A
  // name that cannot be followed links to the barrel itself, with the reason.
  for (const p of live()) {
    guard(p.file, () => {
      let inString = null; // built only when needed
      const quoted = (offset) => (inString ||= stringSpans(p.code))(offset);
      for (const imp of [...findImports(p.code, p.lineOf), ...findMockCalls(p.code, p.lineOf), ...findReferencePaths(texts.get(p.file), p.lineOf, /\.(?:vue|svelte)$/.test(p.file))]) {
        const found = resolveAll(p.file, imp.spec);
        // A reason means the resolver knows the path is ours (a relative path,
        // a workspace package, a generated file) and still found no file.
        if (!found.length && (imp.spec.startsWith('.') || found.reason) && !quoted(imp.offset)) {
          unresolved.push({ from: p.file, kind: 'unresolved-import', at: `${p.file}:${imp.line}`, detail: imp.spec, ...(found.reason ? { reason: found.reason } : {}), producer: 'core' });
        }
        const targets = found.filter((t) => t !== p.file).sort();
        const at = `${p.file}:${imp.line}`;
        if (!imp.names) {
          for (const t of targets) add(p.file, t, imp.type || 'imports', at);
          continue;
        }
        const links = new Map(); // defining file -> { names, res, via, reason }
        for (const t of targets) {
          if (symlinks.has(t)) continue; // the names are followed in the file it links to
          for (const name of imp.names) {
            const r = resolveExport(t, name);
            for (const [file, d] of r.defs || [[t, { res: 'syntactic-fallback', via: [], reason: r.fallback }]]) {
              const l = links.get(file);
              if (!l) links.set(file, { names: [name], ...d, unfollowed: d.reason ? [name] : [] });
              else {
                l.names.push(name);
                // A name not followed stays visible on the link a followed name made.
                if (d.reason) {
                  l.unfollowed.push(name);
                  l.reason ||= d.reason;
                }
                if (RES_ORDER.indexOf(d.res) < RES_ORDER.indexOf(l.res)) Object.assign(l, { res: d.res, via: d.via });
              }
            }
          }
        }
        for (const t of targets) if (!links.has(t)) add(p.file, t, 'imports', at, { weak: true });
        for (const [file, l] of links) {
          if (file === p.file) continue;
          // A plain import of the file that defines the names needs no detail.
          const plain = l.res === 'exact' && !l.via.length && !l.reason;
          const mixed = l.reason && l.res !== 'syntactic-fallback';
          add(p.file, file, 'imports', at, plain ? { res: l.res } : { names: [...new Set(l.names)].sort(), res: l.res, ...(l.via.length ? { via: l.via } : {}), ...(l.reason ? { reason: l.reason } : {}), ...(mixed ? { unfollowed: [...new Set(l.unfollowed)].sort() } : {}) });
        }
      }
      // A loader whose path folds to one value is linked like an import.
      const folded = new Set();
      for (const l of findLoaders(p.code, p.lineOf, { file: p.file, imports: p.allImports, resolve: (spec) => resolveAll(p.file, spec) })) {
        const at = `${p.file}:${l.line}`;
        folded.add(l.offset);
        if (l.dynamic) {
          unresolved.push({ from: p.file, kind: 'dynamic-import', at, ...(l.pattern ? { detail: l.pattern } : {}), producer: 'core' });
          continue;
        }
        const found = resolveAll(p.file, l.spec);
        if (!found.length && (l.spec.startsWith('.') || found.reason)) unresolved.push({ from: p.file, kind: 'unresolved-import', at, detail: l.spec, producer: 'core' });
        for (const t of found) if (t !== p.file) add(p.file, t, 'imports', at);
      }
      for (const d of findDynamicImports(p.code, p.lineOf)) {
        if (!quoted(d.offset) && !folded.has(d.offset)) unresolved.push({ from: p.file, kind: 'dynamic-import', at: `${p.file}:${d.line}`, producer: 'core' });
      }
      // A glob pattern relative to the file, or to the root with '/' (Vite's
      // project root, taken as the repository's). One that matches nothing (a
      // typo) or is not a path (an alias) is unresolved.
      for (const gl of findGlobImports(p.code, p.lineOf)) {
        if (quoted(gl.offset)) continue;
        const at = `${p.file}:${gl.line}`;
        if (!gl.patterns) {
          unresolved.push({ from: p.file, kind: 'dynamic-import', at, producer: 'core' });
          continue;
        }
        const pats = gl.patterns.flatMap(braces).map((g) => {
          const [, not, pat] = /^(!?)(.*)$/.exec(g);
          return not + (pat.startsWith('.') ? posix.join(posix.dirname(p.file), pat) : pat.startsWith('/') ? pat.slice(1) : '\0');
        });
        const hits = files.filter((f) => f !== p.file && matchesAny(f, pats) && (!gl.test || gl.test.test(`./${posix.relative(posix.join(posix.dirname(p.file), gl.dir), f)}`)));
        if (!hits.length || pats.includes('\0')) unresolved.push({ from: p.file, kind: 'unresolved-import', at, detail: gl.patterns.join(', '), producer: 'core' });
        for (const t of hits) add(p.file, t, 'imports', at);
      }
    });
  }

  exportsOf.clear(); // only the import links need it
  for (const [alias, to] of symlinks) add(alias, to, 'imports', `${alias}:1`);

  // Manual mocks stand in for the real module and must change with it.
  for (const [mock, real] of mockTargets(files)) add(mock, real, 'mocks', `${mock}:1`);

  // What a package.json runs: its entry fields (main, bin, exports...) and the
  // files a script starts with node (tsx, ts-node, nodemon, bun), from its folder.
  for (const f of files) {
    if (posix.basename(f) !== 'package.json' || nodes[f].read === 'unread') continue;
    const text = readText(join(root, f));
    let pj;
    try {
      pj = JSON.parse(text);
    } catch {
      continue;
    }
    if (!pj || typeof pj !== 'object') continue;
    const lineOf = lineIndex(text);
    const entries = [...['main', 'module', 'browser', 'types', 'typings', 'source'].map((k) => pj[k]), pj.bin, pj.exports].flatMap(targetsOf);
    const scripts = Object.values(pj.scripts || {}).filter((v) => typeof v === 'string');
    const run = scripts.flatMap((cmd) => cmd.split(/&&|\|\||[;|]/).flatMap((seg) => {
      const words = seg.trim().split(/\s+/).filter((w) => !/^\w+=/.test(w));
      return /^(?:node|tsx|ts-node|ts-node-dev|nodemon|bun|babel-node)$/.test(words[0]) ? words.slice(1).filter((w) => !w.startsWith('-')).map((w) => [w, cmd]) : [];
    }));
    for (const [path, value] of [...entries.map((e) => [e, e]), ...run]) {
      if (typeof path !== 'string' || path.includes('*')) continue;
      const at = `${f}:${lineOf(Math.max(0, text.indexOf(JSON.stringify(value))))}`;
      for (const t of resolveAll(f, path.startsWith('.') ? path : `./${path}`)) if (t !== f) add(f, t, 'runs', at);
    }
  }

  // A serverless or SAM function names its handler as path/file.export (a
  // Python module may be dotted), from the config's folder or a CodeUri in it.
  for (const f of files) {
    if (!/(?:^|\/)(?:serverless|template)\.ya?ml$/.test(f) || nodes[f].read === 'unread') continue;
    const text = readText(join(root, f)) ?? '';
    const lineOf = lineIndex(text);
    const uris = ['', ...[...text.matchAll(/^\s*CodeUri:\s*['"]?([\w./-]+)['"]?\s*$/gm)].map((m) => m[1])];
    for (const m of text.matchAll(/^\s*(?:-\s*)?[Hh]andler:\s*['"]?([\w./-]+)\.\w+['"]?[ \t]*$/gm)) {
      const at = `${f}:${lineOf(m.index + m[0].search(/\S/))}`;
      const hits = new Set(uris.flatMap((u) => [m[1], m[1].replace(/\./g, '/')].flatMap((b) => ['.js', '.mjs', '.cjs', '.ts', '.py'].map((x) => posix.join(posix.dirname(f), u, b + x)))).filter((c) => nodes[c]?.kind === 'file'));
      if (!hits.size) unresolved.push({ from: f, kind: 'unresolved-import', at, detail: m[1], producer: 'core' });
      for (const t of hits) add(f, t, 'runs', at);
    }
  }

  // An HTML page loads its scripts like imports; '/x' is from its folder (Vite's root).
  for (const f of files) {
    if (!/\.html?$/.test(f) || nodes[f].read === 'unread') continue;
    const text = readText(join(root, f)) ?? '';
    const lineOf = lineIndex(text);
    for (const m of text.matchAll(/<(?:script\b[^>]*?\ssrc|link\b(?=[^>]*\brel\s*=\s*['"]?modulepreload)[^>]*?\shref)\s*=\s*(['"])([^'"]+)\1/gi)) {
      const spec = m[2].replace(/[?#].*$/, '');
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(spec)) continue;
      for (const t of resolveAll(f, spec.startsWith('.') ? spec : `./${spec.replace(/^\//, '')}`)) add(f, t, 'imports', `${f}:${lineOf(m.index)}`);
    }
  }

  // ----- Routes -----
  // Each file: its routers, the routes they define, and what they mount where.
  for (const p of live()) {
    guard(p.file, () => {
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

  // A router in a Next.js catch-all handler (app/api/x/[...r]/route.ts) answers
  // under that folder's URL, unless its own path is already there or a
  // next.config rewrite (/v1/:path* -> /api/v1/:path*) brings it there.
  const rewrites = new Map(); // app folder -> [[source prefix, destination prefix]]
  const within = (x, base) => base === '' || x === base || x.startsWith(`${base}/`);
  const underFolder = (file, path) => {
    const m = /^(?:(.*?)\/)?(?:src\/)?app\/((?:[^/]+\/)*?)\[\[?\.\.\.[^\]/]+\]\]?\/route\.[cm]?[jt]sx?$/.exec(file);
    if (!m) return path;
    const folder = m[2].split('/').filter((s) => s && !/^\(.*\)$/.test(s)).map((s) => (/^\[.*\]$/.test(s) ? '/:param' : `/${s}`)).join('');
    if (!rewrites.has(m[1])) {
      const text = texts.get(['js', 'mjs', 'cjs', 'ts', 'mts'].map((x) => posix.join(m[1] || '', `next.config.${x}`)).find((f) => texts.has(f))) || '';
      const found = text.matchAll(/\bsource\s*:\s*(['"`])(\/[^'"`:*]*)[^'"`]*\1[\s\S]{0,400}?\bdestination\s*:\s*(['"`])(\/[^'"`:*]*)/g);
      rewrites.set(m[1], [...found].map((r) => [r[2].replace(/\/$/, ''), r[4].replace(/\/$/, '')]));
    }
    const moved = rewrites.get(m[1]).some(([from, to]) => within(path, from) && within(to + path.slice(from.length), folder));
    return within(path, folder) || moved ? path : normalizeRoute(joinPath(folder, path));
  };
  const routeIndex = new Map(); // id -> { segs, id, files:Set }
  const indexRoute = (id, file) => {
    if (!routeIndex.has(id)) routeIndex.set(id, { id, segs: id.slice(id.indexOf(':') + 1).split('/').filter(Boolean), files: new Set() });
    routeIndex.get(id).files.add(file);
  };
  for (const p of live()) {
    if (TEST_PATH.test(p.file)) continue; // mock servers in tests are not the app's routes
    guard(p.file, () => {
      for (const d of p.routing.defs) {
        for (const fp of filePrefixes(p.file)) {
          for (const lp of localPrefixes(p.routing.uses, d.recv)) {
            const pattern = underFolder(p.file, d.path === '*' ? normalizeRoute(joinPath(joinPath(fp, lp), '*')) : normalizeRoute(joinPath(joinPath(fp, lp), d.path)));
            const id = `route:${pattern}`;
            nodes[id] ||= { kind: 'route', methods: [] };
            if (!nodes[id].methods.includes(d.method)) nodes[id].methods.push(d.method);
            indexRoute(id, p.file);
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

  // Database tables. A Prisma client call names a model: it uses the model's table.
  const modelTables = new Map();
  for (const [f, text] of texts) {
    if (f.endsWith('.prisma')) {
      guard(f, () => {
        const lineOf = lineIndex(text);
        for (const t of findPrismaModels(text, lineOf)) {
          modelTables.set(t.model, t.table);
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
      for (const t of findTableUses(p.code, p.lineOf, MIGRATION.test(p.file))) {
        const key = `${t.table}:${t.line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const id = `table:${(t.prisma && modelTables.get(t.table)) || t.table}`;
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
    resolve: resolveAll,
    // Text of a file, with the same limits as the core scanners. null when the
    // file is unread (secret, too large, binary, not UTF-8, vendored...).
    read(f) {
      if (texts.has(f)) return texts.get(f);
      if (!readCache.has(f)) readCache.set(f, nodes[f]?.kind === 'file' && !['unread', 'alias'].includes(nodes[f].read) ? readText(join(root, f)) : null);
      return readCache.get(f);
    },
    // Comment-stripped JS/TS code (line numbers kept), as the core scanners saw it.
    code: (f) => byFile.get(f)?.code ?? null,
    lineOf: (f) => byFile.get(f)?.lineOf ?? null,
    imports: (f) => byFile.get(f)?.allImports ?? null,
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
      if (e.type === 'defines' && ROUTE_ID.test(e.to)) indexRoute(e.to, e.from);
    }
    for (const [f, c] of Object.entries(out.coverage)) {
      // A language pack that could not parse a file knows more than "no extractor".
      const truer = belowSyntactic(c.read) && nodes[f].reason === 'no-extractor-for-language';
      if (!stronger(c.read, nodes[f].read) && !truer) continue;
      nodes[f].read = c.read;
      nodes[f].extractor = producer;
      if (belowSyntactic(c.read)) nodes[f].reason = c.reason;
      else delete nodes[f].reason;
    }
    unresolved.push(...out.unresolved);
  }

  // ----- Route callers (after packs, so routes a pack defines are linked too) -----
  // Callers: strings and constants that name one of our routes.
  // A catch-all route ("*") would match every URL, so callers are never linked to it.
  const routeList = [...routeIndex.values()].filter((r) => r.segs.length && !r.segs.includes('*'));
  if (routeList.length) {
    // An exact URL only fits a route with as many segments whose first one is
    // the same or a parameter, so it is tested against those alone.
    const exact = Map.groupBy(routeList, (r) => `${r.segs.length}/${r.segs[0]}`);
    const rests = routeList.filter((r) => r.segs.at(-1) === REST); // catch-alls fit longer URLs
    const candidates = (u) => {
      if (u.mode !== 'exact') return routeList;
      const same = exact.get(`${u.segs.length}/${u.segs[0]}`) || [];
      return [...same, ...(u.segs[0] === ':param' ? [] : exact.get(`${u.segs.length}/:param`) || []), ...rests];
    };
    // Next.js pages and handlers answer inside their own app: a relative URL in
    // a file of one app never links to another app's routes. A shared package
    // outside every app, or a URL on an unknown base (`${WEBAPP_URL}/x`), may
    // reach any app.
    const appsOf = new Map(); // route id -> its definers' Next.js apps; null when one is no app
    for (const e of edges) {
      if (e.type !== 'defines' || !ROUTE_ID.test(e.to)) continue;
      const s = appsOf.get(e.to);
      appsOf.set(e.to, s === null || !e.app ? null : new Set([...(s || []), e.app]));
    }
    const apps = new Set([...appsOf.values()].flatMap((s) => (s ? [...s] : [])));
    const appOf = (file) => [...apps].filter((a) => a === '.' || file.startsWith(`${a}/`)).sort((a, b) => b.length - a.length)[0];
    const inScope = (r, file, u) => {
      const s = appsOf.get(r.id);
      if (u.mode === 'suffix' || !s) return true;
      const own = appOf(file);
      return !own || s.has(own);
    };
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
          const at = `${p.file}:${u.line}`;
          const hits = matchRoutes(candidates(u), u).filter((r) => !r.files.has(p.file) && inScope(r, p.file, u));
          // From a shared package, a path several apps serve is any one of them.
          const servers = (r) => (u.mode === 'exact' && !appOf(p.file) && appsOf.get(r.id)?.size) || 1;
          const reach = hits.reduce((n, r) => n + servers(r), 0);
          if (u.base && hits.length) {
            unresolved.push({ from: p.file, kind: 'ambiguous-call', at, candidates: hits.length, detail: `base URL ${u.base} is computed: could reach ${hits.length} route(s) (${u.path}): unknown, check`, producer: 'core' });
          } else if (reach > MAX_TARGETS || reach > hits.length) {
            unresolved.push({ from: p.file, kind: 'ambiguous-call', at, candidates: reach, detail: `could reach ${reach} routes (${u.path}${reach > hits.length ? ', served by several apps' : ''}): unknown, check`, producer: 'core' });
          } else for (const r of hits) add(p.file, r.id, 'calls', at, undefined, u.mode === 'suffix' ? 0.7 : 0.9);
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

// 'a/*.{js,ts}' -> ['a/*.js', 'a/*.ts']: the brace lists of a Vite glob.
const braces = (g) => {
  const m = /\{([^{}]*)\}/.exec(g);
  return m ? m[1].split(',').flatMap((x) => braces(g.slice(0, m.index) + x + g.slice(m.index + m[0].length))) : [g];
};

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
