// links_check.js: reads the saved links a second time. It shares no code with the finder: it opens every file again, looks
// whether the word of the proof stands on the line that was given, and then searches the whole project for the names of the
// tables. A file that names a table and has no link to it is told as `missed`: perhaps a link, perhaps only the word.
import fs from 'node:fs';
import path from 'node:path';

const CODE = /\.(m?[jt]sx?|c[jt]s|py|rb|php|go|rs|cs|java|kts?|scala|swift|dart|exs?|vue|svelte|astro|sql)$/;

/** { read, wrong: [sentences], missed: [{ file, line, table }] } */
export function checkLinks(project, saved) {
  const data = JSON.parse(fs.readFileSync(saved, 'utf8')), wrong = [], missed = [], open = new Map();
  const lines = (f) => { if (!open.has(f)) { let t = null; try { t = fs.readFileSync(path.join(project, f), 'utf8').split('\n'); } catch { /* told below */ } open.set(f, t); } return open.get(f); };
  const proof = (from, line, word, what) => { const l = lines(from); if (!l) wrong.push(`${from}: the file cannot be read`); else if (!(line >= 1 && line <= l.length)) wrong.push(`${from}:${line}: there is no such line (${what})`); else if (word && !l[line - 1].toLowerCase().includes(String(word).toLowerCase().split(/[^\w$?!-]+/).filter(Boolean).pop() ?? '')) wrong.push(`${from}:${line}: the line does not say ${word} (${what})`); };
  const tables = new Set(data.tables.map((t) => t.name));
  let read = 0;
  for (const u of data.uses) { if (!tables.has(u.table)) wrong.push(`${u.file}: there is no table ${u.table}`); for (const l of u.lines) proof(u.file, l, u.words?.[l], `table ${u.table}`); read += 1; }
  for (const c of [...data.calls, ...data.files]) { proof(c.file, c.line, c.word, `link to ${c.to}`); if (!lines(c.to) && !fs.existsSync(path.join(project, c.to))) wrong.push(`${c.file}: ${c.to} does not exist`); read += 1; }
  // Only names that are not an ordinary word: order_items, not order.
  const linked = new Set([...data.uses.map((u) => `${u.file}\0${u.table.toLowerCase()}`), ...(data.no_table ?? []).map((x) => x.split('\0').map((y, i) => (i ? y.toLowerCase() : y)).join('\0'))]), names = [...tables].filter((t) => /_/.test(t) || /[a-z][A-Z]/.test(t));
  if (names.length) {
    const any = new RegExp(`(?<![\\w.])(${names.map((n) => n.replace(/[^\w]/g, '\\$&')).join('|')})(?![\\w])`, 'gi');
    const walk = (dir) => fs.readdirSync(path.join(project, dir), { withFileTypes: true }).flatMap((e) => { const p = dir ? `${dir}/${e.name}` : e.name; return e.isDirectory() ? (/^(node_modules|vendor|dist|build|target|\.git|\.next|bin|obj)$/.test(e.name) ? [] : walk(p)) : CODE.test(p) ? [p] : []; });
    for (const f of walk('')) { const l = lines(f); if (!l || l.length > 40_000 || /\.(pb|g|designer|generated)\.\w+$|\.pb\.gw\.go$|_pb\d*\.\w+$/i.test(f) || /generated|do not edit/i.test(l.slice(0, 6).join(' '))) continue; const text = l.join('\n'), seen = new Set(); for (const m of text.matchAll(any)) { const t = m[1].toLowerCase(); if (seen.has(t) || linked.has(`${f}\0${t}`)) continue; seen.add(t); const at = text.slice(0, m.index).split('\n').length; if (/^\s*(\/\/|\*|\/\*|#|--)/.test(l[at - 1])) { seen.delete(t); continue; } missed.push({ file: f, line: at, table: [...tables].find((x) => x.toLowerCase() === t) }); } }
  }
  return { read, wrong, missed };
}
