// Dotted RPC names served over HTTP (Outline style): the server registers
// router.post("documents.list"), the app calls client.post("/documents.list")
// relative to its API base. Routes get the prefix of the mount that serves them.
// tRPC too: a procedure's name is its path from the root router
// (rpc:trpc:polls.get), and callers name it (api.polls.get.useQuery()).
import { posix } from 'node:path';
import { joinPath, matchParen, splitArgs } from '../extract.js';
import { stringLiterals } from '../source.js';
import { once, packageRoots, routeOutput } from './routes-engine.js';

const NAME = '[A-Za-z][\\w-]*(?:\\.[A-Za-z][\\w-]*)+';
const WHOLE_NAME = new RegExp(`^${NAME}$`);
const ROUTER = /^(?:app|router|\w*Router)$/;
// router.post("a.b"), router.register("a.b", ["get", "post"]); a name may hold a
// parameter ("cron.:period").
const DEF = /\b(?:app|router|\w*Router)\s*\.\s*(get|post|put|patch|delete|all|register)\s*\(\s*(['"`])([\w.${}:-]+)\2(?:\s*,\s*\[([^\]]*)\])?/g;
// What every DEF match holds, found far faster: most files have none.
const DEF_HINT = /\.\s*(?:get|post|put|patch|delete|all|register)\s*\(\s*['"`]/;
const FILE_NAME = /\.(?:txt|html?|json|xml|js|css|ico|png|svg|map|webmanifest)$/;
const MOUNT = /(?:\bmount|\.\s*use)\s*\(\s*(['"])(\/[^'"]*)\1\s*,\s*([A-Za-z_$][\w$]*)/g;
const CALL = /\b([\w$]+)\s*\.\s*(?:get|post|put|patch|delete)\s*(?:<[^()]*>)?\s*\(\s*(['"`])((?:\/[\w.${}-]+)+)\2/g;

// A name with its parameters and template holes filled, to test its shape.
const plain = (name) => name.replace(/\$\{[^}]*\}|:\w+/g, 'x');
// Parameters and template holes match any one name part.
const pattern = (name) => new RegExp(`^${name.split(/\$\{[^}]*\}|:\w+/).map((s) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('[\\w-]+')}$`);
const RUNTIME_CALL = /\b([\w$]+)\s*\.\s*(?:get|post|put|patch|delete)\s*(?:<[^()]*>)?\s*\(\s*(?![\s'"`)])/g;
const definitions = (ctx) => once(ctx, 'rpc-dotted', () => findDefinitions(ctx));

const TRPC_ROUTER = /\b(?:router|createTRPCRouter|[\w$]+\.router)\s*\(\s*\{/g;
const TRPC_DECL = /\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=]*)?=\s*(?:[\w$.]+\(\s*)*$/;
const PROCEDURE = /Procedure\b|\.(?:query|mutation|subscription)\s*\(/;
const TRPC_CALL = /\b[\w$]+((?:\s*\.\s*[\w$]+)+)\s*\.\s*(?:use(?:Suspense)?(?:Infinite)?Query|useMutation|useSubscription|query|mutate|fetch|prefetch|invalidate|setData|getData|ensureData|refetch|cancel|queryOptions|mutationOptions)\s*\(/g;

// Every tRPC router: "file#name" -> its entries, a procedure ({ key, line }), a
// router by name ({ key, refs }), or one written inline ({ key, entries }).
function trpcRouters(ctx) {
  const routers = new Map();
  if (!packageRoots(ctx, ['@trpc/server']).roots.size) return routers;
  for (const f of ctx.files) {
    const code = ctx.code(f);
    if (!code || ctx.isTest(f)) continue;
    const entries = (open) => splitArgs(code, open, matchParen(code, open)).flatMap((a) => {
      const p = /^(?:['"]?([\w$-]+)['"]?\s*:\s*([\s\S]+)|([\w$]+))$/.exec(a.text);
      if (!p) return [];
      const [key, value] = [p[1] || p[3], p[2] || p[3]];
      const inline = /^(?:router|createTRPCRouter|[\w$]+\.router)\s*\(\s*\{/.exec(value);
      if (inline) return [{ key, entries: entries(a.start + code.slice(a.start).indexOf(inline[0]) + inline[0].length - 1) }];
      if (PROCEDURE.test(value)) return [{ key, line: ctx.lineOf(f)(a.start + code.slice(a.start).search(/\S/)) }];
      if (!/^[\w$]+$/.test(value)) return [];
      const imp = ctx.imports(f).get(value);
      return [{ key, refs: imp ? ctx.resolve(f, imp.spec).map((t) => `${t}#${imp.imported}`) : [`${f}#${value}`] }];
    });
    for (const m of code.matchAll(TRPC_ROUTER)) {
      const name = TRPC_DECL.exec(code.slice(Math.max(0, m.index - 200), m.index))?.[1];
      if (name) routers.set(`${f}#${name}`, { file: f, entries: entries(m.index + m[0].length - 1) });
    }
  }
  return routers;
}
const trpc = (ctx) => once(ctx, 'rpc-dotted:trpc', () => trpcRouters(ctx));

function findDefinitions(ctx) {
  const defs = [];
  for (const f of ctx.files) {
    const code = ctx.code(f);
    if (!code || ctx.isTest(f) || !DEF_HINT.test(code)) continue;
    for (const m of code.matchAll(DEF)) {
      const [, verb, , name, list] = m;
      if (!WHOLE_NAME.test(plain(name)) || FILE_NAME.test(name)) continue;
      const methods = verb !== 'register' ? [verb] : list ? [...list.matchAll(/['"](\w+)['"]/g)].map((x) => x[1]) : ['all'];
      defs.push({ file: f, methods: methods.map((x) => x.toUpperCase()), name, runtime: name.includes('${'), line: ctx.lineOf(f)(m.index + m[0].indexOf(name)) });
    }
  }
  return defs;
}

// Routers are often re-exported through index files, so a mount is taken to
// cover the folder of the file it mounts. The deepest covering mount wins.
function prefixes(ctx) {
  const mounts = [];
  for (const f of ctx.files) {
    const code = ctx.code(f);
    if (!code || ctx.isTest(f) || !/\b(?:mount|use)\s*\(/.test(code)) continue;
    for (const m of code.matchAll(MOUNT)) {
      const imp = ctx.imports(f).get(m[3]);
      for (const target of imp ? ctx.resolve(f, imp.spec) : []) mounts.push({ from: f, dir: posix.dirname(target), prefix: m[2] });
    }
  }
  const of = (file, seen = new Set()) => {
    const dir = posix.dirname(file);
    const cover = mounts.filter((m) => m.from !== file && !seen.has(m.from) && (dir === m.dir || m.dir === '.' || dir.startsWith(m.dir + '/')));
    if (!cover.length) return null;
    const deepest = Math.max(...cover.map((m) => m.dir.length));
    const m = cover.filter((c) => c.dir.length === deepest).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
    return joinPath(of(m.from, new Set([...seen, file])) ?? '', m.prefix);
  };
  return of;
}

export default {
  id: 'rpc-dotted',
  version: 2,
  detect(ctx) {
    const d = definitions(ctx)[0];
    const t = trpc(ctx).values().next().value;
    return d ? [`${d.file}:${d.line}`] : t ? [`${t.file}: tRPC router`] : null;
  },
  produce(ctx) {
    const r = routeOutput(ctx);
    const prefixOf = prefixes(ctx);
    const byName = new Map();
    const unmounted = new Set();
    for (const d of definitions(ctx)) {
      if (d.runtime) {
        r.out.unresolved.push({ from: d.file, kind: 'unknown-name', at: `${d.file}:${d.line}`, detail: `RPC name built at runtime: ${d.name}` });
        continue;
      }
      let prefix = prefixOf(d.file);
      if (prefix === null) {
        prefix = '';
        if (!unmounted.has(d.file)) r.out.unresolved.push({ from: d.file, kind: 'unknown-name', at: `${d.file}:${d.line}`, detail: 'no mount found for this router: its routes are listed without a prefix' });
        unmounted.add(d.file);
      }
      const path = joinPath(prefix, d.name);
      for (const method of d.methods) r.define(d.file, path, method, d.line);
      const entry = byName.get(d.name) || { re: pattern(d.name), ids: new Set() };
      byName.set(d.name, entry.ids.add(`route:${path}`) && entry);
    }
    // Callers are matched by the RPC name, the last path segment: the client's
    // base URL is configuration, not code.
    const clients = new Set();
    for (const f of ctx.files) {
      const code = ctx.code(f);
      if (!code) continue;
      for (const m of code.matchAll(CALL)) {
        const name = m[3].split('/').pop();
        // A /trpc/ URL names a tRPC procedure: linkTrpc joins it.
        if (ROUTER.test(m[1]) || !WHOLE_NAME.test(plain(name)) || FILE_NAME.test(name) || m[3].includes('/trpc/')) continue;
        clients.add(m[1]);
        const re = pattern(name);
        const hits = [...byName].filter(([n, e]) => re.test(plain(n)) || e.re.test(plain(name))).flatMap(([, e]) => [...e.ids]);
        r.link(f, ctx.lineOf(f)(m.index), hits, '/' + name.replace(/\$\{[^}]*\}/g, '*'), 0.8);
      }
    }
    linkTrpc(ctx, r.out);
    // The same clients given a computed path: the target is unknown, so say so.
    for (const f of ctx.files) {
      const code = ctx.code(f);
      for (const m of code?.matchAll(RUNTIME_CALL) || []) {
        if (clients.has(m[1])) r.out.unresolved.push({ from: f, kind: 'unresolved-call', at: `${f}:${ctx.lineOf(f)(m.index)}`, detail: 'RPC path built at runtime' });
      }
    }
    return r.out;
  },
};

// Procedures by their path from each root router (one no other router names),
// and the callers that name a path. A path under a known router that names no
// procedure is a dangling call.
function linkTrpc(ctx, out) {
  const routers = trpc(ctx);
  const named = new Set([...routers.values()].flatMap((r) => r.entries.flatMap((e) => e.refs || [])));
  const paths = new Set();
  const walk = (file, entries, prefix, seen) => {
    for (const e of entries) {
      const path = prefix ? `${prefix}.${e.key}` : e.key;
      if (e.line) {
        out.nodes[`rpc:trpc:${path}`] = { kind: 'rpc' };
        out.edges.push({ from: file, to: `rpc:trpc:${path}`, type: 'defines', at: `${file}:${e.line}`, confidence: 0.9 });
        paths.add(path);
      } else if (e.entries) walk(file, e.entries, path, seen);
      else for (const ref of e.refs.filter((x) => routers.has(x) && !seen.has(x))) walk(routers.get(ref).file, routers.get(ref).entries, path, new Set([...seen, ref]));
    }
  };
  for (const [id, r] of routers) if (!named.has(id)) walk(r.file, r.entries, '', new Set([id]));
  if (!paths.size) return;
  const under = (path) => [...paths].some((p) => p.startsWith(`${path}.`));
  const link = (f, path, offset) => {
    const at = `${f}:${ctx.lineOf(f)(offset)}`;
    if (paths.has(path)) out.edges.push({ from: f, to: `rpc:trpc:${path}`, type: 'calls', at, confidence: 0.8 });
    else if (!under(path) && under(path.split('.')[0])) out.unresolved.push({ from: f, kind: 'unresolved-call', at, detail: `dangling: no tRPC procedure ${path}` });
  };
  for (const f of ctx.files) {
    const code = ctx.code(f);
    if (!code) continue;
    for (const m of code.matchAll(TRPC_CALL)) link(f, m[1].replace(/\s/g, '').slice(1), m.index);
    // The URL form, batched or not: '/api/trpc/polls.get,polls.list?batch=1'.
    for (const lit of code.includes('/trpc/') ? stringLiterals(code) : []) {
      const names = /\/trpc\/([\w$.,]+)/.exec(lit.value)?.[1].split(',') || [];
      for (const path of names.filter((n) => n.includes('.'))) link(f, path, lit.offset);
    }
  }
}
