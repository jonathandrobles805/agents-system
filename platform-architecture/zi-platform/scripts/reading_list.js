// The files an AI should read to look for problems, in order. Every code file gets points by this script: how bad a mistake
// would be there (money, keys, login, permissions, stored data), from the words in the code. An estimate, not a promise.
// Measured on 4 projects against the repairs of the next 6 months, reading the top 20% of the code: 26 to 32% of all
// repairs, and 40 to 54% of the serious ones (login, permissions, money, data) were in it; luck gives 20%. The history of
// earlier repairs was left out: with it, fewer of the serious ones were found. reading_plan.js adds an AI's own score:
// at that size it found 2 to 4 more of every 100 repairs on 3 of the 4 projects, and the same on the last. For the few files with score 5
// alone it was no better than this script.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { codeLanguage } from './inspect_project.js';
import { hideSecrets } from './hide.js';
import { readable } from './links.js';
import { TEST } from './screens.js';

// [id, points, the words that show it in code, the words that show it in the file's own path, why it matters]
const TOPICS = [
  ['money', 5, /\b(stripe|paypal|charge|refund|invoice|payment|checkout|subscription|payout|withdraw|deposit|balance|transfer|swap|gas|slippage|price|amount|currency|fiat|exchange_?rate|satoshis?|cents|budget|payee|ledger)\w*/gi, /pay|bill|invoice|checkout|subscri|price|wallet|transfer|swap|stake|order|cart|refund|money|balance|currenc|budget|rate/i, 'money'],
  ['keys', 5, /\b(private_?key|secret|mnemonic|seed_?phrase|encrypt|decrypt|cipher|hmac|createHash|signature|signTransaction|signMessage|signTypedData|api_?key|keystore|passkey)\w*/gi, /crypt|secret|key(s|store|ring)?\b|sign(er|ing|ature)|vault|passkey|mnemonic/i, 'keys and secrets'],
  ['login', 4, /\b(password|session|signIn|signOut|login|logout|jwt|otp|oauth|authenticate|verifyToken|access_?token|refresh_?token|cookies?)\w*/gi, /auth|login|session|password|token|otp|sign-?in|account/i, 'login'],
  ['permissions', 4, /\b(role|permission|isAdmin|isOwner|authori[sz]e|canAccess|ability|forbidden|unauthori[sz]ed|FORBIDDEN|UNAUTHORIZED|ownerId|guard|policy)\w*/g, /permission|role|abilit|polic|guard|admin|member|access|middleware/i, 'who may do what'],
];
const RECEIVES = /['"]use server['"]|\.(mutation|query)\(|\b(app|router|server|fastify|api)\.(get|post|put|patch|delete|use|all)\(|export\s+(?:async\s+)?(?:function|const)\s+(?:GET|POST|PUT|PATCH|DELETE|loader|action|handler)\b|@(Get|Post|Put|Patch|Delete|Mutation|Query|MessagePattern|Cron|Process)\(/g;
const WRITES = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany|destroy|save|insert|insertInto|insertOne|updateOne|deleteOne|remove|bulkCreate|updateTable|deleteFrom|writeContract|sendTransaction|setItem|\$transaction|transaction)\(/g;
// Reading for someone is where one person can see another person's data, so it counts too.
const READS = /\.(findMany|findFirst|findUnique|findOne|findAll|findByPk|findById|find_by|selectFrom|aggregate|groupBy|objects\.(?:get|filter|all)|getItem|query)(?:OrThrow)?\(|\.select\([^)]*\)\s*\.from\(/g;
const LEAVES = /\b(fetch|axios|sendMail|sendEmail|publish|enqueue|readContract|request)\w*\s*[.(<]/g;
// Other languages write the same things in their own way. The lists above were made and measured on JavaScript and
// TypeScript and stay as they are there; these are added for every other language.
const RECEIVES_MORE = /@\w+\.(route|get|post|put|patch|delete)\(|@(Get|Post|Put|Patch|Delete|Request)Mapping\b|\[Http(Get|Post|Put|Patch|Delete)\b|\bhttp\.(ResponseWriter|HandleFunc)\b|\.(GET|POST|PUT|PATCH|DELETE)\(\s*"|\$_(GET|POST|REQUEST|COOKIE|FILES)\b|\bRoute::(get|post|put|patch|delete)\(|\bparams\[|#\[(get|post|put|patch|delete)\(/g;
const WRITES_MORE = /\.(Exec|ExecContext|Create|Save|Delete|Update|Updates|deleteById|saveAll|persist|SaveChanges|SaveChangesAsync|bulk_create)\(|\bsession\.(add|delete|commit)\(|\.(destroy|destroy_all|delete_all|update_all|update!|save!)(?![\w(])/g;
const SQL_WRITES = /\b(DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+[\w."`]+\s+SET|DROP\s+(TABLE|POLICY)|TRUNCATE|ALTER\s+TABLE|CREATE\s+(TABLE|POLICY)|GRANT\s+\w+|REVOKE\s+\w+)\b/gi;
// Files that are not code but decide what happens: the database, and who and what can reach the app.
const SETTINGS = /\.(sql|prisma|tf|rules)$|(^|\/)(Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|nginx[^/]*\.conf|traefik[^/]*\.(ya?ml|toml))$|(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/;
const ROWS = /^\s*(INSERT\s+INTO|COPY\s+\S+.*FROM\s+stdin|\(.*\)[,;]\s*$)/gim;
const MANY_ROWS = 20;
const TIMED = /\b(cron|schedule|setInterval|expires?At|retention|housekeeping|ttl)\b/gi;
const ODD = [
  [/catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined)\s*\)/g, 'an error is swallowed'],
  [/\b(TODO|FIXME|HACK|XXX)\b/g, 'a note that work is unfinished'],
  [/\b(mock|fake|dummy|placeholder|hard-?coded)(Data|Balance|User|Price|Response|s)?\b/gi, 'may show made-up data'],
  [/dangerouslySetInnerHTML|\beval\(|\$queryRawUnsafe|\bexec\(/g, 'a risky way of writing'],
];
// [the words in the code, how many are needed, points, why it matters]
const MORE = [
  [/\b(e-?mail|phone(Number)?|birth(day|date)|passport|kyc|ssn|iban|home_?address|full_?name)\b/gi, 3, 1.5, 'personal data'],
  [/\b(formData|multer|upload\w*|FileReader|parseCsv|DOMParser|unzip|deep_?link\w*|Linking\.|postMessage|onMessage)\b/gi, 1, 1.5, 'takes in files or messages from outside'],
  [/\b(sendTransaction|broadcast\w*|sendRawTransaction|writeContract|hardDelete\w*|deleteMany|refunds?|payouts?|DROP TABLE|unlink|rmSync)\b/g, 1, 2, 'something that cannot be undone'],
  [/\b(\$transaction|mutex|lock\w*|FOR UPDATE|queue\w*|retry\w*|retries|idempoten\w*|Promise\.(all|race)\w*)\b/gi, 1, 1.5, 'work at the same time, or tried again'],
  [/\b(openai|anthropic|generateText|chatCompletion\w*|llm|systemPrompt)\b/gi, 1, 1, 'uses AI'],
  [/\b(NODE_ENV|__DEV__|isDev\w*|testnet|mainnet|sandbox|featureFlag\w*|isFeatureEnabled)\b/g, 1, 0.75, 'behaves differently in test and real use'],
];

// What the project's own history says, for the questions to the owner: how often each file changed in the last year, how often to repair something, by how many people.
export function readHistory(project) {
  let log;
  try {
    if (execFileSync('git', ['-C', project, 'rev-parse', '--show-prefix'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) return null;
    log = execFileSync('git', ['-C', project, '-c', 'core.quotepath=off', 'log', '--no-merges', '--since=1 year ago', '--name-only', '--format=%x01%an%x02%s'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; }
  const seen = new Map();
  let commits = 0;
  for (const part of log.split('\x01').slice(1)) {
    const [head, ...names] = part.split('\n');
    const [who, subject] = head.split('\x02');
    const files = names.filter(Boolean);
    if (!files.length || files.length > 60) continue; // a move or a new format of everything says nothing about one file
    commits += 1;
    const repair = /\b(fix(e[sd])?|bug(fix)?|hotfix|revert|regression|crash)\b/i.test(subject);
    for (const f of files) {
      const h = seen.get(f) ?? { changes: 0, repairs: 0, people: new Set() };
      h.changes += 1;
      if (repair) h.repairs += 1;
      h.people.add(who);
      seen.set(f, h);
    }
  }
  return commits >= 20 ? seen : null;
}

// Set aside by folder or name. Not by these any more, because developers later repaired real mistakes there: hand-written
// code under public/ and database migrations (they change stored data).
const NO_LOGIC = /(^|\/)(node_modules|generated|__generated__)\/|(^|\/)[\w.-]+\.config\.[cm]?[jt]s$|(^|\/)(locales?|i18n|translations)\/(?!.*\.(vue|svelte|[jt]sx)$)|(^|\/)public\/(.*\/)?(vendor|libs?|third[-_]party)\/|\.d\.ts$|\.gen\.[jt]sx?$/;
// A folder or file name that usually means no logic. A name does not prove it, so these are not set aside: they wait at
// the end of the list, the AI scores them like any other file, and "everything" reads them.
const UNLIKELY = /(^|\/)(dist|build|fixtures|seeds?|stories|vendor)\/|\.seed\.[jt]sx?$/;

export const isSettings = (file) => SETTINGS.test(file);
export const isCodeFile = (file) => Boolean(codeLanguage(file)) || /\.sol$/.test(file) || isSettings(file);
const count = (text, pattern) => (text.match(pattern) ?? []).length;

export function readingList(project, map, inventory, { chars = 800_000, eachAtMost = 150_000, skip = new Set() } = {}) {
  const apis = new Set(inventory.sections.find((s) => s.id === 'apis')?.items?.map((i) => i.file) ?? []);
  const usedBy = new Map();
  const secret = new Set((map.withheld ?? []).map((w) => w.file));
  for (const f of map.files) for (const i of f.imports ?? []) if (i.resolved) usedBy.set(i.resolved, (usedBy.get(i.resolved) ?? 0) + 1);
  const scored = [];
  const setAside = { tests: 0, no_logic: 0 };
  const cannot = [];
  const aside = []; // tests and files without logic: named, never read for problems
  for (const f of map.files) {
    const js = /\.[cm]?[jt]sx?$/.test(f.path);
    if (!isCodeFile(f.path)) continue;
    if (f.not_read) { cannot.push({ file: f.path, why: f.not_read }); continue; }
    if (TEST.test(f.path)) { setAside.tests += 1; aside.push({ file: f.path, why: 'a test' }); continue; }
    if (NO_LOGIC.test(f.path)) { setAside.no_logic += 1; aside.push({ file: f.path, why: 'settings, translations, or made by a build' }); continue; }
    // A settings file with a password or key in it is not sent to the AI.
    if (SETTINGS.test(f.path) && secret.has(f.path)) { cannot.push({ file: f.path, why: 'holds a secret, so it is not sent to the AI' }); continue; }
    let raw;
    try { raw = fs.readFileSync(path.join(project, f.path), 'utf8'); } catch { cannot.push({ file: f.path, why: 'could not be opened' }); continue; }
    if (/\.sql$/.test(f.path) && count(raw, ROWS) >= MANY_ROWS) { setAside.no_logic += 1; aside.push({ file: f.path, why: 'mostly stored data, which can be about real people' }); continue; }
    if (SETTINGS.test(f.path) && hideSecrets(f.path, raw, { settings: true }) === null) { cannot.push({ file: f.path, why: 'holds a password that cannot be hidden, so it is not sent to the AI' }); continue; }
    const code = js ? readable(raw, false).code : raw;
    const why = [];
    const other = !js;
    const receives = apis.has(f.path) || count(code, RECEIVES) > 0 || (other && count(code, RECEIVES_MORE) > 0);
    const writes = count(code, WRITES) + (other ? count(code, WRITES_MORE) + count(code, SQL_WRITES) : 0);
    const reads = count(code, READS);
    const leaves = count(code, LEAVES);
    // Doing something with money counts; a page that only mentions a price counts little.
    const acts = (receives ? 1 : 0) + (writes ? 1 : 0) + (leaves ? 0.5 : 0);
    let points = 0;
    if (SETTINGS.test(f.path)) { points += 3; why.push('database or server settings'); }
    for (const [, worth, inCode, inPath, name] of TOPICS) {
      const times = count(code, inCode);
      const named = inPath.test(f.path);
      if (!times || (times < 3 && !named)) continue;
      points += worth * (0.3 + (named ? 0.5 : 0) + Math.min(times, 12) / 24) * (0.5 + acts);
      why.push(name);
    }
    if (receives) { points += 3; why.push('receives requests'); }
    if (writes) { points += Math.min(1 + writes / 2, 8); why.push(`changes stored data in ${writes} ${writes === 1 ? 'place' : 'places'}`); }
    if (reads) { points += Math.min(1 + reads / 2, 6); why.push(`reads stored data in ${reads} ${reads === 1 ? 'place' : 'places'}`); }
    if (leaves) { points += 1; why.push('calls something outside'); }
    if (count(code, TIMED) && acts) { points += 1.5; why.push('works with time limits or a schedule'); }
    for (const [pattern, name] of ODD) { const n = count(name.startsWith('a note') ? raw : code, pattern); if (n) { points += 0.75; why.push(name); } }
    for (const [pattern, need, worth, name] of MORE) if (count(code, pattern) >= need) { points += worth; why.push(name); }
    // Shared code that waits for something or keeps something can be wrong for everyone, whatever words it uses.
    const waits = count(code, /\bawait\b|\.then\(/g);
    if (waits && (usedBy.get(f.path) ?? 0) >= 5) { points += 2; why.push('shared code that waits for something'); }
    // What runs on the server for every user matters more than a page or a script that someone starts by hand.
    if (/\.[jt]sx$/.test(f.path) && !receives && !(writes || waits > 2)) points *= 0.5;
    if (/(^|\/)(scripts?|tools?|docs?|bench(marks)?|examples?|playground|demo)\/|\.(harness|bench)\.|(^|\/)[^/]*\.config\./.test(f.path)) points *= 0.1;
    // Small files that make or keep keys hold the whole project. They are never left for later because they are short.
    else if (/(^|\/)[^/]*(vault|crypt|keyring|mnemonic|secret|sign-?in|session|permission|polic(y|ies)|auth)[^/]*(\/[^/]*)*\.[cm]?[jt]s$/i.test(f.path) && points) points += 8;
    const users = usedBy.get(f.path) ?? 0;
    if (points && users >= 5) { points *= 1 + Math.min(Math.log10(users) / 4, 0.5); why.push(`used by ${users} files`); }
    // A script or an example that answers requests does not set the place of the database files.
    const handler = receives && !SETTINGS.test(f.path) && !/(^|\/)(scripts?|tools?|docs?|bench(marks)?|examples?|playground|demo)\//.test(f.path);
    if (UNLIKELY.test(f.path)) points = 0;
    if (points) scored.push({ file: f.path, points: Math.round(points * 10) / 10, chars: raw.length, why, ...(handler ? { receives: true } : {}) });
    else scored.push({ file: f.path, points: 0, chars: raw.length, why: [] });
  }
  // A small file with money in it is worth more, for the reading it costs, than one more very long file.
  const worth = (s) => s.points / Math.max(s.chars / 10_000, 0.3) ** 0.4;
  // A database or settings file never comes before the code that receives requests.
  const handlers = scored.filter((s) => s.points && s.receives).map(worth);
  const below = handlers.length ? Math.min(...handlers) * 0.999 : Infinity;
  const rank = (s) => (SETTINGS.test(s.file) ? Math.min(worth(s), below) : worth(s));
  scored.sort((a, b) => rank(b) - rank(a) || (a.file < b.file ? -1 : 1));
  const read = [];
  const later = [];
  let used = 0;
  for (const s of scored) {
    if (skip.has(s.file)) continue; // read in an earlier round
    if (s.points && s.chars <= eachAtMost && used + s.chars <= chars) { read.push(s); used += s.chars; } else later.push(s);
  }
  return { read, not_read: later.filter((s) => s.points), no_sign: later.filter((s) => !s.points).map((s) => s.file), set_aside: setAside, aside, order: scored, could_not_read: cannot, chars: used };
}

// A file too large for one reader is given out in pieces of whole lines, cut where something at the left edge starts, so
// that a function is not split when that can be helped.
export function inPieces(text, max) {
  const lines = text.split('\n');
  const out = [];
  let from = 0;
  let size = 0;
  let edge = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (i > from && /^[^\s})\]]/.test(lines[i]) && (!lines[i - 1].trim() || /^[})\]]/.test(lines[i - 1]))) edge = i;
    size += lines[i].length + 1;
    if (size > max && i > from) {
      const cut = edge > from ? edge : i;
      out.push({ lines: [from + 1, cut], chars: lines.slice(from, cut).join('\n').length });
      from = cut;
      size = lines.slice(cut, i + 1).join('\n').length + 1;
      edge = -1;
    }
  }
  out.push({ lines: [from + 1, lines.length], chars: lines.slice(from).join('\n').length });
  return out;
}

export const PER_READER = 130_000;
// A reader with fewer files looks closer. 12 is the number Cloudflare's security-audit-skill uses (MIT).
export const FILES_PER_READER = 12;
// Side by side readers: at most 12 files and 130,000 characters each, files of one folder together. Only a file that is larger by itself goes over.
export function groupsFor(files) {
  const groups = [];
  let now = 0;
  for (const f of [...files].sort((a, b) => (a.file < b.file ? -1 : 1))) {
    if (!groups.length || groups.at(-1).length >= FILES_PER_READER || now + f.chars > PER_READER) { groups.push([]); now = 0; }
    groups.at(-1).push(f);
    now += f.chars;
  }
  return groups;
}
// How many readers that will be. A file too large for one reader is given out in pieces, so it counts as its pieces.
export const readersFor = (files) => Math.max(1, groupsFor(files.flatMap((f) => { const n = Math.max(1, Math.ceil(f.chars / PER_READER)); return Array.from({ length: n }, () => ({ file: f.file, chars: f.chars / n })); })).length);

// Groups of about the same size for readers that work side by side. Files of one folder stay together.
export function shareOut(read, readers) {
  const size = read.reduce((n, f) => n + f.chars, 0) / readers;
  const groups = [[]];
  let now = 0;
  for (const f of [...read].sort((a, b) => (a.file < b.file ? -1 : 1))) {
    if (now >= size && groups.length < readers) { groups.push([]); now = 0; }
    groups.at(-1).push(f);
    now += f.chars;
  }
  return groups;
}
