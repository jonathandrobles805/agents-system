// Dotted RPC names served over HTTP (Outline style): the server registers
// router.post("documents.list"), the app calls client.post("/documents.list")
// relative to its API base. Routes get the prefix of the mount that serves them.
import { posix } from 'node:path';
import { importTable, joinPath } from '../extract.js';
import { routeOutput } from './routes-engine.js';

const NAME = '[A-Za-z][\\w-]*(?:\\.[A-Za-z][\\w-]*)+';
const WHOLE_NAME = new RegExp(`^${NAME}$`);
const ROUTER = /^(?:app|router|\w*Router)$/;
const DEF = new RegExp(`\\b(app|router|\\w*Router)\\s*\\.\\s*(get|post|put|patch|delete|all)\\s*\\(\\s*(['"\`])(${NAME})\\3`, 'g');
const FILE_NAME = /\.(?:txt|html?|json|xml|js|css|ico|png|svg|map|webmanifest)$/;
const MOUNT = /(?:\bmount|\.\s*use)\s*\(\s*(['"])(\/[^'"]*)\1\s*,\s*([A-Za-z_$][\w$]*)/g;
const CALL = /\b([\w$]+)\s*\.\s*(?:get|post|put|patch|delete)\s*(?:<[^()]*>)?\s*\(\s*(['"`])((?:\/[\w.${}-]+)+)\2/g;

function definitions(ctx) {
  const defs = [];
  for (const f of ctx.files) {
    const code = ctx.code(f);
    if (!code || ctx.isTest(f)) continue;
    for (const m of code.matchAll(DEF)) {
      if (!FILE_NAME.test(m[4])) defs.push({ file: f, method: m[2].toUpperCase(), name: m[4], line: ctx.lineOf(f)(m.index + m[0].length - 1) });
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
    const imports = importTable(code);
    for (const m of code.matchAll(MOUNT)) {
      const imp = imports.get(m[3]);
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
      let prefix = prefixOf(d.file);
      if (prefix === null) {
        prefix = '';
        if (!unmounted.has(d.file)) r.out.unresolved.push({ from: d.file, kind: 'unknown-name', at: `${d.file}:${d.line}`, detail: 'no mount found for this router: its routes are listed without a prefix' });
        unmounted.add(d.file);
      }
      const pattern = joinPath(prefix, d.name);
      r.define(d.file, pattern, d.method, d.line);
      byName.set(d.name, [...new Set([...(byName.get(d.name) || []), `route:${pattern}`])]);
    }
    // Callers are matched by the RPC name, the last path segment: the client's
    // base URL is configuration, not code.
    for (const f of ctx.files) {
      const code = ctx.code(f);
      if (!code) continue;
      for (const m of code.matchAll(CALL)) {
        const name = m[3].split('/').pop();
        if (ROUTER.test(m[1]) || !WHOLE_NAME.test(name.replace(/\$\{[^}]*\}/g, 'x')) || FILE_NAME.test(name)) continue;
        const re = new RegExp(`^${name.split(/\$\{[^}]*\}/).map((s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('[\\w-]+')}$`);
        const hits = [...byName].filter(([n]) => re.test(n)).flatMap(([, ids]) => ids);
        r.link(f, ctx.lineOf(f)(m.index), hits, '/' + name.replace(/\$\{[^}]*\}/g, '*'), 0.8);
      }
    }
    return r.out;
  },
};
