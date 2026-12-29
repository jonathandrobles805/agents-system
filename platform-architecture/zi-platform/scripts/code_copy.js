// code_copy.js: a copy of the code without comments, for the AI to read. It costs less, and the AI judges what the code does,
// not what a comment says about it. The copy is kept with the results, outside the project; the project is only read.
//   node code_copy.js PROJECT     makes or refreshes the copy, prints the totals
//
// A copied file has the same path and the same number of lines, so a line in the copy is the same line in the project.
// When a file is written in a way this script cannot be sure of, it is copied as it is and counted under `as_it_is`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildMap, codeLanguage, isEnvFile } from './inspect_project.js';
import { folderOf, home } from './store.js';
import { hideSecrets, MARK } from './hide.js';
import { isSettings } from './reading_list.js';

let ts;
const typescript = () => {
  if (ts === undefined) try { ts = createRequire(path.join(process.env.ZI_SCIP || path.join(home(), 'tools'), 'x.js'))('typescript'); } catch { ts = null; }
  return ts;
};

const NESTED = /^(rust|kotlin|swift|scala|dart)$/; // a comment inside a comment
const SLASHES = /^(java|kotlin|scala|go|rust|csharp|swift|dart|c|cpp|javascript|typescript)$/;
const TRIPLE = /^(java|kotlin|scala|swift|dart|csharp|python)$/;
const FILLS_IN = /\$\{|\\\(|\$@?"/; // a text with code inside: "${name}", "\(name)", $"{name}"
const KEEP = /^(\/\/go:|\/\/ ?\+build|\/\/\/ ?<reference)/; // these change what the code does

// Where are the comments? [[from, to], …], or null when this script cannot be sure.
function commentsIn(file, text, language) {
  if (/^(javascript|typescript)$/.test(language)) return ofScript(file, text);
  const longText = /<<[<~-]?['"]?[A-Za-z_]/; // <<~SQL … SQL: it can hold a line that only looks like a comment
  if (/^(ruby|elixir)$/.test(language)) { // only whole lines
    if (longText.test(text) || /"""|^=begin|^__END__|%[qQwWiI]?[({[|]/m.test(text)) return null;
    if (text.split('\n').some((l) => !/^\s*#/.test(l) && (l.replace(/\\./g, '').match(/"/g)?.length ?? 0) % 2)) return null; // a text that goes over the line
    return [...text.matchAll(/^[ \t]*#(?![!{]).*$/gm)].map((m) => [m.index, m.index + m[0].length]);
  }
  if (language === 'php') return !/^(#!.*\n)?<\?php/.test(text) || /\?>|\.blade\./.test(`${file}${text}`) || longText.test(text) ? null : ofOther(text, language);
  return SLASHES.test(language) || language === 'python' ? ofOther(text, language) : null;
}

// JavaScript and TypeScript: TypeScript's own reader says what is a text, a pattern or the words of a page.
function ofScript(file, text) {
  const t = typescript();
  if (!t) return null;
  const K = t.SyntaxKind;
  const x = /\.(jsx|tsx|js|mjs|cjs)$/.test(file);
  const sf = t.createSourceFile(file, text, t.ScriptTarget.Latest, false, x ? t.ScriptKind.TSX : t.ScriptKind.TS);
  if (sf.parseDiagnostics?.length) return null;
  const closed = [];
  const visit = (n) => {
    if (n.kind === K.JsxText) closed.push([n.pos, n.end]);
    else if ([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateHead, K.TemplateMiddle, K.TemplateTail, K.RegularExpressionLiteral].includes(n.kind)) closed.push([n.end - (n.getText(sf).length), n.end]);
    t.forEachChild(n, visit);
  };
  visit(sf);
  closed.sort((a, b) => a[0] - b[0]);
  const out = [];
  let c = 0;
  for (let i = 0; i < text.length;) {
    while (c < closed.length && closed[c][1] <= i) c += 1;
    if (c < closed.length && i >= closed[c][0]) { i = closed[c][1]; continue; }
    if (text[i] === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) { const end = endOf(text, i, false); out.push([i, end]); i = end; } else i += 1;
  }
  return out;
}

function endOf(text, i, nested) { // of the comment that starts at i
  if (text[i + 1] !== '*') { const e = text.indexOf('\n', i); return e < 0 ? text.length : e; }
  let deep = 1;
  let k = i + 2;
  while (k < text.length && deep) {
    if (text.startsWith('*/', k)) { deep -= 1; k += 2; } else if (nested && text.startsWith('/*', k)) { deep += 1; k += 2; } else k += 1;
  }
  return k;
}

function ofOther(text, language) {
  const python = language === 'python';
  const out = [];
  const after = (from, mark, escapes) => { let k = from; while (k < text.length && !text.startsWith(mark, k)) k += escapes && text[k] === '\\' ? 2 : 1; return k < text.length ? k + mark.length : -1; };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const rest = text.slice(i, i + 24);
    let end = null; // the end of a text that starts here
    let m;
    if (language === 'rust' && (m = rest.match(/^b?r(#*)"/)) && !/\w/.test(text[i - 1] ?? '')) end = after(i + m[0].length, `"${m[1]}`, false);
    else if (language === 'cpp' && (m = rest.match(/^R"([^\s()\\]{0,16})\(/))) end = after(i + m[0].length, `)${m[1]}"`, false);
    else if (language === 'swift' && (m = rest.match(/^(#+)("""|")/))) end = after(i + m[0].length, `${m[2]}${m[1]}`, false);
    else if (language === 'csharp' && (m = rest.match(/^(\$?@\$?)"/))) { let k = i + m[0].length; while (k < text.length && !(text[k] === '"' && text[k + 1] !== '"')) k += text[k] === '"' ? 2 : 1; end = k < text.length ? k + 1 : -1; } else if (TRIPLE.test(language) && (rest.startsWith('"""') || (/^(python|dart)$/.test(language) && rest.startsWith("'''")))) end = after(i + 3, rest.slice(0, 3), /^(python|dart|java|swift)$/.test(language));
    else if (language === 'go' && ch === '`') end = after(i + 1, '`', false);
    else if (ch === '"') end = after(i + 1, '"', true);
    else if (ch === "'") {
      if (python || /^(dart|php)$/.test(language)) end = after(i + 1, "'", true);
      else { m = rest.match(/^'(\\(u\{[^}]*\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[0-7]{1,3}|.)|[^\\'\n]{1,2})'/u); end = i + (m ? m[0].length : 1); } // one letter; or the name of a lifetime, a digit mark
    }
    if (end === -1) return null; // a text that never ends: this script reads the file wrongly
    if (end !== null) {
      if (text[i] === '"' && !rest.startsWith('"""') && !/^(rust|scala|php)$/.test(language) && text.slice(i, end).includes('\n')) return null; // a text in "…" does not go over the line there
      i = end;
      continue;
    }
    if (python ? ch === '#' : (language === 'php' && ch === '#' && text[i + 1] !== '[') || (ch === '/' && (text[i + 1] === '/' || text[i + 1] === '*'))) {
      const stop = python ? endOf(text, i, false) : endOf(text, i, NESTED.test(language));
      const line = text.slice(text.lastIndexOf('\n', i) + 1, i);
      if (!(FILLS_IN.test(line) || (python && /\b[rb]?f[rb]?['"]/i.test(line)))) out.push([i, stop]);
      else if (text[i + 1] === '*') return null;
      i = stop;
      continue;
    }
    i += 1;
  }
  return out;
}

// The same code without comments, or null when the file must stay as it is.
export function withoutComments(file, text) {
  const language = codeLanguage(file);
  if (!language) return null;
  const found = commentsIn(file, text, language)?.filter(([a, b]) => !KEEP.test(text.slice(a, b)) && !(a === 0 && text.startsWith('#!')));
  if (!found) return null;
  let out = '';
  let at = 0;
  for (const [a, b] of found) { out += text.slice(at, a) + (text.slice(a, b).match(/\n/g)?.join('') ?? ' '); at = b; }
  out += text.slice(at);
  const lines = out.split('\n').map((l, i, all) => (found.length ? l.trimEnd() : all[i])).join('\n');
  return lines.split('\n').length === text.split('\n').length ? lines : null;
}

export const copyFolder = (project) => path.join(folderOf(project), 'code');
// The files whose passwords are hidden in the copy: the AI reads the copy of these, never the file itself.
export function hiddenFiles(project) {
  try { return Object.entries(JSON.parse(fs.readFileSync(path.join(folderOf(project), 'work', 'code-copy.json'), 'utf8')).files).filter(([, f]) => f.hidden).map(([file]) => file); } catch { return []; }
}

// Only files that are new or changed are made again.
export function makeCopy(project, map = buildMap(project)) {
  const to = copyFolder(project);
  const list = path.join(folderOf(project), 'work', 'code-copy.json');
  const made = ['code_copy.js', 'hide.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('');
  const version = `${crypto.createHash('sha256').update(made).digest('hex').slice(0, 16)} ${Boolean(typescript())}`;
  const old = fs.existsSync(list) && fs.existsSync(to) ? JSON.parse(fs.readFileSync(list, 'utf8')) : null;
  const before = old?.version === version ? old.files : {};
  const files = {};
  const flagged = new Map();
  for (const w of map.withheld ?? []) flagged.set(w.file, (flagged.get(w.file) ?? new Set()).add(w.line));
  for (const f of map.files) {
    const settings = !codeLanguage(f.path) && isSettings(f.path);
    if (f.not_read || (!codeLanguage(f.path) && !settings) || isEnvFile(f.path)) continue;
    const from = path.join(project, f.path);
    const text = fs.readFileSync(from, 'utf8');
    const lines = flagged.get(f.path);
    const print = crypto.createHash('sha256').update(text).update(String([...(lines ?? [])])).digest('hex').slice(0, 16);
    const target = path.join(to, f.path);
    if (before[f.path]?.print === print && fs.existsSync(target)) { files[f.path] = before[f.path]; continue; }
    const clean = settings ? null : withoutComments(f.path, text);
    const safe = hideSecrets(f.path, clean ?? text, { settings, lines });
    if (safe === null) continue; // the reading list leaves it out too, and names it
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, safe);
    files[f.path] = { print, chars: text.length, left: safe.length, ...(clean === null && !settings ? { as_it_is: true } : {}), ...(safe.includes(MARK) && !text.includes(MARK) ? { hidden: true } : {}) };
  }
  for (const f of Object.keys(old?.files ?? {})) if (!files[f]) fs.rmSync(path.join(to, f), { force: true });
  fs.mkdirSync(path.dirname(list), { recursive: true });
  fs.writeFileSync(list, `${JSON.stringify({ version, files })}\n`);
  const all = Object.values(files);
  const sum = (k) => all.reduce((n, x) => n + x[k], 0);
  return { folder: to, files: all.length, chars: sum('chars'), left: sum('left'), as_it_is: all.filter((x) => x.as_it_is).length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  if (!process.argv[2]) { console.error('Usage: code_copy.js PROJECT'); process.exit(1); }
  try { console.log(JSON.stringify(makeCopy(fs.realpathSync(process.argv[2])))); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
