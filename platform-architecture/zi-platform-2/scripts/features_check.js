// features_check.js: counts the features a second time, with code of its own. Every file of the project has to have one
// place: in features, for the whole app, a test that no feature claims, or not sure. And for each file of each feature the
// line that leads to it is opened again: the file must exist, and the line must hold the word.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** { files, proofs, wrong: [sentences] } */
export function checkFeatures(project, saved) {
  const d = JSON.parse(fs.readFileSync(saved, 'utf8')), wrong = [], open = new Map(), kinds = JSON.parse(fs.readFileSync(path.join(path.dirname(saved), 'kinds.json'), 'utf8'));
  const lines = (f) => { if (!open.has(f)) { let t = null; try { t = fs.readFileSync(path.join(project, f), 'utf8').split('\n'); } catch { /* told below */ } open.set(f, t); } return open.get(f); };
  const inFeature = new Set(d.features.flatMap((f) => f.files.map((x) => x.file))), rest = [...d.whole, ...d.tests_open, ...Object.keys(d.not_sure)], count = new Map();
  for (const f of [...inFeature, ...rest]) count.set(f, (count.get(f) ?? 0) + 1);
  for (const f of [...Object.values(kinds.groups).flat(), ...Object.keys(kinds.not_sure)]) if (!count.has(f) && !d.shared.includes(f)) wrong.push(`${f} has no place`);
  for (const [f, n] of count) if (n > 1) wrong.push(`${f} has ${n} places`);
  const used = new Set(); let proofs = 0;
  for (const f of d.features) {
    if (!f.files.some((x) => x.start)) wrong.push(`${f.name} has no start`);
    f.ways.forEach((w) => used.add(w));
    for (const x of f.files) { if (!x.by) continue; proofs += 1; const l = lines(x.by.file); if (!l) wrong.push(`${f.name}: ${x.by.file} cannot be read`); else if (!(x.by.line >= 1 && x.by.line <= l.length)) wrong.push(`${f.name}: ${x.by.file} has no line ${x.by.line}`); else if (x.by.word && !l[x.by.line - 1].toLowerCase().includes(String(x.by.word).toLowerCase().split(/[^\w$?!-]+/).filter(Boolean).pop() ?? '')) wrong.push(`${f.name}: ${x.by.file}:${x.by.line} does not say ${x.by.word}`); }
  }
  // What the history says: each change that is named must be there.
  const ids = [...new Set(d.features.flatMap((f) => (f.together ?? []).flatMap((x) => x.ids)))], told = ids.length ? spawnSync('git', ['-C', project, 'cat-file', '--batch-check=%(objecttype)'], { encoding: 'utf8', input: ids.join('\n') }).stdout.trim().split('\n') : [];
  ids.forEach((id, i) => { if (told[i] !== 'commit') wrong.push(`there is no saved change ${id}`); });
  for (const f of d.features) for (const x of f.together ?? []) { if (!(x.times >= 1 && x.times <= x.of)) wrong.push(`${f.name}: ${x.file} changed ${x.times} of ${x.of} times`); if (f.files.some((y) => y.file === x.file)) wrong.push(`${f.name}: ${x.file} is named twice`); }
  if (!d.named) for (const w of d.ways) if (!used.has(w.id)) wrong.push(`the way ${w.name} is in no feature`);
  return { files: count.size, proofs, wrong };
}
