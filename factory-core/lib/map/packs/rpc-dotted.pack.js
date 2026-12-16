// Dotted RPC names served over HTTP (Outline style): the server registers
// router.post("documents.list"), the app calls client.post("/documents.list")
// relative to its API base. Routes get the prefix of the mount that serves them.
import { posix } from 'node:path';
import { joinPath } from '../extract.js';
import { once, routeOutput } from './routes-engine.js';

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
  version: 1,
  detect(ctx) {
    const d = definitions(ctx)[0];
    return d ? [`${d.file}:${d.line}`] : null;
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
        if (ROUTER.test(m[1]) || !WHOLE_NAME.test(plain(name)) || FILE_NAME.test(name)) continue;
        clients.add(m[1]);
        const re = pattern(name);
        const hits = [...byName].filter(([n, e]) => re.test(plain(n)) || e.re.test(plain(name))).flatMap(([, e]) => [...e.ids]);
        r.link(f, ctx.lineOf(f)(m.index), hits, '/' + name.replace(/\$\{[^}]*\}/g, '*'), 0.8);
      }
    }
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
