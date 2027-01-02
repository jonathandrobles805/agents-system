// diagrams_check.js: looks at the drawings a second time, with code of its own. Every box must be in the code: its file
// exists, and its line holds the word. Nothing may be missing: each file of a part is in one piece, each feature is in one
// flow and has its steps, each table is drawn. An arrow may only join boxes that are there.
import fs from 'node:fs';
import path from 'node:path';

/** { places, wrong: [sentences] } */
export function checkDiagrams(project, saved) {
  const d = JSON.parse(fs.readFileSync(saved, 'utf8')), dir = path.dirname(saved), read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } }, wrong = [], open = new Map(); let places = 0;
  const rows = (f) => { if (!open.has(f)) { let t = null; try { t = fs.readFileSync(path.join(project, f), 'utf8').split('\n'); } catch { /* told below */ } open.set(f, t); } return open.get(f); };
  const look = (what, file, line, word) => { places += 1; const l = rows(file); if (!l) return wrong.push(`${what}: ${file} cannot be read`); if (!(line >= 1 && line <= l.length)) return wrong.push(`${what}: ${file} has no line ${line}`); if (word && !l[line - 1].toLowerCase().includes(String(word).toLowerCase().split(/[^\w$?!.@/-]+/).filter(Boolean).pop() ?? '')) wrong.push(`${what}: ${file}:${line} does not say ${word}`); return null; };
  const features = read('features.json')?.features ?? [], tables = read('code-links.json')?.tables ?? null, c = d.c4, u = d.uml, ids = new Set([...c.parts.map((p) => p.id), ...c.services.map((s) => `service:${s.name}`)]);
  // C4
  for (const p of c.people) { look(p.name, p.proof.file, p.proof.line, p.proof.word); for (const n of p.features) if (!features.some((f) => f.name === n)) wrong.push(`${p.name}: there is no feature ${n}`); for (const t of p.to) if (!ids.has(t)) wrong.push(`${p.name} leads to ${t}, which is not drawn`); }
  for (const s of c.services) look(s.name, s.file, s.line, s.word);
  const place = new Map(); for (const p of c.parts) { look(p.name, p.proof.file, p.proof.line, p.proof.word); for (const f of p.files) { if (!rows(f)) wrong.push(`${p.name}: ${f} cannot be read`); place.set(f, (place.get(f) ?? 0) + 1); } }
  for (const [f, n] of place) if (n > 1) wrong.push(`${f} is in ${n} parts`);
  for (const l of c.links) { if (!ids.has(l.from) || !ids.has(l.to)) wrong.push(`an arrow from ${l.from} to ${l.to} joins nothing`); look(`${l.from} to ${l.to}`, l.file, l.line, l.word); }
  for (const p of c.parts) { const inside = c.inside[p.id]; if (!p.files.length) continue; const all = inside?.boxes.flatMap((b) => b.files) ?? []; if (new Set(all).size !== all.length || all.length !== p.files.length || p.files.some((f) => !all.includes(f))) wrong.push(`${p.name}: its ${p.files.length} files and the ${all.length} in its pieces differ`); const keys = new Set(inside?.boxes.map((b) => b.id)); for (const l of inside?.links ?? []) { if (!keys.has(l.from) || !keys.has(l.to)) wrong.push(`${p.name}: an arrow joins nothing`); look(`${p.name}: ${l.from}`, l.file, l.line, l.word); } }
  for (const [f, list] of Object.entries(c.code)) for (const [n, line] of list) look(`${f}: ${n}`, f, line, n);
  // UML
  const names = (l) => l.flatMap((x) => (typeof x === 'string' ? [x] : x.choose.flatMap((y) => names(y.then)))), drawn = u.flows.flatMap((f) => names(f.steps)), count = new Map(); for (const n of drawn) count.set(n, (count.get(n) ?? 0) + 1);
  for (const f of features) { if (count.get(f.name) !== 1) wrong.push(`"${f.name}" is ${count.get(f.name) ?? 0} times in the flows`); if (!u.steps[f.name]?.steps.length) wrong.push(`"${f.name}" has no steps`); }
  for (const n of count.keys()) if (!features.some((f) => f.name === n)) wrong.push(`"${n}" is in a flow and is no feature`);
  for (const f of u.flows) for (const l of f.links) if (l.file) look(`${l.from} to ${l.to}`, l.file, l.line);
  for (const [n, s] of Object.entries(u.steps)) for (const x of s.steps) { look(`${n}: ${x.say}`, x.file, x.line, x.word && x.sure === 'proven' ? x.word : null); if (!s.lanes.includes(x.from) || !s.lanes.includes(x.to)) wrong.push(`${n}: a step has no line to stand on`); for (const t of x.tables ?? []) if (tables && !tables.some((y) => y.name === t)) wrong.push(`${n}: there is no table ${t}`); }
  const have = new Set(u.tables.tables.map((t) => t.name)); for (const t of tables ?? []) if (!have.has(t.name)) wrong.push(`the table ${t.name} is not drawn`);
  for (const t of u.tables.tables) { look(t.name, t.file, t.line); for (const k of t.columns) look(`${t.name}.${k.name}`, k.file ?? t.file, k.line); }
  for (const l of u.tables.links) { look(`${l.from} to ${l.to}`, l.file, l.line); if (!have.has(l.from) || !have.has(l.to)) wrong.push(`${l.from} to ${l.to}: a table is not there`); }
  return { places, wrong };
}
