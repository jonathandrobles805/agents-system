// diagrams.js: step 4, the drawings: C4 (four levels) and UML (flows, steps, tables). In any language, and no AI in here.
//   node diagrams.js PROJECT                       draws from what steps 1 to 3 found, and says what has no plain words yet
//   node diagrams.js PROJECT words                 what to give plain words to: people, services, parts, functions, flows
//   node diagrams.js PROJECT take FILE --said "W"  takes over the plain words and the flows; --said when the owner corrected them
//
// Every box is a file, a folder, a table, a feature or a service that the code names, and keeps the place that shows it.
// Every arrow keeps the line it comes from. The AI gives words and the order of a flow; it cannot add a box that is not
// in the code. diagrams_check.js opens every place again.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkDiagrams } from './diagrams_check.js';
import { findRelations } from './relations.js';
import { makeGraph, SHARED_FROM } from './features.js';
import { buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { sortProject } from './kinds.js';
import { chooseBoxes } from './picture.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

const { posix } = path;
const at = (project, f) => path.join(folderOf(project), f);
export const MAX_STEPS = 16;
const plain = (s) => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[_\-./]+/g, ' ').trim().toLowerCase();
const big = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ---------- services of other companies: by package, or by the address that the code calls ----------
const SERVICES = [
  ['Stripe', 'payments', /^@?stripe\b/, /(^|\.)stripe\.com$/], ['PayPal', 'payments', /paypal|braintree/, /(^|\.)paypal\.com$/], ['Adyen', 'payments', /adyen/, /adyen\.com$/], ['Paddle', 'payments', /paddle\//, /paddle\.com$/], ['Lemon Squeezy', 'payments', /lemonsqueezy/, /lemonsqueezy\.com$/], ['Razorpay', 'payments', /razorpay/, /razorpay\.com$/],
  ['Postmark', 'email', /^postmark/, /postmarkapp\.com$/], ['Resend', 'email', /^resend$/, /resend\.com$/], ['SendGrid', 'email', /sendgrid/, /sendgrid\.(com|net)$/], ['Mailgun', 'email', /mailgun/, /mailgun\.net$/], ['Email server', 'email', /^(nodemailer|flask_mail|@aws-sdk\/client-ses.*)$/, null], ['Twilio', 'text messages', /^twilio/, /twilio\.com$/],
  ['Slack', 'messages', /^@slack\//, /(^|\.)slack\.com$/], ['Discord', 'messages', /^discord/, /(^|\.)discord(app)?\.com$/], ['Telegram', 'messages', /telegram|telegraf/, /telegram\.org$/],
  ['OpenAI', 'AI', /^openai$|^@ai-sdk\/openai/, /openai\.com$/], ['Anthropic', 'AI', /anthropic/, /anthropic\.com$/], ['Google AI', 'AI', /^@google\/(generative-ai|genai)/, /generativelanguage\.googleapis\.com$/],
  ['Amazon S3', 'file storage', /^(@aws-sdk\/(client-s3|s3-.*|lib-storage)|boto3)$/, /(^|\.)s3[\w.-]*\.amazonaws\.com$/], ['Google Cloud Storage', 'file storage', /^@google-cloud\/storage/, /storage\.googleapis\.com$/], ['Azure', 'cloud', /^@azure\//, /azure\.(com|net)$/], ['Vercel Blob', 'file storage', /^@vercel\/blob/, null], ['UploadThing', 'file storage', /uploadthing/, null], ['Cloudinary', 'pictures', /cloudinary/, /cloudinary\.com$/],
  ['Sentry', 'error reports', /^(@sentry\/|sentry_sdk)/, /sentry\.io$/], ['PostHog', 'use of the app', /^posthog/, /posthog\.com$/], ['Google Analytics', 'use of the app', /google-analytics/, /google-analytics\.com$/],
  ['Auth0', 'sign-in', /auth0/, /auth0\.com$/], ['Clerk', 'sign-in', /@clerk\//, /clerk\.(com|dev)$/], ['Supabase', 'database and sign-in', /@supabase\//, /supabase\.(co|com)$/], ['Firebase', 'database and sign-in', /^firebase/, /firebaseio\.com$/],
  ['Google', 'sign-in and data', null, /^(accounts|oauth2|www|people|calendar|maps)\.googleapis\.com$|^accounts\.google\.com$/], ['GitHub', 'code', /^@octokit\//, /^api\.github\.com$/], ['Algolia', 'search', /algolia/, /algolia/], ['Spotify', 'music', null, /spotify\.com$/], ['Last.fm', 'music', null, /audioscrobbler\.com$/],
];
const DATABASES = [['PostgreSQL', /^(pg|postgres|postgresql|psycopg.*|asyncpg|npgsql.*|lib\/pq|pgx.*|postgrex|@neondatabase\/.*|tokio-postgres)$/i, /postgres/i], ['MySQL', /^(mysql2?|mysqlclient|pymysql|mariadb|myxql)$/i, /mysql|mariadb/i], ['SQLite', /^(sqlite3?|better-sqlite3|rusqlite|aiosqlite|@libsql\/.*)$/i, /sqlite/i], ['SQL Server', /sqlserver|mssql|tedious/i, /sqlserver/i], ['MongoDB', /^(mongodb|mongoose|pymongo|motor)$/i, /mongodb/i]];

function findServices(project, map, graph, kindOf) {
  const out = new Map(), live = (f) => graph.here.has(f) && !graph.here.get(f).test && !['Tests', 'Documents', 'Content'].includes(kindOf.get(f));
  const add = (name, what, x) => { if (!out.has(name)) out.set(name, { name, what, places: [] }); if (!out.get(name).places.some((p) => p.file === x.file && p.line === x.line)) out.get(name).places.push(x); };
  for (const f of graph.files) {
    if (!live(f.path) || f.made) continue; const rows = f.text.split('\n'), line = (i) => f.code.slice(0, i).split('\n').length;
    for (const m of f.code.matchAll(/(?:from\s+|import\s*\(?\s*|require\s*\(\s*)['"]([@\w][\w@/.-]*)['"]|^\s*(?:from|import)\s+([A-Za-z_][\w.]*)/gm)) { const n = m[1] ?? (f.lang === 'python' ? m[2] : null); if (!n) continue; for (const [name, what, pack] of SERVICES) if (!/^[@\w./-]*\/(src|assets|img|images|components)\/|\.(svg|png|vue|css)$/.test(n) && (pack?.test(n) || pack?.test(n.split(/[/.]/)[0]))) add(name, what, { file: f.path, line: line(m.index + m[0].search(/\S/)), word: n, how: `uses the package ${n}` }); }
    // An address that the code sends something to: a known company, or a name that starts with api.
    for (const m of f.code.matchAll(/https?:\/\/([a-z\d][a-z\d.-]+\.[a-z]{2,})(?=[/:"'`?\s$]|\\)/gi)) { const h = m[1].toLowerCase(), l = line(m.index); if (/(^|\.)(example|test|local|invalid)(\.\w+)?$|localhost|w3\.org|schema\.org/.test(h) || /^\s*(\*|\/\/|#|<!--)/.test(rows[l - 1] ?? '')) continue; const known = SERVICES.find(([, , , host]) => host?.test(h)); const sends = /^(api|hooks|graph|gateway|webhooks?|services?)\./.test(h); if (known && (sends || out.has(known[0]) || /fetch|axios|request|post\(|get\(|url|endpoint|client/i.test(rows[l - 1] ?? ''))) add(known[0], known[1], { file: f.path, line: l, word: h, how: `calls ${h}` }); else if (!known && sends) add(h, 'a service of another company', { file: f.path, line: l, word: h, how: `calls ${h}` }); }
  }
  return [...out.values()].sort((a, b) => b.places.length - a.places.length);
}

// ---------- the parts that run ----------
const UI_TECH = [['Next.js', /^next$/], ['Nuxt', /^nuxt$/], ['Angular', /^@angular\/core$/], ['Vue', /^vue$/], ['Svelte', /^(svelte|@sveltejs\/kit)$/], ['Astro', /^astro$/], ['React Native', /^react-native$/], ['React', /^react$/]];
const SERVER_TECH = [['Next.js', /^next$/], ['Django', /^django$/i], ['Flask', /^flask$/i], ['FastAPI', /^fastapi$/i], ['NestJS', /^@nestjs\/core$/], ['Express', /^express$/], ['Koa', /^koa$/], ['Fastify', /^fastify$/], ['Hono', /^hono$/], ['Nuxt', /^nuxt$/]];
const BY_FILE = [['Ruby on Rails', /(^|\/)config\/application\.rb$/], ['Laravel', /(^|\/)artisan$/], ['Phoenix', /_web\/(router|endpoint)\.ex$/], ['Spring', /Application\.(java|kt)$/], ['ASP.NET', /\.csproj$/], ['Go', /(^|\/)go\.mod$/], ['Rust', /(^|\/)Cargo\.toml$/]];

function findParts(project, map, graph, kinds, features, inventory) {
  const kindOf = new Map(Object.entries(kinds.groups).flatMap(([k, l]) => l.map((f) => [f, k]))), names = new Set(inventory.sections.filter((s) => /^(screens_kit|server|files_storage|cache|jobs)$/.test(s.id)).flatMap((s) => s.items.map((i) => i.name)));
  const all = [...kindOf.keys(), ...Object.keys(kinds.not_sure ?? {})], code = all.filter((f) => codeLanguage(f) || /\.(erb|haml|slim|cshtml|razor|heex|twig|jinja2?|vue|svelte|astro|css|scss)$/.test(f) || /\.blade\.php$/.test(f));
  const tech = (list) => list.find(([, re]) => [...names].some((n) => re.test(n)))?.[0], byFile = BY_FILE.find(([, re]) => all.some((f) => re.test(f)))?.[0];
  const doors = new Map(features.ways.map((w) => [w.file, w])), hand = new Set(features.ways.filter((w) => w.kind === 'by hand').map((w) => w.file)), parts = [], left = [];
  const first = (files) => { const f = files.find((x) => doors.has(x)) ?? files[0]; return { file: f, line: doors.get(f)?.line ?? 1, word: null }; };
  const part = (id, name, what, kind, files, tool) => { if (files.length) parts.push({ id, name, what, kind, ...(tool ? { tech: tool } : {}), files: files.sort(), proof: first(files) }); };
  // Several apps in one project: each app is a part that runs. An app is a package with a way in.
  const packs = (map.own_packages ?? []).filter((d) => d && d !== '.').sort((a, b) => b.length - a.length), packOf = (f) => packs.find((d) => f.startsWith(`${d}/`)), apps = packs.filter((d) => features.ways.filter((w) => w.kind !== 'by hand' && packOf(w.file) === d).length > 0);
  // With a folder apps/, only what stands there is an app; the packages beside it are shared.
  const waysIn = features.ways.filter((w) => w.kind !== 'by hand'); if (waysIn.filter((w) => apps.includes(packOf(w.file))).length < waysIn.length * 0.6) apps.length = 0; // the app itself is no package: then it is one app
  const inApps = apps.filter((d) => /(^|\/)apps?\//.test(`${d}/`)); if (inApps.length > 1) apps.splice(0, apps.length, ...inApps);
  const taken = new Set(), take = (l) => l.filter((f) => { if (taken.has(f)) return false; taken.add(f); return true; });
  const isData = (f) => kindOf.get(f) === 'Database', isTest = (f) => kindOf.get(f) === 'Tests', quiet = (f) => ['Settings', 'Documents', 'Content'].includes(kindOf.get(f));
  const body = code.filter((f) => !isTest(f) && !quiet(f)), notSure = body.filter((f) => !kindOf.has(f));
  const data = take(body.filter(isData)); const tools = take(all.filter((f) => hand.has(f) && !isTest(f)));
  if (apps.length > 1) {
    for (const d of apps.sort()) { const f = take(body.filter((x) => packOf(x) === d)); const ui = f.filter((x) => kindOf.get(x) === 'UI').length * 2 > f.length; part(`app:${d}`, posix.basename(d), ui ? 'screens' : 'a program of its own', ui ? 'ui' : 'server', f); }
    part('shared', 'Shared code', 'used by the apps', 'server', take(body));
  } else {
    part('ui', 'Screens', 'what people see and touch', 'ui', take(body.filter((f) => kindOf.get(f) === 'UI')), tech(UI_TECH));
    part('jobs', 'Timed work', 'runs by itself', 'jobs', take(body.filter((f) => kindOf.get(f) === 'Jobs')));
    part('server', 'Server', 'the rules and the work', 'server', take(body.filter((f) => kindOf.has(f))), tech(SERVER_TECH) ?? byFile);
  }
  part('tools', 'Tools', 'started by hand', 'tools', tools);
  const packages = new Set(graph.files.flatMap((f) => (f.test ? [] : [...f.code.matchAll(/(?:from\s+|require\s*\(\s*|import\s+)['"]?([@\w][\w@/.-]*)/g)].map((m) => m[1].split('/').slice(0, m[1].startsWith('@') ? 2 : 1).join('/')))));
  const settings = all.filter((f) => /(^|\/)(package\.json|pyproject\.toml|requirements[\w.-]*\.txt|Gemfile|composer\.json|go\.mod|Cargo\.toml|mix\.exs|pom\.xml|build\.gradle(\.kts)?|docker-compose[\w.-]*\.ya?ml|compose[\w.-]*\.ya?ml|schema\.prisma)$|\.csproj$/.test(f)).map((f) => { try { return [f, fs.readFileSync(path.join(project, f), 'utf8')]; } catch { return [f, '']; } });
  let db = null; for (const [n, pack, word] of DATABASES) { const s = settings.map(([f, t]) => [f, t.split('\n').findIndex((l) => word.test(l) || l.match(/["']?([@\w/.-]+)["']?/g)?.some((x) => pack.test(x.replace(/["']/g, '')))) + 1]).find(([, l]) => l); if (s && (packages.size || s)) { db = { name: n, file: s[0], line: s[1] }; break; } }
  if (graph.links.tables.length) { const t = graph.links.tables[0]; parts.push({ id: 'database', name: 'Database', what: `${graph.links.tables.length} ${graph.links.tables.length === 1 ? 'table' : 'tables'}`, kind: 'database', ...(db ? { tech: db.name } : {}), files: data.sort(), proof: db ? { file: db.file, line: db.line, word: null } : { file: t.file, line: t.line, word: null } }); } else part('data', 'Data', 'what the app keeps', 'database', data);
  for (const [n, re, what] of [['Redis', /redis/i, 'fast temporary storage']]) { const i = inventory.sections.flatMap((s) => (s.id === 'cache' || s.id === 'jobs' ? s.items : [])).find((x) => re.test(x.name) && x.file); if (i) parts.push({ id: 'cache', name: n, what, kind: 'database', files: [], proof: { file: i.file, line: i.line, word: null } }); }
  return { parts, kindOf, not_sure: notSure.filter((f) => !taken.has(f) || apps.length <= 1) };
}

// Who leads to whom, counted, with one place that shows it.
function linkUp(graph, partOf, { calls = true } = {}) {
  const links = new Map(), add = (a, b, file, line, word, sure) => { if (!a || !b || a === b) return; const k = `${a}\0${b}`, o = links.get(k); if (!o) links.set(k, { from: a, to: b, n: 1, file, line, word, sure }); else { o.n += 1; if (o.sure !== 'proven' && sure === 'proven') Object.assign(o, { file, line, word, sure }); } };
  for (const f of graph.files) if (!f.test && partOf(f.path)) for (const i of f.imports) if (i.resolved) add(partOf(f.path), partOf(i.resolved), f.path, i.line, null, 'proven');
  for (const l of graph.links.files) if (!graph.here.get(l.file)?.test) add(partOf(l.file), partOf(l.to), l.file, l.line, l.word ?? null, l.sure === 'proven' ? 'proven' : 'best guess');
  if (calls) for (const c of graph.links.calls) if (!graph.here.get(c.file)?.test) add(partOf(c.file), partOf(c.to), c.file, c.line, c.word ?? null, c.sure === 'proven' ? 'proven' : 'best guess');
  return [...links.values()].sort((a, b) => b.n - a.n);
}

function components(part, graph, partOf) {
  const inside = new Set(part.files), boxes = chooseBoxes({ files: part.files.map((f) => ({ path: f })), own_packages: [] }), files = part.files;
  // chooseBoxes knows code; pages and styles go with the nearest folder.
  const boxOf = new Map(boxes.boxOf);
  const keys = [...new Set(boxOf.values())].map((k) => [k, k.replace(/\/?\*$/, '')]).sort((a, b) => b[1].length - a[1].length);
  for (const f of files) if (!boxOf.has(f)) boxOf.set(f, keys.find(([, d]) => d && f.startsWith(`${d}/`))?.[0] ?? (posix.dirname(f) === '.' ? '*' : f.split('/').slice(0, 2).join('/')));
  const groups = new Map(); for (const f of files) { const k = boxOf.get(f); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
  const links = linkUp(graph, (f) => (inside.has(f) ? boxOf.get(f) : null));
  return { boxes: [...groups].map(([id, l]) => ({ id, name: id === '*' || id === '/*' ? 'files at the top' : id.endsWith('/*') ? `files in ${id.slice(0, -2).split('/').pop()}` : id === 'other' ? 'small areas' : id.split('/').pop(), files: l })).sort((a, b) => b.files.length - a.files.length), links };
}

// ---------- pages that lead to pages ----------
export function pageLinks(graph, features) {
  const isParam = (s) => /^[:[<{(*]|\{|</.test(s), screens = features.ways.filter((w) => w.kind === 'screen' && w.address).map((w) => ({ w, seg: w.name.split('/').filter((x) => x && !/^\(.*\)$/.test(x)) })), out = [];
  for (const f of graph.files) {
    if (f.test || f.made) continue;
    for (const m of f.code.matchAll(/(?:\b(?:href|to|action|Location)\s*[=:]\s*\{?\s*|\b(?:redirect|push|replace|navigate|visit)\w*\(\s*(?:\{\s*(?:pathname|to)\s*:\s*)?)(["'`])(?:https?:\/\/[^/"'`]+|\$\{[^}]*(?:origin|url|base|host)[^}]*\})?(\/[^"'`\s?#]*)/gi)) {
      const seg = m[2].replace(/\$\{[^}]*\}/g, 'x').split('/').filter(Boolean); if (!seg.length) continue;
      const fit = (skip) => screens.filter((s) => s.seg.length - skip === seg.length && s.seg.slice(skip).every((b, k) => isParam(b) || b === seg[k]) && s.seg.slice(skip).some((b) => !isParam(b)));
      let hit = null; for (const skip of [0, 1, 2]) { hit = fit(skip); if (hit.length) break; }
      // Of two pages with one address in two apps, the one nearest to this file.
      if (hit.length) { const near = (s) => { const a = s.w.file.split('/'), b = f.path.split('/'); let i = 0; while (i < a.length && a[i] === b[i]) i += 1; return i; }, best = Math.max(...hit.map(near)); for (const s of hit.filter((x) => near(x) === best).slice(0, 1)) out.push({ from: f.path, to: s.w.file, name: s.w.name, line: f.code.slice(0, m.index).split('\n').length }); }
    }
  }
  return out;
}

// ---------- what happens, step by step ----------
function stepsOf(graph, feature, features, parts, services, kindOf, labels) {
  const byId = new Map(features.ways.map((w) => [w.id, w])), inMany = new Map(feature.files.map((x) => [x.file, x.in])), compOf = labels.compOf, partOf = labels.partOf;
  const laneOf = (f) => { const k = kindOf.get(f); const p = partOf(f); if (p?.kind === 'ui' && k === 'UI') return 'Screen'; if (k === 'Security') return 'Sign-in and permissions'; if (k === 'Outside services') return compOf(f) ?? 'Server'; return compOf(f) ?? p?.name ?? 'Server'; };
  const serviceAt = new Map(); for (const s of services) for (const p of s.places) serviceAt.set(p.file, [...(serviceAt.get(p.file) ?? []), { ...p, name: s.name }]);
  const many = Math.min(6, Math.max(4, features.features.length / 3)), steps = [], seen = new Set(), doors = new Set(feature.ways.map((id) => byId.get(id).file)), tablesAt = (p, k) => graph.tablesOf(p, k).filter((u) => !/^(points|names it|sets it up)/.test(u.does));
  const say = (file, name) => labels.functions[`${file}#${name}`] ?? labels.functions[name] ?? null;
  // Does this function, or what it leads to, touch a table or a service? What does not is a helper and is not drawn.
  const weight = new Map(), heavy = (p, k, d = 0) => { const key = `${p}\0${k}`; if (weight.has(key)) return weight.get(key); weight.set(key, false); if (d > 14 || k < 0) return false; let r = tablesAt(p, k).length > 0 || Boolean(serviceAt.get(p)?.some((s) => /calls/.test(s.how) || graph.get(p)[k]?.bare.includes(s.name.toLowerCase()))); if (!r) for (const e of graph.next(p, k)) { if (graph.here.get(e.to)?.test) continue; if (heavy(e.to, e.piece, d + 1)) { r = true; break; } } weight.set(key, r); return r; };
  const doesAt = (p, l, u) => { const t = (graph.here.get(p)?.code.split('\n').slice(Math.max(0, l - 3), l + 1).join(' ') ?? '').toLowerCase(); return /\b(insert\s+into|delete\s+from|update\s+["`\w.]+\s+set|truncate\s)|[.>:](insert|update|delete|upsert|destroy|save|create|remove|bulk_create|store|attach|detach|sync|add|executeupdate)(_\w+|all|many|one|async|range)?!?\s*[(<]/.test(t) ? 'changes' : !/change|write|add/.test(u.does) || /\bselect\b|\bfrom\b|[.>:](find|query|get|first|where|all|fetch|load|findfirst|findmany)\w*\s*[(<]/.test(t) ? 'reads' : 'changes'; };
  // A type or a fixed value is no step: nothing happens there.
  const acts = (p, k) => { const b = graph.get(p)[k], f = graph.here.get(p); if (!b?.name) return true; if (!/^(javascript|typescript|vue|svelte)$/.test(f?.lang)) return !/^[A-Z][A-Z\d_]+$/.test(b.name); const row = b.bare.slice(0, 400); if (/^\s*(?:export\s+)?(?:declare\s+)?(?:type|interface|enum)\s/.test(row)) return false; return !/^\s*(?:export\s+)?(?:const|let|var)\s/.test(row) || /=>|\bfunction\b|=\s*(?:\w+\.)*\w+(?:<[^>]*>)?\(\s*(?:async\b|\(|function|["'`{])/.test(row); };
  const walk = (p, k, lane, depth, via) => {
    const key = `${p}\0${k}`; if (seen.has(key) || steps.length > 80 || depth > 12 || k < 0) return; seen.add(key); const b = graph.get(p)[k]; if (!b) return;
    const todo = [];
    for (const u of tablesAt(p, k)) todo.push({ line: u.lines.find((l) => l >= b.first && l <= b.end) ?? u.lines[0], table: u });
    for (const s of serviceAt.get(p) ?? []) if (/calls/.test(s.how) && s.line >= b.first && s.line <= b.end) todo.push({ line: s.line, service: s });
    for (const e of graph.next(p, k)) if (!graph.here.get(e.to)?.test && e.piece >= 0 && !/only one place|these places/.test(e.how)) todo.push({ line: e.line, e });
    // f(g()) on one line: what stands inside runs first.
    const rows = b.bare.split('\n'), col = (t) => (t.e?.word ? rows[t.line - b.first]?.indexOf(t.e.word) ?? 0 : 0); todo.sort((a, b2) => a.line - b2.line || col(b2) - col(a));
    for (const t of todo) {
      if (t.table) { const last = steps.at(-1), does = doesAt(p, t.line, t.table); if (last?.tables && last.from === lane && last.fn === b.name) { if (!last.tables.includes(t.table.table)) last.tables.push(t.table.table); if (does !== last.does) last.does = 'reads and changes'; } else steps.push({ from: lane, to: 'Database', does, tables: [t.table.table], fn: b.name, file: p, line: t.line, sure: t.table.sure === 'proven' ? 'proven' : 'best guess', via }); continue; }
      if (t.service) { if (!steps.some((s) => s.to === t.service.name && s.from === lane)) steps.push({ from: lane, to: t.service.name, say: `calls ${t.service.name}`, fn: b.name, file: p, line: t.line, sure: 'proven', via }); continue; }
      const { e } = t, next = graph.get(e.to)?.[e.piece], to = laneOf(e.to); if (!next) continue;
      if (e.to === p || (to === lane && !say(e.to, next.name)) || !next.name || partOf(e.to)?.kind === 'database' || !acts(e.to, e.piece)) { if (to !== lane && !acts(e.to, e.piece)) continue; walk(e.to, e.piece, lane, depth + 1, via); continue; }
      const own = (inMany.get(e.to) ?? 99) < SHARED_FROM || to === 'Sign-in and permissions' || doors.has(e.to) || say(e.to, next.name);
      if (!own && !heavy(e.to, e.piece)) continue; if (seen.has(`${e.to}\0${e.piece}`)) continue;
      if (!heavy(e.to, e.piece) && !say(e.to, next.name) && !/^calls /.test(e.how)) continue;
      const step = { from: lane, to, say: say(e.to, next.name), fn: next.name, target: e.to, file: p, line: e.line, word: e.word, via, sure: /^calls /.test(e.how) ? graph.links.calls.find((c) => c.file === p && c.line === e.line)?.sure === 'proven' ? 'proven' : 'best guess' : 'proven' };
      steps.push(step); if ((inMany.get(e.to) ?? 99) < many || to !== 'Sign-in and permissions') walk(e.to, e.piece, to, depth + 1, step); // the same check before many features is one step, not ten
    }
  };
  const starts = []; if (feature.from?.length) for (const s of feature.from) { const [f, n] = s.split('#'); for (const k of graph.find(f, n) ?? []) starts.push([f, k, n]); } else for (const id of feature.ways) { const w = byId.get(id); const k = w.line > 1 ? [graph.pieceAt(w.file, w.line)] : graph.get(w.file).map((_, i) => i).filter((i) => !graph.get(w.file)[i].inside); if (w.kind === 'screen') { const main = k.find((i) => graph.get(w.file)[i].name === 'default' || /^\s*export\s+default\b/.test(graph.get(w.file)[i].bare)) ?? k.find((i) => graph.get(w.file)[i].name) ?? k[0]; if (main !== undefined) starts.push([w.file, main, w.name, w.name]); } else for (const x of k) starts.push([w.file, x, w.name]); }
  const isScreen = (f) => laneOf(f) === 'Screen' ? 0 : 1; starts.sort((a, b) => isScreen(a[0]) - isScreen(b[0]));
  const who = feature.who ?? 'People';
  for (const [f, k, n, page] of starts) { if (seen.has(`${f}\0${k}`)) continue; const b = graph.get(f)[k]; if (!b || (!b.name && starts.length > 1 && !heavy(f, k))) continue; const lane = laneOf(f), step = { from: who, to: lane, say: say(f, b.name) ?? (page ? `opens ${page}` : null), fn: b.name || n, target: f, file: f, line: b.line, sure: 'proven', start: true }; steps.push(step); walk(f, k, lane, 0, step); }
  if (!steps.length && feature.ways.length) { const w = byId.get(feature.ways[0]); steps.push({ from: who, to: laneOf(w.file), say: null, fn: w.name, target: w.file, file: w.file, line: w.line ?? 1, sure: 'proven', start: true }); }
  // Too many steps cannot be read. Starts, changes, services and sign-in stay; then what has plain words; the rest is counted.
  const rank = (s) => (s.start ? 0 : /changes/.test(s.does ?? '') || services.some((x) => x.name === s.to) ? 1 : s.say ? 1 : s.to === 'Sign-in and permissions' ? 2 : s.to === 'Database' ? 3 : 4);
  const same = new Set(), unique = steps.filter((s) => { const key = s.tables ? `${s.from}${s.does}${s.tables}` : `${s.from}${s.to}${s.say ?? s.fn}`; if (same.has(key)) return false; same.add(key); return true; });
  // A step is drawn together with the steps that lead to it, so no arrow starts where nothing arrived.
  const keep = new Set(); for (const s of unique.map((x, i) => [rank(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2])) { const chain = []; for (let x = s; x; x = x.via) if (!keep.has(x)) chain.push(x); if (keep.size + chain.length <= MAX_STEPS) chain.forEach((x) => keep.add(x)); }
  const drawn = steps.filter((s) => keep.has(s)), lanes = [...new Set(drawn.flatMap((s) => [s.from, s.to]))];
  const last = (l) => (l === who ? 0 : l === 'Screen' ? 1 : l === 'Database' ? 8 : services.some((s) => s.name === l) ? 9 : 5); lanes.sort((a, b) => last(a) - last(b));
  return { lanes, steps: drawn.map(({ via, ...s }) => ({ ...s, say: s.say ?? (s.tables ? `${s.does} ${s.tables.slice(0, 2).join(', ')}${s.tables.length > 2 ? ` and ${s.tables.length - 2} more` : ''}` : plain(String(s.fn ?? 'goes on'))), ...(s.say ? {} : { from_code: true }) })), not_drawn: Math.max(0, unique.length - drawn.length) };
}

// ---------- the flows ----------
const itemsOf = (list) => list.flatMap((x) => (typeof x === 'string' ? [x] : x.choose.flatMap((c) => itemsOf(c.then))));
const firsts = (list) => { const x = list[0]; return x === undefined ? [] : typeof x === 'string' ? [x] : x.choose.flatMap((c) => firsts(c.then)); };
const lasts = (list) => { const x = list.at(-1); return x === undefined ? [] : typeof x === 'string' ? [x] : x.choose.flatMap((c) => lasts(c.then)); };
function pairsOf(list, before = []) { const out = []; let prev = before; for (const x of list) { const now = typeof x === 'string' ? [x] : firsts([x]); for (const a of prev) for (const b of now) out.push([a, b]); if (typeof x !== 'string') for (const c of x.choose) out.push(...pairsOf(c.then)); prev = lasts([x]); } return out; }

function flowsOf(features, words, leads) {
  const groups = new Map(); for (const f of features.features) { const w = f.who ?? 'People'; if (!groups.has(w)) groups.set(w, []); groups.get(w).push(f.name); }
  return [...groups].map(([who, names]) => {
    const given = words.flows?.find((f) => f.who === who), steps = given?.steps ?? (names.length > 1 ? [{ choose: names.map((n) => ({ when: n.toLowerCase(), then: [n] })), again: true }] : names);
    const links = pairsOf(steps).map(([a, b]) => { const p = leads.find((l) => l.a === a && l.b === b); return { from: a, to: b, ...(p ? { sure: 'proven', file: p.file, line: p.line } : { sure: given ? 'read by the AI' : 'best guess' }) }; });
    return { who, person: words.people?.find((p) => p.name === who)?.person ?? !/itself|by hand|timer|tools?\b/i.test(who), by: given ? 'AI' : 'script', steps, links };
  });
}

export function makeDiagrams(project, map = buildMap(project), inventory = takeInventory(project, map)) {
  sortProject(project, map, inventory); const kinds = readJson(at(project, 'kinds.json')), features = readJson(at(project, 'features.json')); if (!features) throw new Error('Run features.js PROJECT first.');
  const words = readJson(at(project, 'diagrams-words.json')) ?? {}, graph = makeGraph(project, map, inventory), { parts, kindOf, not_sure } = findParts(project, map, graph, kinds, features, inventory);
  const service = (n) => words.services?.[n]; const services = findServices(project, map, graph, kindOf).filter((s) => service(s.name) !== false).map((s) => ({ ...s, what: service(s.name) ?? s.what }));
  const partOfFile = new Map(parts.flatMap((p) => p.files.map((f) => [f, p]))), partOf = (f) => partOfFile.get(f);
  // Level 3: the pieces inside each part. Level 4 is made of their files.
  const boxOfFile = new Map(), boxes = {}; for (const p of parts) if (p.files.length) { const c = components(p, graph, partOf); for (const b of c.boxes) { const loose = b.id.endsWith('/*') ? words.parts?.[b.id.slice(0, -2)] : null, w = words.parts?.[b.id] ?? (loose ? `${loose}, loose files` : null); b.name = w ?? big(plain(b.name)); if (!w) b.from_code = true; for (const f of b.files) boxOfFile.set(f, b); } boxes[p.id] = c; }
  const person = (n) => words.people?.find((x) => x.name === n), groups = [...new Set(features.features.map((f) => f.who ?? 'People'))], byId = new Map(features.ways.map((w) => [w.id, w]));
  const people = groups.map((name) => { const list = features.features.filter((f) => (f.who ?? 'People') === name); const w = byId.get(list[0].ways[0]); return { name, person: person(name)?.person ?? !/itself|by hand|timer|tools?\b/i.test(name), ...(person(name)?.what ? { what: person(name).what } : {}), features: list.map((f) => f.name), proof: { file: w.file, line: w.line ?? 1, word: null }, to: [...list.flatMap((f) => f.ways.map((id) => partOf(byId.get(id).file)?.id)).filter(Boolean).reduce((m, x) => m.set(x, (m.get(x) ?? 0) + (parts.find((p) => p.id === x).kind === 'ui' ? 100 : 1)), new Map())].sort((a, b) => b[1] - a[1]).map(([x]) => x) }; }); // the screens first: that is where a person starts
  const links = linkUp(graph, (f) => partOf(f)?.id).map((l) => ({ ...l, what: 'uses' }));
  const dbIs = parts.find((p) => p.id === 'database'); if (dbIs) { const to = new Map(); for (const u of graph.links.uses) { const p = partOf(u.file); if (!p || p.id === 'database' || graph.here.get(u.file)?.test || /^(points|names it)/.test(u.does)) continue; const o = to.get(p.id) ?? { from: p.id, to: 'database', n: 0, file: u.file, line: u.lines[0], word: null, sure: u.sure === 'proven' ? 'proven' : 'best guess', what: 'reads' }; o.n += 1; if (/change|write|add|delete|sets/.test(u.does)) o.what = 'reads and changes'; if (o.sure !== 'proven' && u.sure === 'proven') Object.assign(o, { sure: 'proven', file: u.file, line: u.lines[0] }); to.set(p.id, o); } for (const o of to.values()) { const i = links.findIndex((l) => l.from === o.from && l.to === 'database'); if (i >= 0) links.splice(i, 1); links.push(o); } }
  for (let i = links.length - 1; i >= 0; i -= 1) if (links[i].from === 'database') links.splice(i, 1); // the table files use helpers; the database itself calls nobody
  for (const s of services) { const from = new Map(); for (const p of s.places) { const x = partOf(p.file); if (x) from.set(x.id, from.get(x.id) ?? { from: x.id, to: `service:${s.name}`, n: 0, file: p.file, line: p.line, word: p.word, sure: 'proven', what: 'uses' }); if (x) from.get(x.id).n += 1; } links.push(...from.values()); }
  for (const s of [...services]) if (!links.some((l) => l.to === `service:${s.name}`)) services.splice(services.indexOf(s), 1); // named only in a setting or a text
  // Level 4: the functions of each file, the ones that do something first.
  const code = {}; for (const p of parts) for (const f of p.files) { const g = graph.here.get(f); if (!g) continue; const does = (x) => !/^\s*(?:export\s+)?(?:declare\s+)?(?:type|interface|enum)\s/.test(x.bare) && !(/^\s*(?:export\s+)?(?:const|let|var)\s/.test(x.bare.slice(0, 200)) && !/=>|\bfunction\b/.test(x.bare.slice(0, 600))) && !/^[A-Z][A-Z\d_]+$/.test(x.name), rows = g.text.split('\n'), where = (x) => { for (let l = x.line; l <= Math.min(rows.length, x.line + 14); l += 1) if (rows[l - 1].includes(x.name)) return l; return null; }, list = graph.get(f).filter((x) => x.name && !x.inside && x.name !== 'default').sort((a, b) => Number(does(b)) - Number(does(a)) || a.line - b.line).map((x) => [x.name, where(x)]).filter(([, l]) => l); const once = new Map(list.map(([n, l]) => [n, l])); code[f] = [...once].slice(0, 40); }
  const labels = { functions: words.functions ?? {}, partOf, compOf: (f) => boxOfFile.get(f)?.name };
  const steps = {}; for (const f of features.features) steps[f.name] = stepsOf(graph, f, features, parts, services, kindOf, labels);
  const inFeature = new Map(); for (const f of features.features) for (const id of f.ways) { const k = byId.get(id).file; inFeature.set(k, [...(inFeature.get(k) ?? []), f.name]); }
  const own = new Map(); for (const f of features.features) for (const x of f.files) if (x.in < SHARED_FROM) own.set(x.file, [...(own.get(x.file) ?? []), f.name]);
  const leads = pageLinks(graph, features).flatMap((l) => (inFeature.get(l.from) ?? own.get(l.from) ?? []).flatMap((a) => (inFeature.get(l.to) ?? []).filter((b) => b !== a).map((b) => ({ a, b, file: l.from, line: l.line }))));
  const tables = findRelations(graph.files, graph.tables ?? graph.links.tables);
  const r = { made: new Date().toISOString(), ...(words.said ? { by_owner: true } : {}), worded: Boolean(words.when),
    c4: { system: { name: words.system?.name ?? path.basename(project), ...(words.system?.what ? { what: words.system.what } : {}) }, people, services: services.map(({ places, ...s }) => ({ ...s, file: places[0].file, line: places[0].line, word: places[0].word, n: places.length })), parts: parts.map((p) => ({ ...p, what: words.runs?.[p.id] ?? p.what })), links, inside: Object.fromEntries(Object.entries(boxes)), code, not_sure },
    uml: { flows: flowsOf(features, words, leads), steps, tables }, leads: leads.slice(0, 400) };
  return r;
}

export function writeDiagrams(project, map, inventory) { const r = makeDiagrams(project, map, inventory); makeFolder(project); const file = at(project, 'diagrams.json'); saveJson(file, r, 0); const check = checkDiagrams(project, file); saveJson(file, { ...r, check }, 0); return { ...r, check }; }

/** Plain words and flows from the AI. They may name only what is there. */
export function takeWords(project, file, said) {
  const r = readJson(at(project, 'diagrams.json')), f = readJson(at(project, 'features.json')); if (!r) throw new Error('Run diagrams.js PROJECT first.');
  const given = JSON.parse(fs.readFileSync(file, 'utf8')), wrong = [], ids = new Set(Object.values(r.c4.inside).flatMap((c) => c.boxes.map((b) => b.id))), fns = new Set(Object.entries(r.c4.code).flatMap(([p, l]) => l.flatMap(([n]) => [n, `${p}#${n}`])));
  for (const s of Object.values(r.uml.steps)) for (const x of s.steps) if (x.fn) { fns.add(x.fn); fns.add(`${x.target ?? x.file}#${x.fn}`); }
  const groups = new Map(); for (const x of f.features) groups.set(x.who ?? 'People', [...(groups.get(x.who ?? 'People') ?? []), x.name]);
  for (const k of Object.keys(given.parts ?? {})) if (!ids.has(k) && !ids.has(`${k}/*`)) wrong.push(`there is no piece ${k}`);
  for (const k of Object.keys(given.functions ?? {})) if (!fns.has(k)) wrong.push(`there is no function ${k}`);
  for (const k of Object.keys(given.services ?? {})) if (!r.c4.services.some((s) => s.name === k) && given.services[k] !== false) wrong.push(`there is no service ${k}`);
  for (const p of given.people ?? []) if (!groups.has(p.name)) wrong.push(`nobody is called ${p.name}`);
  for (const w of given.flows ?? []) {
    const all = groups.get(w.who); if (!all) { wrong.push(`there is no flow for ${w.who}`); continue; }
    const shape = (l) => { if (!Array.isArray(l) || !l.length) return wrong.push(`${w.who}: a branch is empty`); for (const x of l) if (typeof x !== 'string') { if (!Array.isArray(x?.choose) || x.choose.length < 2) wrong.push(`${w.who}: a choice needs two ways or more`); else for (const c of x.choose) { if (!c.when?.trim()) wrong.push(`${w.who}: a way out of a choice has no words`); if (c.then?.length || !c.then) shape(c.then); } } };
    shape(w.steps); if (wrong.length) continue; const have = itemsOf(w.steps); for (const n of have) if (!all.includes(n)) wrong.push(`${w.who}: "${n}" is no feature of theirs`); for (const n of all) { const k = have.filter((x) => x === n).length; if (!k) wrong.push(`${w.who}: "${n}" is missing`); if (k > 1) wrong.push(`${w.who}: "${n}" stands there ${k} times`); }
  }
  if (wrong.length) throw new Error(`Nothing was kept. ${wrong.slice(0, 15).join('; ')}`);
  const old = readJson(at(project, 'diagrams-words.json')) ?? {}; saveJson(at(project, 'diagrams-words.json'), { ...old, ...given, ...(said || old.said ? { said: said ?? old.said } : {}), when: new Date().toISOString() });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, ...rest] = process.argv.slice(2);
  try {
    if (!where) throw new Error('Usage: diagrams.js PROJECT [words | take FILE [--said "WORDS"]]'); const project = fs.realpathSync(where);
    if (rest[0] === 'take') { const i = rest.indexOf('--said'); takeWords(project, rest[1], i < 0 ? undefined : rest[i + 1]); }
    const r = writeDiagrams(project);
    if (rest[0] === 'words') {
      console.log('PEOPLE'); for (const p of r.c4.people) console.log(`  ${p.name}: ${p.features.join(' | ')}`); console.log('SERVICES'); for (const s of r.c4.services) console.log(`  ${s.name}: ${s.what} (${s.file}:${s.line})`); console.log('PARTS THAT RUN'); for (const p of r.c4.parts) console.log(`  ${p.id}: ${p.name}, ${p.what}, ${p.files.length} files`);
      console.log('PIECES'); for (const [k, c] of Object.entries(r.c4.inside)) for (const b of c.boxes) console.log(`  [${k}] ${b.id}: ${b.files.length} files`);
      console.log('STEPS'); for (const [n, s] of Object.entries(r.uml.steps)) { console.log(`  ${n}`); for (const x of s.steps) console.log(`    ${x.from} -> ${x.to}: ${x.say}${x.to === 'Database' ? '' : `   [${x.target ?? x.file}#${x.fn}]`}`); }
      console.log('PAGES THAT LEAD TO PAGES'); for (const k of new Set(r.leads.map((l) => `${l.a} -> ${l.b}`))) console.log(`  ${k}`);
    } else console.log(JSON.stringify({ people: r.c4.people.length, services: r.c4.services.map((s) => s.name), parts: r.c4.parts.map((p) => `${p.id} ${p.files.length}`), pieces: Object.values(r.c4.inside).reduce((n, c) => n + c.boxes.length, 0), flows: r.uml.flows.length, features: Object.keys(r.uml.steps).length, steps: Object.values(r.uml.steps).reduce((n, s) => n + s.steps.length, 0), tables: r.uml.tables.tables.length, relations: r.uml.tables.links.length, leads: r.leads.length, wrong: r.check.wrong.slice(0, 8) }));
  } catch (e) { console.error(e.stack?.split('\n').slice(0, process.env.ZI_DEBUG ? 6 : 1).join('\n')); process.exitCode = 1; }
}
