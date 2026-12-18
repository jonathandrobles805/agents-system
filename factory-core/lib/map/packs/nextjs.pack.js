// Next.js file routes: the app router (page and route files) and the pages
// router, in every package that depends on next. UI pages are page: nodes, so
// an API route on the same path stays apart.
import { REST } from '../extract.js';
import { exportedVerbs, packageRoots, routeOutput, routesOf } from './routes-engine.js';

const SOURCE = /\.(?:[cm]?[jt]sx?|mdx)$/;
const dynamic = (seg) => (/^\[\[\.\.\.[^\]]+\]\]$/.test(seg) ? [REST, ''] : /^\[\.\.\.[^\]]+\]$/.test(seg) ? REST : /^\[[^\]]+\]$/.test(seg) ? ':param' : seg);
// Intercepting routes `(.)x` and private `_x` folders serve no URL of their
// own; route groups `(x)` and parallel slots `@x` are left out of the URL.
const appSegment = (seg) => (/^\(\.{1,3}\)/.test(seg) || seg.startsWith('_') ? null : /^\(.*\)$/.test(seg) || seg.startsWith('@') ? '' : dynamic(seg));
const pagesSegment = (seg) => (seg.startsWith('_') ? null : dynamic(seg));

export default {
  id: 'nextjs',
  version: 2,
  detect(ctx) {
    const { roots } = packageRoots(ctx, ['next']);
    return roots.size ? [...roots.values()] : null;
  },
  produce(ctx) {
    const { owner, rel } = packageRoots(ctx, ['next']);
    const r = routeOutput(ctx);
    for (const f of ctx.files) {
      const dir = owner(f);
      if (dir === null) continue;
      const path = rel(dir, f);
      const base = /^next\.config\.[cm]?[jt]s$/.test(path) ? (ctx.code(f) || '').search(/\bbasePath\b/) : -1;
      if (base >= 0) r.out.unresolved.push({ from: f, kind: 'unknown-name', at: `${f}:${ctx.lineOf(f)(base)}`, detail: 'basePath is set: routes of this app are listed without it' });
      const m = /^(?:src\/)?(app|pages)\/(.+)$/.exec(path);
      if (!m || !SOURCE.test(f)) continue;
      const parts = m[2].split('/');
      const name = parts.pop().replace(SOURCE, '');
      let patterns;
      let verbs;
      let page;
      if (m[1] === 'app') {
        if (name !== 'page' && name !== 'route') continue;
        patterns = routesOf(parts, appSegment);
        page = name === 'page';
        verbs = name === 'page' ? [{ method: 'GET', line: 1 }] : ctx.code(f) ? exportedVerbs(ctx.code(f), ctx.lineOf(f)) : [];
      } else {
        patterns = routesOf(name === 'index' ? parts : [...parts, name], pagesSegment);
        page = parts[0] !== 'api';
        verbs = [{ method: page ? 'GET' : 'ALL', line: 1 }];
      }
      if (!patterns.length) continue;
      if (!verbs.length) r.out.unresolved.push({ from: f, kind: 'unknown-name', at: `${f}:1`, detail: 'route file exports no HTTP verb' });
      // `app`: the app that serves the route (the core links callers per app).
      for (const p of patterns) for (const v of verbs) r.define(f, p, v.method, v.line, 0.9, { app: dir }, page ? 'page' : 'route');
    }
    return r.out;
  },
};
