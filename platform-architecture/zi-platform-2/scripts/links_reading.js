// links_reading.js: the AI looks at the links that the script is not sure about. Only after the owner's yes, because it uses
// the owner's Claude usage. Two kinds: a name or an address that fits more than one place, and a line that names a table
// without saying what it does with it. An answer without a reason, or with a place that was not offered, is refused.
//   node links_reading.js PROJECT                       how many, and about how much it uses
//   node links_reading.js PROJECT --yes --said "WORDS"  make the lists for the readers
//   node links_reading.js PROJECT --no --said "WORDS"   leave them on "not sure"
//   node links_reading.js PROJECT add NUMBER            check and keep the answers of one list
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TEST } from './screens.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

const PER_LIST = 60;
const DOES = ['reads it', 'changes it', 'reads and changes it', 'sets it up'];
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (project, ...p) => path.join(folderOf(project), ...p);
const hide = (s) => s.replace(/[A-Za-z0-9+/_=-]{24,}/g, (m) => (/\d/.test(m) && /[a-z]/i.test(m) ? '•••' : m)).replace(/((?:pass(?:word)?|secret|token|api_?key)\w*["']?\s*[:=]\s*)["'][^"']+["']/gi, '$1•••');
const lineText = (project, file, line) => { try { return fs.readFileSync(path.join(project, file), 'utf8').split('\n')[line - 1].trim().slice(0, 200); } catch { return null; } };
// An answer belongs to one line of code. When that line changes, the question is asked again.
const keyOf = (x) => [x.what, x.file, x.name, x.text].join('\0');

/** What is not sure: [{ what: 'file' | 'address' | 'table', file, line, name, text, options }] */
export function unclear(project, data = readJson(at(project, 'code-links.json'))) {
  if (!data) return [];
  const tables = (data.check?.missed ?? []).filter((m) => !TEST.test(m.file) && !/_(test|spec)\.\w+$|(^|\/)(tests?|spec)\/|Tests?\.\w+$/.test(m.file)).map((m) => ({ what: 'table', file: m.file, line: m.line, name: m.table, options: [] }));
  return [...(data.not_sure ?? []), ...tables].map((x) => ({ ...x, text: lineText(project, x.file, x.line) })).filter((x) => x.text);
}
const waiting = (project) => { const seen = readJson(at(project, 'links-ai.json')) ?? {}; return unclear(project).filter((x) => !(keyOf(x) in seen)); };

export function readingPlan(project) {
  const items = waiting(project), lists = Math.ceil(items.length / PER_LIST);
  const tokens = items.reduce((n, x) => n + (JSON.stringify(x).length) / 3.5 + 60, 0) + new Set(items.map((x) => x.file)).size * 700 + lists * 2500;
  return { items, lists, tokens: Math.ceil(tokens * 1.5 / 1000) * 1000 };
}

export function makeLists(project, yes, said) {
  if (!said?.trim()) throw new Error('Only the owner decides this: ask first, then add --said "THEIR WORDS".');
  makeFolder(project);
  const { items } = readingPlan(project), lists = [];
  if (yes) for (let i = 0; i < items.length; i += PER_LIST) lists.push(items.slice(i, i + PER_LIST));
  fs.mkdirSync(at(project, 'links-reading'), { recursive: true });
  const old = readJson(at(project, 'links-reading.json')), before = old?.lists ?? 0; // a list keeps its number
  lists.forEach((l, i) => saveJson(at(project, 'links-reading', `list-${before + i + 1}.json`), l.map((x, n) => ({ number: n + 1, what: x.what, file: x.file, line: x.line, text: hide(x.text), name: x.name, ...(x.options.length ? { places: x.options.map((o, k) => ({ place: k + 1, file: o.to, ...(o.name ? { address: o.name } : {}) })) } : {}), key: keyOf(x) }))));
  saveJson(at(project, 'links-reading.json'), { answer: yes ? 'yes' : 'no', said, when: new Date().toISOString(), lists: before + lists.length, left: yes ? [] : items.map(keyOf) });
  return openLists(project);
}

/** The lists whose answers are not kept yet: also after a restart. */
export function openLists(project) {
  const seen = readJson(at(project, 'links-ai.json')) ?? {}, n = readJson(at(project, 'links-reading.json'))?.lists ?? 0;
  return Array.from({ length: n }, (_, i) => i + 1).filter((i) => (readJson(at(project, 'links-reading', `list-${i}.json`)) ?? []).some((x) => !(x.key in seen)))
    .map((i) => ({ number: i, list: at(project, 'links-reading', `list-${i}.json`), answers: at(project, 'links-reading', `answers-${i}.json`) }));
}

/** True when the owner still has to say whether the AI may read. */
export function mustAsk(project) {
  const left = new Set(readJson(at(project, 'links-reading.json'))?.left ?? []), listed = new Set(openLists(project).flatMap((l) => readJson(l.list).map((x) => x.key)));
  return waiting(project).some((x) => !left.has(keyOf(x)) && !listed.has(keyOf(x)));
}

export function addAnswers(project, number) {
  const list = readJson(at(project, 'links-reading', `list-${number}.json`));
  if (!list) throw new Error(`There is no list ${number}.`);
  const given = readJson(at(project, 'links-reading', `answers-${number}.json`));
  if (!given) throw new Error(`The answers of list ${number} are not there, or they are not JSON.`);
  const wrong = [];
  for (const x of list) {
    const a = given[x.number];
    if (!a) wrong.push(`number ${x.number} has no answer`);
    else if (!(typeof a.why === 'string' && a.why.trim().length > 5)) wrong.push(`number ${x.number}: the reason is missing`);
    else if (x.what === 'table' ? !['no', 'not sure', ...DOES].includes(a.link) : !(a.link === 'none' || a.link === 'not sure' || x.places.some((p) => p.place === a.link))) wrong.push(`number ${x.number}: "${a.link}" is not one of the answers`);
  }
  for (const n of Object.keys(given)) if (!list.some((x) => String(x.number) === n)) wrong.push(`number ${n} is not on the list`);
  if (wrong.length) throw new Error(`Nothing was kept. ${wrong.slice(0, 15).join('; ')}`);
  const kept = readJson(at(project, 'links-ai.json')) ?? {};
  for (const x of list) { const a = given[x.number], place = x.places?.find((p) => p.place === a.link); kept[x.key] = { link: x.what === 'table' ? a.link : place ? { to: place.file, ...(place.address ? { name: place.address } : {}) } : a.link, why: a.why.trim() }; }
  saveJson(at(project, 'links-ai.json'), kept);
}

/** The links, with what the AI said. What it could not tell either stays on "not sure". */
export function withAnswers(project, r) {
  const ai = readJson(at(project, 'links-ai.json')); if (!ai) return r;
  const said = { how: '', sure: 'read by the AI' }, not = [], uses = [...r.uses], calls = [...r.calls], files = [...r.files], no = [];
  for (const x of r.not_sure) {
    const a = ai[keyOf({ ...x, text: lineText(project, x.file, x.line) })];
    if (!a || a.link === 'not sure') not.push(a ? { ...x, why: a.why } : x);
    else if (a.link !== 'none' && fs.existsSync(path.join(project, a.link.to))) (x.what === 'file' ? files : calls).push({ file: x.file, to: a.link.to, name: a.link.name ?? x.name, line: x.line, word: null, ...said, how: a.why });
  }
  const tables = new Set(r.tables.map((t) => t.name));
  for (const [k, a] of Object.entries(ai)) {
    const [what, file, name, text] = k.split('\0'); if (what !== 'table' || !tables.has(name)) continue;
    let line = 0; try { line = fs.readFileSync(path.join(project, file), 'utf8').split('\n').findIndex((l) => l.trim().slice(0, 200) === text) + 1; } catch { /* the file is gone */ }
    if (!line || uses.some((u) => u.file === file && u.table === name)) continue;
    if (DOES.includes(a.link)) uses.push({ file, table: name, does: a.link, lines: [line], words: {}, ...said, how: a.why }); else if (a.link === 'no') no.push(`${file}\0${name}`);
  }
  return { ...r, uses, calls, files, not_sure: not, no_table: no };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, ...rest] = process.argv.slice(2);
  try {
    if (!where) throw new Error('Usage: links_reading.js PROJECT [--yes | --no] --said "WORDS", or links_reading.js PROJECT add NUMBER');
    const project = fs.realpathSync(where), said = rest.includes('--said') ? rest[rest.indexOf('--said') + 1] : '';
    if (rest[0] === 'add') { addAnswers(project, Number(rest[1])); console.log(`Kept. ${openLists(project).length} lists are still open.`); }
    else if (rest.includes('--yes')) { for (const l of makeLists(project, true, said)) console.log(`List ${l.number}: read ${l.list}, follow ${SKILL}/agents/link-reader.md, write ${l.answers}`); }
    else if (rest.includes('--no')) { makeLists(project, false, said); console.log('They stay on "not sure".'); }
    else { const p = readingPlan(project); console.log(`${p.items.length} links, ${p.lists} lists, about ${p.tokens.toLocaleString('en-US')} tokens.`); }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
