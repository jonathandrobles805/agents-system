// From many readers to one list of problems. Claude starts the agents; this script shares out the files, opens every quote,
// and lets nothing through that a second AI did not check.
//   node problems.js prepare PROJECT   writes work/group-N.txt, one for each reader (agents/problem-finder.md -> found-N.json)
//   node problems.js to-check PROJECT  joins found-N.json, writes check-N.json (agents/problem-checker.md -> verdict-N.json)
//   node problems.js finish PROJECT    writes problems.json
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { groupsFor, inPieces, PER_READER, readingList, shareOut } from './reading_list.js';
export { PER_READER };
import { checkCode, loadGuard } from './check_proof.js';
import { printOf, statuses, wasRead } from './reading_plan.js';
import { folderOf, readJson, saveFile, saveJson } from './store.js';
import { keepPurposes } from './purposes.js';
import { MARK } from './hide.js';
import { passLists, writePasses } from './passes.js';

const HARM = ['high', 'medium', 'low'];
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const work = (project) => path.join(folderOf(project), 'work');
const numbered = (dir, name) => fs.readdirSync(dir).filter((f) => new RegExp(`^${name}-\\d+\\.(json|txt)$`).test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const clear = (dir, name) => { for (const f of numbered(dir, name)) fs.rmSync(path.join(dir, f)); };

// A round of reading is open from the moment its files are shared out until its list is complete. Until then problems.json
// holds the list of the last finished round: a round that stops halfway takes nothing away.
const listFile = (project) => path.join(folderOf(project), 'problems.json');
const roundFile = (project) => path.join(work(project), 'round.json');
export const roundOpen = (project) => fs.existsSync(roundFile(project));
export const searched = (project) => !roundOpen(project) && fs.existsSync(listFile(project));

// keep: what stays of the finished list. 'all'; 'others': all but the files of this round, because there only the new answer
// counts; 'none': a first round. prints: the code as it is now, so a file that changes during the round is read again.
// The last round is cleared first, and round.json is written last: an open round has all its files, or it is not open.
function openRound(project, { read, keep, ...rest }, share) {
  const dir = work(project);
  const prints = Object.fromEntries(read.map((f) => [f, printOf(project, f)]));
  fs.rmSync(roundFile(project), { force: true });
  for (const n of ['group', 'found', 'check', 'verdict', 'known', 'again', 'again-verdict']) clear(dir, n);
  for (const f of fs.readdirSync(dir)) if (/^pass(ed)?-/.test(f)) fs.rmSync(path.join(dir, f));
  fs.rmSync(path.join(dir, 'joined.json'), { force: true });
  const shared = share(dir);
  saveJson(roundFile(project), { id: crypto.randomUUID(), read, keep, prints, left_out: [], no_sign: 0, could_not_read: [], ...rest });
  return shared;
}
// The version before round.json took the finished list away during a round and kept it aside. Such a round goes on here.
export function takeOldRound(project) {
  const [list, aside] = ['list.json', 'earlier.json'].map((f) => path.join(work(project), f));
  if (!fs.existsSync(list) || fs.existsSync(listFile(project)) || !numbered(work(project), 'group').length) return;
  const { held = [], ...before } = readJson(aside) ?? {};
  saveJson(roundFile(project), { id: crypto.randomUUID(), prints: {}, keep: !before.problems ? 'none' : numbered(work(project), 'known').length ? 'all' : 'others', ...readJson(list) });
  if (before.problems) saveJson(listFile(project), { ...before, read: [...new Set([...before.read, ...held.map((p) => p.file)])], problems: [...before.problems, ...held] });
  for (const f of [aside, list]) fs.rmSync(f, { force: true });
}
// The finished list as this round sees it. stays: kept as it is. held: about files that are read again now.
function finished(project, round) {
  const list = (round.keep !== 'none' && readJson(listFile(project))) || { read: [], refused: 0, problems: [] };
  if (round.keep !== 'others') return { list, stays: list.problems, held: [] };
  const now = new Set(round.read);
  return { list: { ...list, read: list.read.filter((f) => !now.has(f)) }, stays: list.problems.filter((p) => !now.has(p.file)), held: list.problems.filter((p) => now.has(p.file)) };
}

// files: what the owner chose (reading_plan.js). What was found before stays, with the same ids, except in a changed file that
// is read again: there only the new answer counts. second: a second look at files that did not change, so all of it stays.
export function prepareFiles(project, files, { second = false } = {}) {
  fs.mkdirSync(work(project), { recursive: true });
  const now = new Set(files.map((f) => f.file));
  return openRound(project, { read: [...now], keep: second ? 'all' : 'others' }, (dir) => {
    const groups = groupsFor(files.flatMap((f) => pieces(project, f)));
    // A second look gets the list of what was found in its files, so it looks for something else.
    const known = second ? readJson(listFile(project))?.problems ?? [] : [];
    if (second) groups.forEach((g, i) => { const mine = new Set(g.map((f) => f.file)); saveFile(path.join(dir, `known-${i + 1}.txt`), `${known.filter((p) => mine.has(p.file)).map((p) => `${p.file}:${p.line}  ${p.title}`).join('\n') || 'nothing'}\n`); });
    groups.forEach((g, i) => saveFile(path.join(dir, `group-${i + 1}.txt`), `${g.map((f) => `${f.label ?? f.file}   [${f.why.join('; ')}]`).join('\n')}\n`));
    // A second look is for other problems in the same files; the passes were already made for them.
    const map = buildMap(project);
    const passes = writePasses(project, map, takeInventory(project, map), second ? new Set() : now);
    return { groups: groups.length, files: files.length, ...(passes ? { passes } : {}) };
  });
}
const PIECE = /^(.*) lines (\d+)-(\d+)$/;
const fileOf = (label) => PIECE.exec(label)?.[1] ?? label;
function pieces(project, f) {
  if (f.chars <= PER_READER) return [f];
  let text;
  try { text = fs.readFileSync(path.join(project, f.file), 'utf8'); } catch { return [f]; }
  const cut = inPieces(text, PER_READER);
  return cut.length < 2 ? [f] : cut.map((c) => ({ ...f, chars: c.chars, label: `${f.file} lines ${c.lines[0]}-${c.lines[1]}` }));
}
// The owner wants nothing read, or there is nothing to read: the list of problems is there, and says so.
export function readNothing(project) {
  if (searched(project)) return;
  prepareFiles(project, []);
  saveJson(path.join(work(project), 'joined.json'), { problems: [], notes: [] });
  finish(project);
}
// What was not read, as it is now: files change after the readers were there.
export function countAgain(project) {
  const file = listFile(project);
  const old = readJson(file);
  saveJson(file, { ...old, ...notRead(project, buildMap(project), old) });
}
function notRead(project, map, old) {
  const state = [...statuses(project, map)];
  if (!state.length) return { left_out: old.left_out, no_sign: old.no_sign, could_not_read: old.could_not_read };
  const named = (...s) => state.filter(([, x]) => s.includes(x.status)).map(([f]) => f);
  return { left_out: named('left out', 'changed'), no_sign: named('no sign').length, could_not_read: state.filter(([, x]) => x.status === 'closed').map(([f, x]) => ({ file: f, why: x.why })) };
}

// more: read the files that earlier rounds left out. What was found before stays, with the same ids.
export function prepare(project, { more = false, chars = more ? 1_300_000 : 800_000 } = {}) {
  const dir = work(project);
  fs.mkdirSync(dir, { recursive: true });
  if (more && !searched(project)) throw new Error('The first round is not finished yet: there is no list of problems.');
  const skip = new Set(more ? readJson(listFile(project)).read : []);
  const map = buildMap(project);
  const list = readingList(project, map, takeInventory(project, map), { chars, skip, ...(more ? { eachAtMost: 400_000 } : {}) });
  return openRound(project, { read: list.read.map((f) => f.file), keep: more ? 'all' : 'none', left_out: list.not_read.map((f) => f.file), no_sign: list.no_sign.length, ...list.set_aside, could_not_read: list.could_not_read }, () => {
    const groups = shareOut(list.read, Math.min(more ? 10 : 6, Math.max(1, Math.ceil(list.chars / 130_000)))).filter((g) => g.length);
    groups.forEach((g, i) => saveFile(path.join(dir, `group-${i + 1}.txt`), `${g.map((f) => `${f.file}   [${f.why.join('; ')}]`).join('\n')}\n`));
    const left = list.not_read.reduce((n, f) => n + f.chars, 0);
    return { groups: groups.length, files: list.read.length, left_out: list.not_read.length, rounds_left: Math.ceil(left / 1_300_000) };
  });
}

// A reader sometimes quotes the right text and counts the line wrong. When the quote is long enough to mean something
// and stands on exactly one line of the file, that line is taken: a real problem is not lost over a number.
const flat = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
function rightLine(project, p, cache, guard) {
  const wrong = checkCode(project, { label: p.title, evidence: p }, cache, guard);
  const quote = flat(p.quote);
  if (!wrong || !/but line \d+ does/.test(wrong) || quote.length < 12) return { p, wrong };
  const file = path.posix.normalize(String(p.file).replaceAll('\\', '/'));
  const lines = cache.get(quote.includes(MARK) ? `hidden ${file}` : file) ?? [];
  const at = lines.flatMap((l, i) => (flat(l).includes(quote) ? [i + 1] : []));
  if (at.length !== 1) return { p, wrong };
  const moved = { ...p, line: at[0] };
  return { p: moved, wrong: checkCode(project, { label: p.title, evidence: moved }, cache, guard) };
}

// The reader copies a line from the end of each file. It does not show how carefully the file was read, only that the
// reader got to the end of it.
function reachedEnd(project, label, quote) {
  const [, file, from, to] = PIECE.exec(label) ?? [null, label, 1, Infinity];
  const texts = [path.join(folderOf(project), 'code', file), path.join(project, file)].flatMap((f) => { try { return [fs.readFileSync(f, 'utf8')]; } catch { return []; } });
  if (!texts.length) return false;
  return texts.some((t) => {
    const last = t.split('\n').slice(from - 1, to).map(flat).filter(Boolean).slice(-15);
    const need = Math.min(12, Math.max(0, ...last.map((l) => l.length)));
    const q = flat(quote);
    // A whole line counts also when it is short; a part of one must be long enough not to be guessed.
    return !last.length || last.some((l) => (l === q && q.length >= Math.min(6, need)) || (q.length >= need && l.includes(q)));
  });
}
function keepNotes(project, read, has) {
  const file = path.join(folderOf(project), 'notes.json');
  const all = readJson(file) ?? {};
  for (const f of read) all[f] = [];
  for (const h of Array.isArray(has) ? has : []) if (read.has(h?.file)) all[h.file].push(h);
  saveJson(file, all);
}

// About 20 reports for each checker. One file's reports are not divided, so that two reports of one mistake meet; only a file with more than 30 is.
export function batches(byPlace) {
  const files = new Map();
  for (const p of byPlace) files.set(p.file, [...(files.get(p.file) ?? []), p]);
  const out = [];
  let now = [];
  for (const list of files.values()) {
    if (now.length && now.length + list.length > 20) {
      out.push(now);
      now = [];
    }
    now.push(...list);
    while (now.length > 30) out.push(now.splice(0, 20));
  }
  if (now.length) out.push(now);
  return out;
}

export function toCheck(project) {
  const dir = work(project);
  const all = [];
  const notes = [];
  const round = readJson(roundFile(project));
  const { stays: before, held } = finished(project, round);
  const first = Math.max(0, ...[...before, ...held].map((p) => Number(p.id.slice(1)))) + 1;
  const guard = loadGuard(project);
  const cache = new Map();
  for (const g of numbered(dir, 'group')) {
    const n = g.match(/\d+/)[0];
    const file = path.join(dir, `found-${n}.json`);
    if (!fs.existsSync(file)) throw new Error(`found-${n}.json is missing: reader ${n} has not finished.`);
    const r = json(file);
    // discover.js takes no answer without `ends`, so every file of a real run is compared.
    const got = new Set((r.read ?? []).filter((f) => !r.ends || reachedEnd(project, f, r.ends[f])));
    keepPurposes(project, r.about, round.prints);
    keepNotes(project, new Set([...got].map(fileOf)), r.has);
    // A file in pieces counts as read only when every piece was.
    for (const f of fs.readFileSync(path.join(dir, g), 'utf8').trim().split('\n').map((l) => l.replace(/ {3}\[.*$/, ''))) if (f && !got.has(f) && !notes.some((x) => x.not_read === fileOf(f))) notes.push({ not_read: fileOf(f) });
    for (const found of r.problems) {
      const { p, wrong } = rightLine(project, found, cache, guard);
      if (wrong) notes.push({ dropped: p.title, why: wrong });
      else if ([...before, ...all].some((x) => x.file === p.file && x.line === p.line && x.title.toLowerCase() === p.title.toLowerCase())) continue;
      else all.push({ id: `P${first + all.length}`, title: p.title, file: p.file, line: p.line, quote: p.quote, what_happens: p.what_happens, cause: p.cause, harm: p.harm, ...(p.holds_if ? { holds_if: String(p.holds_if) } : {}) });
    }
  }
  // The passes: the same rules as a reader's report. What they could not decide is told to the owner.
  for (const list of passLists(project)) {
    const answer = path.join(dir, list.replace(/^pass-(\w+-\d+)\.txt$/, 'passed-$1.json'));
    if (!fs.existsSync(answer)) throw new Error(`${path.basename(answer)} is missing: that pass has not finished.`);
    const r = json(answer);
    const asked = fs.readFileSync(path.join(dir, list), 'utf8').trim().split('\n');
    const answered = new Set((r.answered ?? []).map(Number));
    asked.forEach((text, i) => {
      const about = text.replace(/^\d+\.\s*/, '').split('. ')[0];
      if (!answered.has(i + 1)) notes.push({ undecided: about, why: 'the AI did not answer it' });
      for (const u of r.undecided ?? []) if (Number(u.item) === i + 1) notes.push({ undecided: about, why: u.why });
    });
    for (const found of r.problems ?? []) {
      const { p, wrong } = rightLine(project, found, cache, guard);
      if (wrong) notes.push({ dropped: p.title, why: wrong });
      else if ([...before, ...all].some((x) => x.file === p.file && x.line === p.line && x.title.toLowerCase() === String(p.title).toLowerCase())) continue;
      else all.push({ id: `P${first + all.length}`, title: p.title, file: p.file, line: p.line, quote: p.quote, what_happens: p.what_happens, cause: p.cause, harm: p.harm, ...(p.holds_if ? { holds_if: String(p.holds_if) } : {}) });
    }
  }
  clear(dir, 'check');
  clear(dir, 'verdict');
  clear(dir, 'again');
  clear(dir, 'again-verdict');
  // Reports of one file stand together, so that one checker sees two reports of the same thing and can say so.
  const byPlace = [...all].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const parts = batches(byPlace);
  parts.forEach((part, i) => saveJson(path.join(dir, `check-${i + 1}.json`), part));
  saveJson(path.join(dir, 'joined.json'), { problems: all, notes });
  return { problems: all.length, parts: parts.length, dropped: notes.filter((n) => n.dropped) };
}

const STAKES = ['money', 'data', 'access'];
const SURE_ORDER = ['checked', 'partly true', 'not sure'];

// Two reports of one mistake become one: what the checker named as the same, and reports on nearly one line that use
// mostly the same words. The first stays, with the other places and the worse harm.
const wordsOf = (t) => new Set(flat(t).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 || /\d/.test(w)));
const alike = (a, b) => {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  // Three words in common at least: a short title says too little to join two reports by it.
  const same = [...x].filter((w) => y.has(w)).length;
  return same >= 3 && same >= 0.6 * Math.max(x.size, y.size);
};
function join(kept, verdicts) {
  let n = 0;
  for (let i = 0; i < kept.length; i += 1) {
    const p = kept[i];
    const named = String(verdicts.get(p.id)?.same_as ?? '');
    // The checker names the function and the cause of each: the same two in one file are one mistake, whatever the titles say.
    const why = (x) => { const v = verdicts.get(x.id); return v?.cause && v?.function ? `${flat(v.function)}\0${flat(v.cause)}`.toLowerCase() : null; };
    const first = kept.find((x, k) => k !== i && (x.id === named ? String(verdicts.get(x.id)?.same_as ?? '') !== p.id || k < i
      : k < i && x.file === p.file && ((why(p) && why(x) === why(p)) || (Math.abs(x.line - p.line) <= 3 && alike(x.title, p.title)))));
    if (!first) continue;
    first.also = [...(first.also ?? []), `${p.file}:${p.line}`, ...(p.also ?? [])];
    if (HARM.indexOf(p.harm) < HARM.indexOf(first.harm)) first.harm = p.harm;
    first.about ??= p.about;
    // A report that holds without a condition settles it for both, and says how sure that is. With two conditions, either is enough.
    const best = (list) => list.map((x) => x.sure).sort((a, b) => SURE_ORDER.indexOf(a) - SURE_ORDER.indexOf(b))[0];
    const free = [first, p].filter((x) => !x.holds_if && x.sure !== 'not sure');
    const only = free.length ? [] : [...new Set([first.holds_if, p.holds_if].filter(Boolean))];
    first.sure = best(free.length ? free : [first, p]);
    if (only.length) first.holds_if = only.join('; or: '); else delete first.holds_if;
    kept.splice(i, 1);
    i -= 1;
    n += 1;
  }
  return n;
}

// Scripts, tools and examples that no user of the product runs. When they are most of the code, they are the product.
const HELPER = /(^|\/)(scripts?|tools?|docs?|\.github|\.githooks|bench(marks)?|examples?|playground|demo)\//;
function helperFiles(map) {
  const code = map.files.filter((f) => codeLanguage(f.path));
  return code.filter((f) => HELPER.test(f.path)).length * 2 > code.length ? () => false : (file) => HELPER.test(file);
}

// A report is thrown out only with a line that shows why. A serious one needs two checkers, each with such a line.
function secondOpinion(project, dir, problems, verdicts) {
  const cache = new Map();
  const guard = loadGuard(project);
  const shown = (v) => v?.proof && String(v.proof.quote ?? '').trim().length >= 3 && !checkCode(project, { label: v.id, evidence: v.proof }, cache, guard);
  for (const [id, v] of verdicts) if (v.verdict === 'wrong' && !shown(v)) verdicts.set(id, { ...v, verdict: 'cannot_tell', harm: undefined, reason: `A checker called it wrong and showed no line for it: ${v.reason ?? ''}` });
  const twice = problems.filter((p) => p.harm === 'high' && verdicts.get(p.id).verdict === 'wrong');
  if (!twice.length) return 0;
  const second = new Map(numbered(dir, 'again-verdict').flatMap((f) => json(path.join(dir, f))).map((v) => [String(v.id), v]));
  const open = twice.filter((p) => !['confirmed', 'partly', 'wrong', 'cannot_tell'].includes(second.get(p.id)?.verdict));
  if (open.length) {
    // A report that is in no list yet gets one, after the last. An answer that misses one of its reports is asked again; the others stay.
    const lists = numbered(dir, 'again');
    const asked = new Set(lists.flatMap((f) => json(path.join(dir, f))).map((p) => p.id));
    const left = twice.filter((p) => !asked.has(p.id));
    const last = Math.max(0, ...lists.map((f) => Number(f.match(/\d+/)[0])));
    for (let i = 0; i * 20 < left.length; i += 1) saveJson(path.join(dir, `again-${last + i + 1}.json`), left.slice(i * 20, i * 20 + 20));
    for (const f of numbered(dir, 'again')) if (json(path.join(dir, f)).some((p) => open.includes(twice.find((t) => t.id === p.id)))) fs.rmSync(path.join(dir, f.replace('again', 'again-verdict')), { force: true });
    return twice.length;
  }
  for (const p of twice) {
    const v = second.get(p.id);
    if (v.verdict !== 'wrong') verdicts.set(p.id, v);
    else if (!shown(v)) verdicts.set(p.id, { ...v, verdict: 'cannot_tell', harm: undefined, reason: 'Two checkers disagree on the proof that it is wrong.' });
  }
  return 0;
}

export function finish(project) {
  const dir = work(project);
  const round = readJson(roundFile(project));
  const { list: old, stays, held } = finished(project, round);
  // The list was saved and the run stopped before the round was closed: nothing is counted twice.
  if (old.round === round.id) { fs.rmSync(roundFile(project)); return { kept: old.problems.length, refused: old.refused }; }
  const { problems, notes } = json(path.join(dir, 'joined.json'));
  const verdicts = new Map(numbered(dir, 'verdict').flatMap((f) => json(path.join(dir, f))).map((v) => [String(v.id), v]));
  const open = problems.filter((p) => !['confirmed', 'partly', 'wrong', 'cannot_tell'].includes(verdicts.get(p.id)?.verdict));
  if (open.length) throw new Error(`Not checked by a second AI yet: ${open.map((p) => p.id).join(', ')}`);
  const SURE = { confirmed: 'checked', partly: 'partly true', cannot_tell: 'not sure' };
  const again = secondOpinion(project, dir, problems, verdicts);
  if (again) return { waiting: again };
  const kept = problems.filter((p) => verdicts.get(p.id).verdict !== 'wrong').map((p) => {
    const v = verdicts.get(p.id);
    // The checker's word on the condition counts: empty means it was settled.
    const { holds_if: asked, ...rest } = p;
    const only = typeof v.holds_if === 'string' ? v.holds_if : asked;
    return { ...rest, ...(only ? { holds_if: only } : {}), harm: HARM.includes(v.harm) ? v.harm : v.harm === 'none' ? 'low' : p.harm, sure: SURE[v.verdict], checker_said: v.reason,
      ...(STAKES.includes(v.about) ? { about: v.about } : {}), ...(v.mark === 'not built yet' || v.mark === 'not sure' ? { mark: v.mark } : {}) };
  });
  const joinedIn = join(kept, verdicts);
  const fresh = kept.length;
  kept.push(...stays);
  // A changed file that no reader could read keeps what was known about it.
  const unread = new Set(notes.filter((n) => n.not_read).map((n) => n.not_read));
  kept.push(...held.filter((p) => unread.has(p.file)));
  // What was turned down stays where the owner can see it, with the line that was given against it.
  const rejected = [...(old.rejected ?? []).filter((r) => !round.read.includes(r.file)),
    ...problems.filter((p) => verdicts.get(p.id).verdict === 'wrong').map((p) => { const v = verdicts.get(p.id); return { title: p.title, file: p.file, line: p.line, harm: p.harm, why: v.reason, proof: v.proof }; })];
  const map = buildMap(project);
  const helper = helperFiles(map);
  // The product first, then by harm; with the same harm, lost money, lost data and open doors come first.
  const order = (p) => (helper(p.file) ? 100 : 0) + HARM.indexOf(p.harm) * 10 + (p.about ? 0 : 5) + Object.values(SURE).indexOf(p.sure);
  kept.sort((a, b) => order(a) - order(b));
  for (const p of kept) if (helper(p.file)) p.helper = true;
  const missed = notes.filter((n) => n.not_read).map((n) => n.not_read);
  wasRead(project, round.read.filter((f) => !missed.includes(f)), map, round.prints);
  saveJson(listFile(project), { round: round.id, read: [...new Set([...old.read, ...round.read.filter((f) => !missed.includes(f))])], ...notRead(project, map, { left_out: [...missed, ...round.left_out], no_sign: round.no_sign, could_not_read: round.could_not_read }), refused: old.refused + problems.length - fresh - joinedIn + notes.filter((n) => n.dropped).length, rejected, undecided: [...(old.undecided ?? []), ...notes.filter((n) => n.undecided).map((n) => ({ about: n.undecided, why: n.why }))], problems: kept });
  fs.rmSync(roundFile(project)); // the round is closed only when its list is saved
  return { kept: fresh, refused: problems.length - fresh - joinedIn, ...(joinedIn ? { joined: joinedIn } : {}) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [command, folder] = process.argv.slice(2);
  const run = { prepare, 'to-check': toCheck, finish }[command];
  if (!run || !folder) { console.error('Usage: problems.js prepare|to-check|finish PROJECT'); process.exit(1); }
  try { console.log(JSON.stringify(run(path.resolve(folder)))); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
