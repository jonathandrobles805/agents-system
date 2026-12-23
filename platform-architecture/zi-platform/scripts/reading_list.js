// The files an AI should read to look for problems, in order, within a limit. Every code file is scored by this script.
// Money, keys, login and permissions first, then real actions, then odd findings. What is left out is counted and named.
import fs from 'node:fs';
import path from 'node:path';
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
const TIMED = /\b(cron|schedule|setInterval|expires?At|retention|housekeeping|ttl)\b/gi;
const ODD = [
  [/catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined)\s*\)/g, 'an error is swallowed'],
  [/\b(TODO|FIXME|HACK|XXX)\b/g, 'a note that work is unfinished'],
  [/\b(mock|fake|dummy|placeholder|hard-?coded)(Data|Balance|User|Price|Response|s)?\b/gi, 'may show made-up data'],
  [/dangerouslySetInnerHTML|\beval\(|\$queryRawUnsafe|\bexec\(/g, 'a risky way of writing'],
];
const NO_LOGIC = /(^|\/)(node_modules|dist|build|generated|__generated__|migrations|locales?|i18n|translations|fixtures|seeds?|stories|public|vendor)\/|\.d\.ts$|(^|\/)[\w.-]+\.config\.[cm]?[jt]s$|\.(seed|gen)\.[jt]sx?$/;

const count = (text, pattern) => (text.match(pattern) ?? []).length;

export function readingList(project, map, inventory, { chars = 1_200_000, eachAtMost = 150_000 } = {}) {
  const apis = new Set(inventory.sections.find((s) => s.id === 'apis')?.items?.map((i) => i.file) ?? []);
  const usedBy = new Map();
  for (const f of map.files) for (const i of f.imports ?? []) if (i.resolved) usedBy.set(i.resolved, (usedBy.get(i.resolved) ?? 0) + 1);
  const scored = [];
  const setAside = { tests: 0, no_logic: 0 };
  const cannot = [];
  for (const f of map.files) {
    const js = /\.[cm]?[jt]sx?$/.test(f.path);
    const other = /\.(py|java|kts?|go|rs|swift|cs|rb|php|vue|svelte|scala|dart|exs?|sol)$/.test(f.path);
    if (!js && !other) continue;
    if (f.not_read) { cannot.push({ file: f.path, why: f.not_read }); continue; }
    if (TEST.test(f.path)) { setAside.tests += 1; continue; }
    if (NO_LOGIC.test(f.path)) { setAside.no_logic += 1; continue; }
    let raw;
    try { raw = fs.readFileSync(path.join(project, f.path), 'utf8'); } catch { cannot.push({ file: f.path, why: 'could not be opened' }); continue; }
    const code = js ? readable(raw, false).code : raw;
    const why = [];
    const receives = apis.has(f.path) || count(code, RECEIVES) > 0;
    const writes = count(code, WRITES);
    const reads = count(code, READS);
    const leaves = count(code, LEAVES);
    // Doing something with money counts; a page that only mentions a price counts little.
    const acts = (receives ? 1 : 0) + (writes ? 1 : 0) + (leaves ? 0.5 : 0);
    let points = 0;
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
    // Shared code that waits for something or keeps something can be wrong for everyone, whatever words it uses.
    const waits = count(code, /\bawait\b|\.then\(/g);
    if (waits && (usedBy.get(f.path) ?? 0) >= 5) { points += 2; why.push('shared code that waits for something'); }
    // What runs on the server for every user matters more than a page or a script that someone starts by hand.
    if (/\.[jt]sx$/.test(f.path) && !receives && !(writes || waits > 2)) points *= 0.5;
    if (/(^|\/)scripts?\//.test(f.path)) points *= 0.4;
    const users = usedBy.get(f.path) ?? 0;
    if (points && users >= 5) { points *= 1 + Math.min(Math.log10(users) / 4, 0.5); why.push(`used by ${users} files`); }
    if (points) scored.push({ file: f.path, points: Math.round(points * 10) / 10, chars: raw.length, why });
    else scored.push({ file: f.path, points: 0, chars: raw.length, why: [] });
  }
  // A small file with money in it is worth more, for the reading it costs, than one more very long file.
  const worth = (s) => s.points / Math.max(s.chars / 10_000, 0.3) ** 0.4;
  scored.sort((a, b) => worth(b) - worth(a) || (a.file < b.file ? -1 : 1));
  const read = [];
  const later = [];
  let used = 0;
  for (const s of scored) {
    if (s.points && s.chars <= eachAtMost && used + s.chars <= chars) { read.push(s); used += s.chars; } else later.push(s);
  }
  return { read, not_read: later.filter((s) => s.points), no_sign: later.filter((s) => !s.points).map((s) => s.file), set_aside: setAside, could_not_read: cannot, chars: used };
}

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
