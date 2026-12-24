// From many readers to one list of problems. Claude starts the agents; this script shares out the files, opens every quote,
// and lets nothing through that a second AI did not check.
//   node problems.js prepare PROJECT   writes zi-architecture/work/group-N.txt, one for each reader (agents/problem-finder.md -> found-N.json)
//   node problems.js to-check PROJECT  joins found-N.json, writes check-N.json (agents/problem-checker.md -> verdict-N.json)
//   node problems.js finish PROJECT    writes zi-architecture/problems.json
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMap } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { readingList, shareOut } from './reading_list.js';
import { checkCode, loadGuard } from './check_proof.js';
import { FOLDER } from './interview.js';

const HARM = ['high', 'medium', 'low'];
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const work = (project) => path.join(project, FOLDER, 'work');
const numbered = (dir, name) => fs.readdirSync(dir).filter((f) => new RegExp(`^${name}-\\d+\\.(json|txt)$`).test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const save = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
const clear = (dir, name) => { for (const f of numbered(dir, name)) fs.rmSync(path.join(dir, f)); };

export function prepare(project) {
  const dir = work(project);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of ['group', 'found', 'check', 'verdict']) clear(dir, n);
  const map = buildMap(project);
  const list = readingList(project, map, takeInventory(project, map));
  const groups = shareOut(list.read, Math.min(6, Math.max(1, Math.ceil(list.chars / 130_000)))).filter((g) => g.length);
  groups.forEach((g, i) => fs.writeFileSync(path.join(dir, `group-${i + 1}.txt`), `${g.map((f) => `${f.file}   [${f.why.join('; ')}]`).join('\n')}\n`));
  save(path.join(dir, 'list.json'), { read: list.read.map((f) => f.file), left_out: list.not_read.map((f) => f.file), no_sign: list.no_sign.length, ...list.set_aside, could_not_read: list.could_not_read });
  return { groups: groups.length, files: list.read.length, left_out: list.not_read.length };
}

export function toCheck(project) {
  const dir = work(project);
  const all = [];
  const notes = [];
  const guard = loadGuard(project);
  const cache = new Map();
  for (const g of numbered(dir, 'group')) {
    const n = g.match(/\d+/)[0];
    const file = path.join(dir, `found-${n}.json`);
    if (!fs.existsSync(file)) throw new Error(`found-${n}.json is missing: reader ${n} has not finished.`);
    const r = json(file);
    const got = new Set(r.read);
    for (const f of fs.readFileSync(path.join(dir, g), 'utf8').trim().split('\n').map((l) => l.replace(/ {3}\[.*$/, ''))) if (f && !got.has(f)) notes.push({ not_read: f });
    for (const p of r.problems) {
      const wrong = checkCode(project, { label: p.title, evidence: p }, cache, guard);
      if (wrong) notes.push({ dropped: p.title, why: wrong });
      else if (all.some((x) => x.file === p.file && x.line === p.line && x.title.toLowerCase() === p.title.toLowerCase())) continue;
      else all.push({ id: `P${all.length + 1}`, title: p.title, file: p.file, line: p.line, quote: p.quote, what_happens: p.what_happens, cause: p.cause, harm: p.harm });
    }
  }
  clear(dir, 'check');
  clear(dir, 'verdict');
  for (let i = 0; i * 20 < all.length; i += 1) save(path.join(dir, `check-${i + 1}.json`), all.slice(i * 20, i * 20 + 20));
  save(path.join(dir, 'joined.json'), { problems: all, notes });
  return { problems: all.length, parts: Math.ceil(all.length / 20), dropped: notes.filter((n) => n.dropped) };
}

export function finish(project) {
  const dir = work(project);
  const { problems, notes } = json(path.join(dir, 'joined.json'));
  const verdicts = new Map(numbered(dir, 'verdict').flatMap((f) => json(path.join(dir, f))).map((v) => [String(v.id), v]));
  const open = problems.filter((p) => !['confirmed', 'partly', 'wrong', 'cannot_tell'].includes(verdicts.get(p.id)?.verdict));
  if (open.length) throw new Error(`Not checked by a second AI yet: ${open.map((p) => p.id).join(', ')}`);
  const SURE = { confirmed: 'checked', partly: 'partly true', cannot_tell: 'not sure' };
  const kept = problems.filter((p) => verdicts.get(p.id).verdict !== 'wrong').map((p) => {
    const v = verdicts.get(p.id);
    return { ...p, harm: HARM.includes(v.harm) ? v.harm : p.harm, sure: SURE[v.verdict], checker_said: v.reason };
  });
  const order = (p) => HARM.indexOf(p.harm) * 3 + Object.values(SURE).indexOf(p.sure);
  kept.sort((a, b) => order(a) - order(b));
  const list = json(path.join(dir, 'list.json'));
  const missed = notes.filter((n) => n.not_read).map((n) => n.not_read);
  save(path.join(project, FOLDER, 'problems.json'), { read: list.read.filter((f) => !missed.includes(f)), left_out: [...missed, ...list.left_out], no_sign: list.no_sign, could_not_read: list.could_not_read, refused: problems.length - kept.length + notes.filter((n) => n.dropped).length, problems: kept });
  return { kept: kept.length, refused: problems.length - kept.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [command, folder] = process.argv.slice(2);
  const run = { prepare, 'to-check': toCheck, finish }[command];
  if (!run || !folder) { console.error('Usage: problems.js prepare|to-check|finish PROJECT'); process.exit(1); }
  try { console.log(JSON.stringify(run(path.resolve(folder)))); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
