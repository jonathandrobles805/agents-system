// OpenAPI specs: each operation is a contract node. The spec depends on the
// route it describes (so changing the handler lists the spec), and typed
// openapi-fetch callers (client.GET("/orders/{id}")) link through the contract.
import { parseYamlDocuments } from '../../init/formats.js';
import { joinPath, normalizeRoute } from '../extract.js';
import { lineIndex } from '../source.js';
import { once, packageRoots, routeOutput } from './routes-engine.js';

const SPEC = /^(?:openapi|swagger)\s*:|^\s*"(?:openapi|swagger)"\s*:/m;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const CALL = /\.\s*(GET|PUT|POST|DELETE|OPTIONS|HEAD|PATCH|TRACE)\s*\(\s*(['"`])(\/[^'"`]*)\2/g;

// The word test first: most data files never name either, and SPEC is slow on big ones.
const isSpec = (text) => /openapi|swagger/.test(text) && SPEC.test(text);
const specFiles = (ctx) => once(ctx, 'openapi', () => ctx.files.filter((f) => /\.(?:json|ya?ml)$/.test(f) && isSpec(ctx.read(f) || '')));

// Offset of the line that starts the path's key, or 0. Searched from the
// path's first mention (less the spaces and quotes before it), not from the
// top: specs run to megabytes with hundreds of paths.
function keyAt(text, path) {
  let from = text.indexOf(path);
  if (from < 0) return 0;
  while (from > 0 && /[\s"']/.test(text[from - 1])) from--;
  const re = new RegExp(`^\\s*["']?${path.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}["']?\\s*:`, 'gm');
  re.lastIndex = from;
  return re.exec(text)?.index ?? 0;
}

export default {
  id: 'openapi',
  version: 1,
  detect(ctx) {
    const specs = specFiles(ctx);
    return specs.length ? specs : null;
  },
  produce(ctx) {
    const r = routeOutput(ctx);
    const ops = new Map(); // "GET /orders/{id}" -> route ids
    for (const f of specFiles(ctx)) {
      const text = ctx.read(f);
      let doc;
      try {
        doc = f.endsWith('.json') ? JSON.parse(text) : parseYamlDocuments(text)[0];
      } catch (err) {
        r.out.unresolved.push({ from: f, kind: 'unknown-name', at: `${f}:${err.line || 1}`, detail: `OpenAPI spec not read: ${err.message}` });
        continue;
      }
      if (!doc?.paths || typeof doc.paths !== 'object') continue;
      // The first server is the default one; swagger 2 has a basePath.
      const url = doc.servers?.[0]?.url ?? doc.basePath ?? '';
      const base = new URL(url, 'http://host').pathname;
      const lineOf = lineIndex(text);
      for (const [path, item] of Object.entries(doc.paths)) {
        const route = `route:${normalizeRoute(joinPath(base, path.replace(/\{[^}]+\}/g, ':p')))}`;
        const line = lineOf(keyAt(text, path));
        for (const method of METHODS.filter((x) => item?.[x]).map((x) => x.toUpperCase())) {
          const contract = `contract:openapi:${f}#${method} ${path}`;
          r.out.nodes[contract] = { kind: 'contract', method, route };
          const n = (r.out.nodes[route] ||= { kind: 'route', methods: [] });
          if (!n.methods.includes(method)) n.methods.push(method);
          r.out.edges.push({ from: f, to: contract, type: 'declares', at: `${f}:${line}`, confidence: 1 });
          r.out.edges.push({ from: f, to: route, type: 'calls', at: `${f}:${line}`, method, confidence: 1, basis: 'openapi' });
          ops.set(`${method} ${path}`, [...(ops.get(`${method} ${path}`) || []), route]);
        }
      }
    }
    if (!packageRoots(ctx, ['openapi-fetch']).roots.size) return r.out;
    for (const f of ctx.files) {
      const code = ctx.code(f);
      if (!code) continue;
      for (const m of code.matchAll(CALL)) r.link(f, ctx.lineOf(f)(m.index), ops.get(`${m[1]} ${m[3]}`) || [], `${m[1]} ${m[3]}`, 1);
    }
    return r.out;
  },
};
