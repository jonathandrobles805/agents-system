// history.js: which files usually change together, read from the project's own git history. No AI, no commands that change anything.
//   node history.js PROJECT [FILE]     the files that often changed together with FILE, or how much history there is
//
// The code shows what uses what. It does not show that a page and a mail always change together. The history does. That is a
// hint and no proof, so it stays on a list of its own, with the number of times and the changes that say so.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RULES = { commits: 3000, files: 30, times: 3, part: 0.25, lift: 3, most: 12 };

/** Every saved change that teaches something: [{ id, files }], newest first, with the names the files have today. */
export function readHistory(project, { before = 'HEAD', rules = RULES } = {}) {
  const git = (...a) => spawnSync('git', ['-C', project, '-c', 'core.quotepath=off', '-c', 'log.showSignature=false', ...a], { encoding: 'utf8', maxBuffer: 1_000_000_000, env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' } });
  const top = git('rev-parse', '--show-prefix'); if (top.status !== 0) return { commits: [], read: 0, why: 'This project is not on git.' };
  const r = git('log', '--no-merges', '--no-ext-diff', '-M', '--relative', `-${rules.commits}`, '--name-status', '--format=%x01%h', before, '--');
  if (r.status !== 0) return { commits: [], read: 0, why: 'The git history cannot be read.' };
  const now = new Map(), name = (p) => now.get(p) ?? p, commits = []; let read = 0;
  for (const part of r.stdout.split('\x01').slice(1)) {
    const [id, ...rows] = part.split('\n'); read += 1; const files = new Set();
    for (const row of rows) { const [how, a, b] = row.split('\t'); if (!a) continue; if (how[0] === 'R') { const t = name(b); files.add(t); if (!now.has(a)) now.set(a, t); } else if (how[0] !== 'D') files.add(name(a)); }
    // One file teaches nothing about pairs, and a clean-up of everything teaches something wrong.
    if (files.size > 1 && files.size <= rules.files) commits.push({ id, files: [...files] });
  }
  return { commits, read, short: git('rev-parse', '--is-shallow-repository').stdout.trim() === 'true', ...(read < 30 ? { why: `There are only ${read} saved changes: too few to learn from.` } : {}) };
}

/** partners(file): the files that often changed with it: [{ file, with, times, of, ids }] */
export function learn(history, take = () => true, rules = RULES) {
  const at = new Map(); history.commits.forEach((c, i) => { for (const f of c.files) { if (!at.has(f)) at.set(f, []); at.get(f).push(i); } });
  const all = history.commits.length, seen = new Map();
  return (file) => {
    if (seen.has(file)) return seen.get(file);
    const mine = at.get(file) ?? [], n = new Map(); for (const i of mine) for (const f of history.commits[i].files) if (f !== file && take(f)) { if (!n.has(f)) n.set(f, []); n.get(f).push(i); }
    const out = []; if (mine.length >= rules.times) for (const [f, l] of n) { const part = l.length / mine.length; if (l.length < rules.times || part < rules.part || part < rules.lift * (at.get(f).length / all)) continue; out.push({ file: f, with: file, times: l.length, of: mine.length, ids: l.slice(0, 3).map((i) => history.commits[i].id) }); }
    out.sort((a, b) => b.times / b.of - a.times / a.of || b.times - a.times || a.file.localeCompare(b.file)); seen.set(file, out); return out;
  };
}

/** The same for a group of files: each other file once, with the pair that says it best. */
export function togetherWith(partners, files, leave, most = RULES.most) {
  const best = new Map(); for (const f of files) for (const p of partners(f)) if (!leave.has(p.file)) { const o = best.get(p.file); if (!o || p.times / p.of > o.times / o.of || (p.times / p.of === o.times / o.of && p.times > o.times)) best.set(p.file, p); }
  return [...best.values()].sort((a, b) => b.times / b.of - a.times / a.of || b.times - a.times || a.file.localeCompare(b.file)).slice(0, most);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, file] = process.argv.slice(2); if (!where) { console.error('Usage: history.js PROJECT [FILE]'); process.exit(1); }
  const h = readHistory(fs.realpathSync(where)); if (h.why) console.log(h.why);
  if (file) for (const p of learn(h)(file)) console.log(`${p.times} of ${p.of}  ${p.file}  (${p.ids.join(', ')})`); else console.log(JSON.stringify({ saved_changes: h.read, learned_from: h.commits.length, part_of_the_history: Boolean(h.short) }));
}
