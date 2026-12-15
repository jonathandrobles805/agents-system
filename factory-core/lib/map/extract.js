// What each scanner finds in one source file. Every finding carries the line it
// came from, so every link in the map can be checked by a person.

import { stringLiterals } from './source.js';

// ---------- imports ----------
const IMPORT_PATTERNS = [
  /\bimport\s+(?:type\s+)?[\w*{}\s,$]*?\s*from\s*(['"])([^'"]+)\1/g,
  /\bimport\s*(['"])([^'"]+)\1/g,
  /\bexport\s+(?:type\s+)?[\w*{}\s,$]*?\s*from\s*(['"])([^'"]+)\1/g,
  /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
  /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
];

export function findImports(code, lineOf) {
  const seen = new Map();
  for (const re of IMPORT_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code))) {
      if (!seen.has(m[2])) seen.set(m[2], lineOf(m.index));
    }
  }
  return [...seen].map(([spec, line]) => ({ spec, line }));
}

// Local names bound to each import, e.g. `import historyRouter from './history'`
// or `const historyRouter = require('./history')`. Used to follow app.use().
export function importBindings(code) {
  const map = new Map();
  let m;
  const def = /\bimport\s+([A-Za-z_$][\w$]*)\s*(?:,\s*\{[^}]*\})?\s*from\s*(['"])([^'"]+)\2/g;
  while ((m = def.exec(code))) map.set(m[1], m[3]);
  const named = /\bimport\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g;
  while ((m = named.exec(code))) {
    for (const part of m[1].split(',')) {
      const local = part.split(/\s+as\s+/).pop().trim();
      if (local) map.set(local, m[3]);
    }
  }
  const req = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\s*\(\s*(['"])([^'"]+)\2\s*\)/g;
  while ((m = req.exec(code))) map.set(m[1], m[3]);
  return map;
}

// ---------- routes ----------
const HTTP = 'get|post|put|patch|delete|head|options|all';
const ROUTE_DEF = new RegExp(`\\b([A-Za-z_$][\\w$]*)\\.(${HTTP})\\s*\\(\\s*(['"\`])(/[^'"\`]*)\\3`, 'g');
const ROUTE_CHAIN = new RegExp(`\\.route\\s*\\(\\s*(['"\`])(/[^'"\`]*)\\1\\s*\\)\\s*\\.(${HTTP})\\b`, 'g');
const MOUNT = /\b[A-Za-z_$][\w$]*\.use\s*\(\s*(['"`])(\/[^'"`]*)\1\s*,\s*(?:require\s*\(\s*(['"])([^'"]+)\3\s*\)|([A-Za-z_$][\w$]*))/g;

// Callers' HTTP clients are not routers: `axios.get('/api/x')` is a call.
const CLIENT_NAMES = /^(?:axios|fetch|http|https|api|client|request|superagent|ky|got|\$http|httpClient|apiClient)$/i;

export function findRouteDefinitions(code, lineOf) {
  const defs = [];
  let m;
  ROUTE_DEF.lastIndex = 0;
  while ((m = ROUTE_DEF.exec(code))) {
    if (CLIENT_NAMES.test(m[1])) continue;
    defs.push({ method: m[2].toUpperCase(), path: m[4], line: lineOf(m.index) });
  }
  ROUTE_CHAIN.lastIndex = 0;
  while ((m = ROUTE_CHAIN.exec(code))) {
    defs.push({ method: m[3].toUpperCase(), path: m[2], line: lineOf(m.index) });
  }
  return defs;
}

// app.use('/api', historyRouter)  ->  { prefix: '/api', spec: './history' }
export function findMounts(code, lineOf) {
  const bindings = importBindings(code);
  const mounts = [];
  let m;
  MOUNT.lastIndex = 0;
  while ((m = MOUNT.exec(code))) {
    const spec = m[4] || bindings.get(m[5]);
    if (spec) mounts.push({ prefix: m[2], spec, line: lineOf(m.index) });
  }
  return mounts;
}

// Any string that looks like a URL path: '/api/history', `${base}/api/x/${id}`.
export function findUrlStrings(code, lineOf) {
  const urls = [];
  for (const s of stringLiterals(code)) {
    let v = s.value.split('?')[0].split('#')[0];
    v = v.replace(/^https?:\/\/[^/]+/, '');
    v = v.replace(/^(?::param)+(?=\/)/, '');
    if (!/^\/[A-Za-z0-9_:.-]/.test(v)) continue;
    if (/\s/.test(v)) continue;
    if (/\.(?:css|png|jpe?g|svg|gif|ico|webp|woff2?|js|map)$/i.test(v)) continue;
    urls.push({ path: v, line: lineOf(s.offset) });
  }
  return urls;
}

export function normalizeRoute(path) {
  const segs = path.split('/').filter(Boolean).map((s) => (s.startsWith(':') || s === '*' ? ':param' : s));
  return '/' + segs.join('/');
}

export function routeMatches(routePattern, urlPath) {
  const a = normalizeRoute(routePattern).split('/');
  const b = normalizeRoute(urlPath).split('/');
  if (a.length !== b.length) return false;
  return a.every((seg, i) => seg === ':param' || b[i] === ':param' || seg === b[i]);
}

// ---------- environment variables ----------
const ENV = /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)|\bprocess\.env\[\s*(['"])([A-Za-z_][A-Za-z0-9_]*)\2\s*\]|\bimport\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g;

export function findEnv(code, lineOf) {
  const found = [];
  let m;
  ENV.lastIndex = 0;
  while ((m = ENV.exec(code))) found.push({ name: m[1] || m[3] || m[4], line: lineOf(m.index) });
  return found;
}

// ---------- database tables ----------
export function findPrismaModels(schemaText, lineOf) {
  const found = [];
  const re = /^\s*model\s+([A-Za-z_]\w*)\s*\{/gm;
  let m;
  while ((m = re.exec(schemaText))) found.push({ table: m[1].toLowerCase(), line: lineOf(m.index) });
  return found;
}

const PRISMA_USE = /\b(?:prisma|db|tx)\.([a-z][A-Za-z0-9_]*)\.(?:findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|create|createMany|update|updateMany|upsert|delete|deleteMany|count|aggregate|groupBy)\b/g;
const SQL_TABLE = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+["`]?([A-Za-z_][A-Za-z0-9_]*)/gi;
const SQL_HINT = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE\s+TABLE|ALTER\s+TABLE)\b/i;

export function findTableUses(code, lineOf) {
  const found = [];
  let m;
  PRISMA_USE.lastIndex = 0;
  while ((m = PRISMA_USE.exec(code))) found.push({ table: m[1].toLowerCase(), line: lineOf(m.index) });
  for (const s of stringLiterals(code)) {
    if (!SQL_HINT.test(s.value)) continue;
    SQL_TABLE.lastIndex = 0;
    while ((m = SQL_TABLE.exec(s.value))) found.push({ table: m[1].toLowerCase(), line: lineOf(s.offset) });
  }
  return found;
}

// Plain .sql files (migrations, queries).
export function findSqlTables(text, lineOf) {
  const found = [];
  const re = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE(?:\s+IF\s+(?:NOT\s+)?EXISTS)?)\s+["`]?([A-Za-z_][A-Za-z0-9_]*)/gi;
  let m;
  while ((m = re.exec(text))) found.push({ table: m[1].toLowerCase(), line: lineOf(m.index) });
  return found;
}

// ---------- events ----------
const EMIT = /\.(?:emit|publish|dispatch|send|produce|enqueue|add)\s*\(\s*(['"])([A-Za-z0-9_.:/-]+)\1/g;
const LISTEN = /\.(?:on|once|addListener|subscribe|consume|process|listen)\s*\(\s*(['"])([A-Za-z0-9_.:/-]+)\1/g;

export const DEFAULT_IGNORED_EVENTS = [
  'click', 'change', 'submit', 'input', 'keydown', 'keyup', 'focus', 'blur', 'load', 'error',
  'data', 'end', 'close', 'open', 'finish', 'ready', 'connection', 'message', 'resize', 'scroll',
];

export function findEvents(code, lineOf, ignored) {
  const out = { emits: [], listens: [] };
  for (const [re, bucket] of [[EMIT, out.emits], [LISTEN, out.listens]]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code))) {
      if (ignored.includes(m[2])) continue;
      // `.send('/path')` and `.add('/x')` are not topics.
      if (m[2].startsWith('/')) continue;
      bucket.push({ topic: m[2], line: lineOf(m.index) });
    }
  }
  return out;
}
