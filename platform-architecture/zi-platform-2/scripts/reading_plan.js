// reading_plan.js: which code files the AI reads for problems, what that costs, and what was read already.
//   node reading_plan.js PROJECT     prints the state of every code file, counted, and the choices with their cost
//
// The script gives points (reading_list.js). An AI scores every one from 1 to 5, 400 at a time (agents/file-scorer.md): with it, reading
// the first 20% of the code found 2 to 4 more of every 100 later repairs on 3 projects, and the same on a fourth. Scoring all
// files gave no more in that test, and it is done all the same, so that no file is ranked by words alone. The files with score 5 alone were no better than the first files of the script.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMap } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { isCodeFile, readersFor, readingList } from './reading_list.js';
import { folderOf, readJson, saveFile, saveJson } from './store.js';

const PER_SCORER = 400;
const SMALL = 130_000; // characters: one reader can read all of it, so there is nothing to choose
// An agent's answer can be broken or missing: then it is asked again.
const answer = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const at = (project, name) => path.join(folderOf(project), name);
const work = (project, name) => path.join(folderOf(project), 'work', name);
// Which code a result is about.
export const printOf = (project, file) => { try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(project, file))).digest('hex').slice(0, 16); } catch { return null; } };

// ---------- what was read ----------
// prints: the code as the readers got it. A file that changed after that is read again.
export function wasRead(project, files, map, prints = {}) {
  const here = new Set(map.files.map((f) => f.path));
  const all = Object.fromEntries(Object.entries(readJson(at(project, 'read.json')) ?? {}).filter(([f]) => here.has(f)));
  for (const f of files) {
    const now = prints[f] ?? printOf(project, f);
    all[f] = { print: now, when: new Date().toISOString().slice(0, 10), looks: all[f]?.print === now ? (all[f].looks ?? 1) + 1 : 1 };
  }
  saveJson(at(project, 'read.json'), all);
}

// Results from before this file existed: a file that was not touched after the problems were written is still the same.
function fromBefore(project, map) {
  const old = at(project, 'problems.json');
  if (fs.existsSync(at(project, 'read.json')) || !fs.existsSync(old)) return;
  const when = fs.statSync(old).mtimeMs;
  const here = new Set(map.files.map((f) => f.path));
  const all = {};
  for (const f of readJson(old)?.read ?? []) if (here.has(f)) all[f] = { print: fs.statSync(path.join(project, f)).mtimeMs < when ? printOf(project, f) : null, when: new Date(when).toISOString().slice(0, 10) };
  saveJson(at(project, 'read.json'), all);
}

// Every code file has exactly one state. Empty before the first look.
//   read       the AI said it read all of it, and the file is still the same
//   changed    it was read, and it is different now
//   left out   it has a sign of risk, and the owner did not choose it yet
//   no sign | aside | closed      no sign of risk | a test or no logic | could not be opened
export function statuses(project, map = buildMap(project)) {
  const plan = readJson(work(project, 'plan.json'));
  const out = new Map();
  if (!plan) return out;
  const read = readJson(at(project, 'read.json')) ?? {};
  const scores = readJson(at(project, 'scores.json')) ?? {};
  const known = new Map([...plan.order.map((f) => [f.file, f.points ? { status: 'left out', why: [scores[f.file] ? `the AI gave it ${scores[f.file].score} of 5${scores[f.file].why ? ` (${scores[f.file].why})` : ''}` : null, ...f.why].filter(Boolean).join('; ') } : { status: 'no sign', why: 'no sign of risk' }]), ...plan.aside.map((f) => [f.file, { status: 'aside', why: f.why }]), ...plan.closed.map((f) => [f.file, { status: 'closed', why: f.why }])]);
  for (const f of map.files) {
    if (!isCodeFile(f.path)) continue;
    const r = read[f.path];
    if (r) out.set(f.path, r.print === printOf(project, f.path) ? { status: 'read', why: `read on ${r.when}` } : { status: 'changed', why: `read on ${r.when}, and it changed after that` });
    else out.set(f.path, known.get(f.path) ?? { status: 'left out', why: 'new since the last look' });
  }
  return out;
}

// ---------- the plan ----------
export function makePlan(project, map = buildMap(project), inventory = takeInventory(project, map)) {
  takeScores(project); // an answer that is ready is kept before its list is made again
  fromBefore(project, map);
  const l = readingList(project, map, inventory, { chars: Infinity, eachAtMost: Infinity });
  saveJson(work(project, 'plan.json'), { order: l.order, aside: l.aside, closed: l.could_not_read });
  fs.rmSync(work(project, 'choice.json'), { force: true });
  // Only files that no AI scored yet.
  const scores = readJson(at(project, 'scores.json')) ?? {};
  const open = l.order.filter((f) => !scores[f.file]);
  for (const f of ['score-list.txt', 'score-files.json', 'scored.json']) fs.rmSync(work(project, f), { force: true });
  const small = l.order.reduce((n, f) => n + f.chars, 0) <= SMALL;
  const asked = !small && open.length >= 10 ? writeScoreList(project, open) : 0;
  return { small, to_score: asked, ...(asked && open.length > asked ? { rounds: Math.ceil(open.length / PER_SCORER) } : {}) };
}

// Every code file gets an AI's score, also one the script saw no sign of risk in: the script knows words, mostly English
// ones, and the AI knows what the code does. One scorer takes so many at a time; the next list follows when it is done.
function writeScoreList(project, open) {
  const batch = open.slice(0, PER_SCORER).sort((a, b) => (a.file < b.file ? -1 : 1));
  saveJson(work(project, 'score-files.json'), batch.map((f) => f.file));
  saveFile(work(project, 'score-list.txt'), `${batch.map((f, i) => `${i + 1}\t${f.file}\t${Math.max(1, Math.round(f.chars / 1000))}k\t${f.why.join('; ') || 'no sign found by the script'}`).join('\n')}\n`);
  return batch.length;
}
export function nextScores(project) {
  const scores = readJson(at(project, 'scores.json')) ?? {};
  const open = (readJson(work(project, 'plan.json'))?.order ?? []).filter((f) => !scores[f.file]);
  fs.rmSync(work(project, 'scored.json'), { force: true });
  if (!open.length) return 0;
  writeScoreList(project, open);
  return open.length;
}

// The AI's scores, kept by path, so the next look asks only for new files.
// Which list was given to the scorer: the same numbers mean other files in another list.
export const scoreList = (project) => crypto.createHash('sha256').update(JSON.stringify(readJson(work(project, 'score-files.json')))).digest('hex').slice(0, 8);
export function takeScores(project) {
  const files = readJson(work(project, 'score-files.json'));
  const got = answer(work(project, 'scored.json'));
  if (!files || !got || (got.list && got.list !== scoreList(project))) return null; // nothing yet, or an answer to an older list
  const bad = files.map((_, i) => i + 1).filter((n) => ![1, 2, 3, 4, 5].includes(got.scores?.[n]));
  if (bad.length) return `it needs a score from 1 to 5 for every number; wrong or missing: ${bad.slice(0, 20).join(', ')}${bad.length > 20 ? ` and ${bad.length - 20} more` : ''}`;
  const all = readJson(at(project, 'scores.json')) ?? {};
  files.forEach((f, i) => { const why = got.why?.[i + 1]; all[f] = { score: got.scores[i + 1], ...(why ? { why: String(why).slice(0, 200) } : {}) }; });
  saveJson(at(project, 'scores.json'), all);
  return null;
}

// The files that can be read now, the most important first: what changed, then by the AI's score, then by the points.
export function openFiles(project, map = buildMap(project)) {
  const plan = readJson(work(project, 'plan.json'));
  const scores = readJson(at(project, 'scores.json')) ?? {};
  const state = statuses(project, map);
  const sizes = readJson(work(project, 'code-copy.json'))?.files ?? {};
  const rows = plan.order.map((f, i) => ({ ...f, chars: sizes[f.file]?.left ?? f.chars, place: i, score: scores[f.file]?.score ?? 0, state: state.get(f.file)?.status })).filter((f) => ['changed', 'left out', 'no sign'].includes(f.state));
  const first = (f) => (f.state === 'changed' ? 9 : f.score);
  return rows.sort((a, b) => first(b) - first(a) || a.place - b.place);
}

// What the owner can choose. Each choice holds the ones before it.
// The cost is an estimate. In a test on 27 Dec 2026, 4 readers used 198,000 to 231,000 tokens each for 45,000 to 60,000
// characters; a second AI checks what a reader reports, and is counted as one more of the same. Not measured again since a
// reader gets 12 files at most: with many small files the estimate is likely high.
const TOKENS = (readers, chars) => readers * 2 * 180_000 + chars;
export function choices(project, map = buildMap(project)) {
  const files = openFiles(project, map);
  const scored = files.some((f) => f.score);
  const upTo = (n) => { let c = 0; return files.filter((f) => f.points && (c += f.chars) <= n); };
  const sets = [
    ['changed', 'only what changed since it was read', files.filter((f) => f.state === 'changed')],
    ['risky', scored ? 'the riskiest files (score 5 of 5), and what changed' : 'the riskiest files', scored ? files.filter((f) => f.state === 'changed' || f.score === 5) : upTo(400_000)],
    ['more', scored ? 'also score 4' : 'twice as much', scored ? files.filter((f) => f.state === 'changed' || f.score >= 4) : upTo(800_000)],
    ['all', scored ? 'every file with a sign of risk, or scored 3 or more' : 'every file with a sign of risk', files.filter((f) => f.state === 'changed' || f.points || f.score >= 3)],
    ['everything', 'every code file with logic', files],
  ];
  const out = [];
  for (const [name, what, list] of sets) {
    if (!list.length || out.at(-1)?.list.length === list.length) continue;
    const chars = list.reduce((n, f) => n + f.chars, 0);
    out.push(cost(name, what, list, chars));
  }
  const second = lookAgain(project, map);
  return second ? [...out, second] : out;
}
const cost = (name, what, list, chars = list.reduce((n, f) => n + f.chars, 0), readers = readersFor(list)) => ({ name, what, list, files: list.length, chars, agents: readers * 2, tokens: Math.round(TOKENS(readers, chars) / 100_000) * 100_000 });

// A second look: a new AI reads files that were read before, and gets the list of what was found there. Only the riskiest of
// them, and the ones with the fewest looks first.
// Measured on 27 Dec 2026, old versions of 2 public projects: it added 37 to 39 different problems to 78 and 96 in the first,
// and 14 to 43 in the second, mostly medium and low; a second AI refused 1 or 2 of them at most. It costs as much as the first look.
function lookAgain(project, map) {
  const read = readJson(at(project, 'read.json')) ?? {};
  const scores = readJson(at(project, 'scores.json')) ?? {};
  const state = statuses(project, map);
  const sizes = readJson(work(project, 'code-copy.json'))?.files ?? {};
  const all = (readJson(work(project, 'plan.json'))?.order ?? []).filter((f) => state.get(f.file)?.status === 'read').map((f) => ({ ...f, chars: sizes[f.file]?.left ?? f.chars, looks: read[f.file]?.looks ?? 1 }));
  const risky = all.filter((f) => scores[f.file]?.score >= 4);
  const from = risky.length ? risky : all;
  const fewest = Math.min(...from.map((f) => f.looks));
  const list = from.filter((f) => f.looks === fewest);
  return list.length ? cost('second', `a new AI looks again at the ${risky.length ? 'riskiest ' : ''}files that were read ${fewest === 1 ? 'once' : `${fewest} times`}, with the list of what was found, and looks for other problems`, list) : null;
}
export const million = (n) => `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')} million`;

// The files of a choice. It is saved by choose, after its round is open: a choice without a round would never be read.
export function filesOfChoice(project, name) {
  const c = choices(project).find((x) => x.name === name);
  if (name !== 'none' && !c) throw new Error(`--read needs one of: ${[...choices(project).map((x) => x.name), 'none'].join(', ')}`);
  return c?.list ?? [];
}
export const choose = (project, name, said, files = 0) => saveJson(work(project, 'choice.json'), { choice: name, said: said ?? null, files, when: new Date().toISOString() });
export const chosen = (project) => readJson(work(project, 'choice.json'));
export const count = (project, map) => { const n = {}; for (const [, s] of statuses(project, map)) n[s.status] = (n[s.status] ?? 0) + 1; return n; };

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    const project = fs.realpathSync(process.argv[2] ?? '');
    console.log(JSON.stringify({ files: count(project), choices: choices(project).map(({ list, ...c }) => c) }, null, 1));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
