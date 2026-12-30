// passes.js: three looks at what one reader of one file cannot see. A script makes each work list; a fresh AI answers the
// same questions for every item (agents/pass-checker.md). What it finds goes to the second check like any other report.
//   pairs     two places that must agree: a call and its API, a table and who uses it, a setting name, a status word
//   timing    files that save in steps, or read and then save: stopped halfway, or done twice at once
//   outside   calls that leave the program: failure, waiting, trying again, checking what comes in
import fs from 'node:fs';
import path from 'node:path';
import { codeLanguage } from './inspect_project.js';
import { folderOf, saveFile } from './store.js';
import { TEST } from './screens.js';

export const PASSES = ['pairs', 'timing', 'outside'];
const PER_LIST = 40; // items for one agent
const WRITE = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany|destroy|save|insert|insertOne|updateOne|deleteOne|bulkCreate|setItem|Exec|SaveChanges)\(|\b(INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+[\w."`]+\s+SET)\b/;
const READ = /\.(findMany|findFirst|findUnique|findOne|findById|findByPk|getItem)\(|\bSELECT\b.+\bFROM\b/;
const OUT = /\b(fetch|axios(\.\w+)?|got|ky|sendMail|sendEmail|publish|enqueue|readContract|writeContract|sendTransaction)\s*\(|\b(requests|httpx|http)\.(get|post|put|patch|delete)\(|\b(stripe|paypal|twilio|resend|openai|anthropic|s3)\.\w+[.(]|['"`]\/[\w/-]*(webhooks?|events?|callback|notify)['"`]|^(?!\s*(import|require)\b).*\bwebhooks?\.\w+\(/i;
const SETTING = /(?:process\.env\.|import\.meta\.env\.|os\.environ(?:\.get)?[[(]['"]|os\.getenv\(['"]|Deno\.env\.get\(['"])([A-Z][A-Z0-9_]{2,})|process\.env\[['"]([A-Z][A-Z0-9_]{2,})/g;
const SETTING_FILE = /(^|\/)(\.env\.(example|sample|template)|(docker-)?compose[^/]*\.ya?ml|Dockerfile[^/]*|vercel\.json|fly\.toml|wrangler\.(toml|jsonc?))$|^\.github\/workflows\//;
const STATUS = /\b\w*(?:status|state|role|type|kind)\b['"]?\s*(?:===?|!==?|=|:)\s*['"]([A-Za-z][\w-]{2,})['"]/gi;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const some = (list, n = 8) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`;

export function workLists(project, map, inventory) {
  const files = [];
  for (const f of map.files) {
    if (f.not_read || TEST.test(f.path) || /(^|\/)(node_modules|generated)\//.test(f.path)) continue;
    if (!codeLanguage(f.path) && !SETTING_FILE.test(f.path)) continue;
    try { files.push({ path: f.path, lines: fs.readFileSync(path.join(project, f.path), 'utf8').split('\n') }); } catch { /* the map already names it */ }
  }
  const code = files.filter((f) => codeLanguage(f.path));
  const where = (pattern, list = code, skip = null) => list.flatMap((f) => f.lines.flatMap((l, i) => (l.length < 2000 && pattern.test(l) && `${f.path}:${i + 1}` !== skip ? [`${f.path}:${i + 1}`] : [])));
  const items = { pairs: [], timing: [], outside: [] };
  const section = (id) => inventory.sections.find((s) => s.id === id)?.items ?? [];
  const declared = new Set(section('apis').map((a) => `${a.file}:${a.line}`));
  for (const api of section('apis')) {
    // The fixed part of the address: "/orders/:id/refund" is called as `/orders/${id}/refund`.
    // The list writes "POST /wallet/send"; a caller writes only the address.
    const fixed = api.name.replace(/^[A-Z]+ /, '').split(/[:{[*]/)[0];
    if (fixed.length < 3 || !fixed.includes('/')) continue;
    // A line that declares an API is not a caller of one.
    const calls = where(new RegExp(`['"\`]${escape(fixed)}`), code).filter((at) => !declared.has(at));
    if (calls.length) items.pairs.push(`API ${api.name} is declared at ${api.file}:${api.line} and named at ${some(calls)}. Do what is sent, what is read and what comes back agree?`);
  }
  for (const t of section('tables')) {
    if (!/^\w{3,}$/.test(t.name)) continue;
    const uses = where(new RegExp(`\\b(FROM|INTO|UPDATE|JOIN)\\s+["\`]?${t.name}\\b|\\.${t.name}\\.(find|create|update|delete|upsert)`, 'i'), code, `${t.file}:${t.line}`);
    if (uses.length) items.pairs.push(`Table ${t.name} is declared at ${t.file}:${t.line} and used at ${some(uses)}. Do the column names, types, units and rules agree?`);
  }
  const names = new Map();
  for (const f of code) f.lines.forEach((l, i) => { for (const m of l.matchAll(SETTING)) { const n = m[1] ?? m[2]; names.set(n, [...(names.get(n) ?? []), `${f.path}:${i + 1}`]); } });
  const given = files.filter((f) => SETTING_FILE.test(f.path));
  if (given.length) for (const [n, at] of names) if (!/^(NODE_ENV|CI|HOME|PATH|PORT|TZ)$/.test(n) && !where(new RegExp(`\\b${n}\\b`), given).length) items.pairs.push(`Setting ${n} is read at ${some(at)} and set in none of ${some(given.map((f) => f.path), 4)}. What happens when it is missing?`);
  const words = new Map();
  for (const f of code) f.lines.forEach((l, i) => { if (l.length < 2000) for (const m of l.matchAll(STATUS)) words.set(m[1], [...(words.get(m[1]) ?? []), `${f.path}:${i + 1}`]); });
  const spellings = new Map();
  for (const w of words.keys()) { const k = w.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(.)\1/g, '$1').replace(/(ed|d)$/, ''); spellings.set(k, [...(spellings.get(k) ?? []), w]); }
  for (const [, same] of spellings) if (same.length > 1) items.pairs.push(`The words ${same.map((w) => `"${w}" (${some(words.get(w), 3)})`).join(' and ')} look like one value written two ways. Are they?`);
  for (const [w, at] of words) if (at.length === 1) items.pairs.push(`The value "${w}" stands in one place only, ${at[0]}. Does something elsewhere set or check it under another word?`);

  for (const f of code) {
    const writes = where(WRITE, [f]).map((x) => x.slice(f.path.length + 1));
    const reads = where(READ, [f]).map((x) => x.slice(f.path.length + 1));
    if (writes.length >= 2 || (writes.length && reads.length)) items.timing.push(`${f.path}: saves at line ${some(writes, 12)}${reads.length ? `, reads at line ${some(reads, 12)}` : ''}. For each action here: what if it stops between the steps, and what if it runs twice at once?`);
    const out = where(OUT, [f]).map((x) => x.slice(f.path.length + 1));
    if (out.length) items.outside.push(`${f.path}: calls out at line ${some(out, 12)}. For each: is a failure handled, is there a time limit, can a retry do it twice, is what comes in verified?`);
  }
  return items;
}

const dir = (project) => path.join(folderOf(project), 'work');
export const passLists = (project) => (fs.existsSync(dir(project)) ? fs.readdirSync(dir(project)).filter((f) => /^pass-\w+-\d+\.txt$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []);

// The lists of a round of reading. `only`: the files that are read in this round; an item about none of them was already
// asked, or waits until its files are chosen.
export function writePasses(project, map, inventory, only) {
  for (const f of fs.readdirSync(dir(project))) if (/^pass-/.test(f)) fs.rmSync(path.join(dir(project), f));
  if (!only.size) return 0;
  const all = workLists(project, map, inventory);
  let n = 0;
  for (const name of PASSES) {
    const mine = all[name].filter((item) => [...only].some((f) => item.includes(`${f}:`)));
    for (let i = 0; i * PER_LIST < mine.length; i += 1) {
      saveFile(path.join(dir(project), `pass-${name}-${i + 1}.txt`), `${mine.slice(i * PER_LIST, (i + 1) * PER_LIST).map((x, k) => `${k + 1}. ${x}`).join('\n')}\n`);
      n += 1;
    }
  }
  return n;
}
