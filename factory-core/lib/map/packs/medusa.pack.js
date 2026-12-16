// Medusa: every src/api/**/route.ts exports its HTTP verbs, and the JS SDK
// calls them with sdk.client.fetch("/admin/...").
import { normalizeRoute } from '../extract.js';
import { exportedVerbs, packageRoots, routeOutput, routesOf } from './routes-engine.js';

// src/api, or src/<block>/api for registry blocks a CLI copies into src/api.
// Never a Next.js app/ or pages/ folder in the same package.
const ROUTE_FILE = /^src\/(?:(?!app\/|pages\/)[^/]+\/)?api\/(?:(.+)\/)?route\.[cm]?[jt]s$/;
const DEPS = ['@medusajs/framework', '@medusajs/medusa'];
const FETCH = /\.\s*client\s*\.\s*fetch\s*(?:<[^()]*>)?\s*\(\s*/g;

export default {
  id: 'medusa',
  version: 1,
  detect(ctx) {
    const { roots } = packageRoots(ctx, DEPS);
    return roots.size ? [...roots.values()] : null;
  },
  produce(ctx) {
    const { owner, rel } = packageRoots(ctx, DEPS);
    const r = routeOutput(ctx);
    for (const f of ctx.files) {
      const dir = owner(f);
      const m = dir !== null && !ctx.isTest(f) && ROUTE_FILE.exec(rel(dir, f));
      if (!m) continue;
      const verbs = ctx.code(f) ? exportedVerbs(ctx.code(f), ctx.lineOf(f)) : [];
      if (!verbs.length) r.out.unresolved.push({ from: f, kind: 'unknown-name', at: `${f}:1`, detail: 'route file exports no HTTP verb' });
      for (const p of routesOf(m[1]?.split('/') || [], (seg) => (/^\[.+\]$/.test(seg) ? ':param' : seg))) {
        for (const v of verbs) r.define(f, p, v.method, v.line);
      }
    }
    // SDK callers. The path is relative to the SDK's baseUrl, with or without "/".
    for (const f of ctx.files) {
      const code = ctx.code(f);
      if (!code?.includes('client')) continue;
      for (const c of code.matchAll(FETCH)) {
        const at = c.index + c[0].length;
        const line = ctx.lineOf(f)(c.index);
        const lit = /^(?:(['"])([^'"\n]*)\1|`([^`]*)`)/.exec(code.slice(at, at + 300));
        if (!lit) {
          r.out.unresolved.push({ from: f, kind: 'unresolved-call', at: `${f}:${line}`, detail: 'SDK path built at runtime' });
          continue;
        }
        const path = normalizeRoute('/' + (lit[2] ?? lit[3]).split('?')[0].replace(/\$\{[^}]*\}/g, ':param'));
        r.link(f, line, r.matchPath(path), path, 0.9);
      }
    }
    return r.out;
  },
};
