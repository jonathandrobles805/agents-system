// features.js: step 3, the files by feature: by what a person can do with the app. In any language, and no AI in here.
//   node features.js PROJECT                            the features and their files, counted
//   node features.js PROJECT ways                       every way into the app, in groups, to make the list of features from
//   node features.js PROJECT list FILE --said "WORDS"   take over a list of features; --said when the owner corrected it
//
// Every way into the app is a start: a screen, an address of the server, work on a timer, a tool that is run by hand. From
// there the code is followed name by name, one function at a time and not one file at a time, because one file often serves
// ten features. A file that is reached belongs to the feature, with the line that leads to it. What serves many features is
// `shared`; what no feature reaches is not guessed: it is on the list `not_sure`. features_check.js counts it all again.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findLinks } from './code_links.js';
import { camel, past, single } from './ends.js';
import { checkFeatures } from './features_check.js';
import { buildMap, codeLanguage } from './inspect_project.js';
import { takeInventory } from './inventory.js';
import { sortProject } from './kinds.js';
import { withAnswers } from './links_reading.js';
import { findScreens } from './screens.js';
import { learn, readHistory, togetherWith } from './history.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

const { posix } = path;
export const SHARED_FROM = 4; // a file of this many features or more is shared
const JS = new Set(['javascript', 'typescript']);
const at = (project, f) => path.join(folderOf(project), f);

// ---------- a file in pieces: one for each function, method, class or constant ----------
const KEY = new Set('if for while switch return catch function else do try with new await yield typeof case throw elif except unless until when match loop super constructor'.split(' '));
const BLOCK = {
  js: /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\s*\*?\s*|class\s+|const\s+|let\s+|var\s+|enum\s+|interface\s+|type\s+)([\w$]+)|^exports\.([\w$]+)\s*=|^(?: {2,4}|\t)(?:(?:public|private|protected|static|async|override|get|set)\s+)*([\w$]+)\s*(?:<[^>\n]*>)?\([^;\n]*(?:\{|,|\()\s*$/gm,
  python: /^(?:async\s+)?(?:def|class)\s+(\w+)|^(?: {4}|\t)(?:async\s+)?def\s+(\w+)|^(\w+)\s*(?::[^=\n]+)?=[^=]/gm,
  ruby: /^\s*def\s+(?:self\.)?(\w+[?!]?)|^\s*(?:scope|define_method|attribute|let!?)\s*\(?\s*:(\w+)/gm,
  php: /^\s*(?:(?:abstract|final|public|protected|private|static)\s+)*function\s+&?(\w+)/gm,
  go: /^func\s*(?:\([^)]*\)\s*)?(\w+)|^(?:type|var|const)\s+(\w+)/gm,
  rust: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+|const\s+|unsafe\s+)*fn\s+(\w+)|^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|type|const|static)\s+(\w+)/gm,
  csharp: /^[ \t]+(?:\[[^\]\n]*\]\s*)*(?:(?:public|internal|protected|private|static|virtual|override|async|sealed|abstract|new|partial)\s+)+[\w<>?,.[\] ()]+?\s+(\w+)\s*(?:<[^>(\n]*>)?\(/gm,
  java: /^[ \t]+(?:(?:public|protected|private|static|final|abstract|synchronized|default)\s+)*[\w<>?,.[\]]+\s+(\w+)\s*\([^;{}]*\)\s*(?:throws[^{;]+)?[{;]/gm,
  kotlin: /^\s*(?:(?:override|public|internal|protected|private|suspend|open|inline)\s+)*fun\s+(?:<[^>]*>\s*)?(?:\w+\.)?(\w+)\s*\(/gm,
  elixir: /^\s*(?:defp?|defmacrop?)\s+(\w+[?!]?)/gm, swift: /^\s*(?:(?:public|private|internal|static|override|class|mutating)\s+)*func\s+(\w+)/gm,
};
BLOCK.javascript = BLOCK.js; BLOCK.typescript = BLOCK.js; BLOCK.scala = BLOCK.kotlin;
const lineStarts = (text) => { const s = [0]; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) s.push(i + 1); return s; };

function piecesOf(f, extra) {
  const starts = lineStarts(f.text), lineAt = (i) => { let a = 0, b = starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= i) a = m; else b = m - 1; } return a + 1; };
  const re = BLOCK[f.lang], marks = [];
  if (JS.has(f.lang)) for (const m of f.bare.matchAll(/^(?:export\s+default\s+(?:async\s+)?(?:function\s*\*?\s*\(|class\s*(?:\{|extends\b)|\(|\w+\s*=>|\{|[\w$.]+\s*(?:<[^>\n]*>)?\()|module\.exports\s*=\s*(?:async\s+)?(?:function\b|\(|class\b|\{))/gm)) marks.push([lineAt(m.index), 'default']);
  let inClass = false; // in JavaScript an indented name(...) is a method only inside a class; elsewhere it is a call
  if (re) for (const m of f.bare.matchAll(re)) { const name = m.slice(1).find(Boolean); if (JS.has(f.lang)) { if (!/^\s/.test(m[0])) inClass = /\bclass\s/.test(m[0]); else if (!inClass) continue; } if (!name || KEY.has(name) || /^\s*(return|new|throw|else|await|yield|case)\b/.test(m[0])) continue; marks.push([lineAt(m.index + m[0].search(/\S/)), name]); }
  marks.sort((a, b) => a[0] - b[0]);
  const rows = f.bare.split('\n'), code = f.code.split('\n');
  // What stands just above a function belongs to it: @app.route(...), [HttpGet], #[get("/")]
  const from = marks.map(([l], i) => { let k = l; const stop = i ? marks[i - 1][0] : 0; while (k - 1 > stop && /^\s*(@\w|\[\w[^\]]*\]\s*$|#\[)/.test(rows[k - 2])) k -= 1; return k; });
  const out = [{ name: '', line: 1, end: (from[0] ?? rows.length + 1) - 1 }];
  marks.forEach(([l, name], i) => out.push({ name, line: l, from: from[i], end: (from[i + 1] ?? rows.length + 1) - 1 }));
  // An address or a listener that is written as an instruction is a piece of its own, and stays a part of what is around it.
  // The label above a function (@GetMapping, [HttpGet]) belongs to that function.
  const have = new Set(marks.flatMap(([l], i) => Array.from({ length: l - from[i] + 1 }, (_, k) => from[i] + k)));
  if (re) for (const l of extra) if (!have.has(l)) { const a = starts[l - 1], b = f.bare.indexOf('(', a), end = b < 0 || lineAt(b) > l + 1 ? l : lineAt(Math.min(past(f.bare, b), f.bare.length) - 1); out.push({ name: '', line: l, from: l, end, inside: true }); }
  for (const p of out) { p.bare = rows.slice((p.from ?? p.line) - 1, p.end).join('\n'); p.code = code.slice((p.from ?? p.line) - 1, p.end).join('\n'); p.first = p.from ?? p.line; }
  return out;
}

/** The project as pieces and what each piece uses. `next(key)`: the pieces that one piece leads to, with the line. */
export function makeGraph(project, map, inventory) {
  const r = findLinks(project, map, inventory, true), { files, names, jsNames, meaning, addresses, named, tables } = r.inside; delete r.inside;
  const links = withAnswers(project, r), here = new Map(files.map((f) => [f.path, f]));
  const ats = new Map(); for (const a of addresses) { for (const [p, l] of [[a.from, a.at], [a.file, a.line]]) ats.set(p, (ats.get(p) ?? new Set()).add(l)); }
  const pieces = new Map(), get = (p) => { if (!pieces.has(p)) { const f = here.get(p); pieces.set(p, f ? piecesOf(f, ats.get(p) ?? []) : [{ name: '', line: 1, end: 1, bare: '', code: '', first: 1 }]); } return pieces.get(p); };
  const byName = new Map(), find = (p, name) => { if (!byName.has(p)) { const m = new Map(); get(p).forEach((x, i) => { if (x.name) m.set(x.name, [...(m.get(x.name) ?? []), i]); }); byName.set(p, m); } return byName.get(p).get(name); };
  const pieceAt = (p, l) => { const list = get(p); let k = 0; list.forEach((x, i) => { if (x.first <= l && l <= x.end && (x.inside ? x.first === l : true)) k = i; }); return k; };

  // ---------- the names each file knows, and where they lead ----------
  const known = new Map();
  const rows = new Map(), importRows = (f) => { // each import line of a Python file: its names and the files it leads to
    if (rows.has(f.path)) return rows.get(f.path); const at2 = new Map(); for (const i of f.imports) if (i.resolved) at2.set(i.line, [...(at2.get(i.line) ?? []), i.resolved]);
    const out = []; let line = 1, last = 0;
    for (const m of f.code.matchAll(/^[ \t]*(?:from[ \t]+[.\w]+[ \t]+)?import[ \t]*(\([^)]*\)|[^\n]*)/gm)) { for (let i = last; i < m.index; i += 1) if (f.code[i] === '\n') line += 1; last = m.index; const to = at2.get(line); if (to) out.push({ to, names: m[1].replace(/[()\\]/g, ' ').split(',').map((x) => x.trim().split(/\s+as\s+/)).filter(([x]) => x) }); }
    rows.set(f.path, out); return out;
  };
  const followed = new Map(), follow = (file, n, d = 0) => { // from shop.views import order, also through __init__.py
    const k = `${file}\0${n}`; if (followed.has(k)) return followed.get(k); followed.set(k, null); const g = here.get(file); if (!g || d > 5) return null; let r = find(file, n) ? file : null;
    if (!r) for (const x of importRows(g)) { if (!x.names.some(([a, b]) => (b ?? a) === n || a === '*')) continue; for (const t of x.to) { if (t === file) continue; r = posix.basename(t, '.py') === n ? t : follow(t, n, d + 1); if (r) break; } if (r) break; }
    followed.set(k, r); return r;
  };
  const python = (f) => importRows(f).flatMap(({ to, names: list }) => list.filter(([x]) => x !== '*').map(([a, b]) => { const n = a.split('.').pop(); return { parts: [b ?? n], name: n, to: to.find((t) => posix.basename(t, '.py') === n) ?? to.map((t) => follow(t, n)).find(Boolean) ?? to[0] }; }));
  const namesOf = (p) => {
    if (known.has(p)) return known.get(p);
    const f = here.get(p); let list = [];
    if (!f) list = []; else if (jsNames.has(p)) { for (const [local] of jsNames.get(p).in) { const s = meaning(f, local); const by = jsNames.get(p).in.get(local)[0]; if (s && here.has(s.file)) list.push({ parts: [local], name: s.name, to: s.file, ...(by !== s.file && here.has(by) ? { by } : {}) }); } } else if (f.lang === 'python') list = python(f); else list = (names.words.get(p) ?? []).map((w) => ({ ...w, name: w.parts.at(-1) }));
    known.set(p, list); return list;
  };
  const group = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
  const callsOf = group(links.calls, (c) => c.file), usesOf = group(links.uses, (u) => u.file), pagesOf = group(links.files.filter((l) => /page|part inside|loads it|styles|request|full path|settings/.test(l.how)), (l) => l.file), aiOf = group(links.files.filter((l) => l.sure === 'read by the AI'), (l) => l.file);
  const importsOf = new Map(files.map((f) => [f.path, new Set(f.imports.map((i) => i.resolved).filter(Boolean))]));
  const addressAt = new Map(addresses.map((a) => [`${a.file}\0${a.name}`, a]));

  // Messages by name: socket.emit('save', ...) here, socket.on('save', ...) there.
  const listen = new Map(); for (const f of files) if (!f.test && (JS.has(f.lang) || /vue|svelte/.test(f.lang))) for (const m of f.code.matchAll(/\.(?:on|once|handle|addEventListener|subscribe)\(\s*(['"`])([\w:.-]{4,})\1/g)) { const l = f.code.slice(0, m.index).split('\n').length; listen.set(m[2], [...(listen.get(m[2]) ?? []), { file: f.path, line: l }]); }
  for (const [n, l] of listen) { for (const x of l) ats.set(x.file, (ats.get(x.file) ?? new Set()).add(x.line)); if (l.length > 4 || /^(click|change|input|submit|error|close|open|message|data|connect|disconnect|load|resize|scroll|keydown|keyup|focus|blur|finish|exit|ready|connection|request|response|abort|drain|listening|end|unload|DOMContentLoaded)$/.test(n)) listen.delete(n); }

  // A message and the class that handles it: IRequestHandler<GetOrders>, handle(OrderPaid $event), @EventListener void on(OrderPaid e)
  const handlers = new Map(); for (const f of files) if (!f.test && ['csharp', 'java', 'kotlin', 'php'].includes(f.lang)) for (const m of f.bare.matchAll(/\w*(?:Handler|Consumer|Listener|Subscriber)<\s*(\w+)|\bfunction\s+(?:handle|__invoke)\w*\(\s*\\?(?:\w+\\)*([A-Z]\w+)\s+\$|@(?:Transactional)?EventListener\b[\s\S]{0,160}?\(\s*(?:final\s+)?([A-Z]\w+)\s+\w+\s*\)/g)) { const n = m[1] ?? m[2] ?? m[3]; const to = namesOf(f.path).find((w) => w.parts.at(-1) === n)?.to; if (to && to !== f.path) handlers.set(to, [...(handlers.get(to) ?? []), { file: f.path, name: n }]); }
  // Files that are one thing in two parts: Cart.razor and Cart.razor.cs, cart.component.ts and cart.component.html
  const twins = new Map(); for (const p of here.keys()) { const m = p.match(/^(.*\.(?:razor|cshtml|component))(?:\.(\w+))?$/); if (m) twins.set(m[1], [...(twins.get(m[1]) ?? []), p]); }
  const twinsOf = (p) => (twins.get(p.match(/^(.*\.(?:razor|cshtml|component))(?:\.\w+)?$/)?.[1]) ?? []).filter((x) => x !== p);

  // A contract and the classes that keep it: interface Orders, class OrdersInDb implements Orders. The code names the first, the second does the work.
  const keeps = new Map(); for (const f of files) if (!f.test && !f.made && ['java', 'kotlin', 'csharp', 'php', 'typescript', 'swift', 'dart', 'scala'].includes(f.lang)) for (const m of f.bare.matchAll(/\b(?:class|object|record)\s+\w+[^{};]*?(?:\bimplements\b|\bextends\b|\)\s*:|\w>?\s*:)([^{};]*)/g)) for (const n of new Set(m[1].match(/[A-Z]\w*/g) ?? [])) { const to = namesOf(f.path).find((w) => w.parts.at(-1) === n)?.to; if (to && to !== f.path && new RegExp(`\\b(?:interface|protocol|trait|abstract\\s+(?:\\w+\\s+)*class)\\s+${n}\\b`).test(here.get(to)?.bare ?? '')) keeps.set(to, (keeps.get(to) ?? new Set()).add(f.path)); }
  const keepersOf = (p) => { const k = keeps.get(p); return k && k.size <= 5 ? [...k].flatMap((x) => [x, ...(keeps.get(x) ?? [])]) : []; };

  const edges = new Map(), whole = (p) => ({ to: p, piece: 0 });
  const next = (p, k) => {
    const key = `${p}\0${k}`; if (edges.has(key)) return edges.get(key);
    const f = here.get(p), out = []; edges.set(key, out); if (!f || k < 0) return out; // a file that only passes a name on
    const b = get(p)[k], one = get(p).filter((x) => !x.inside).length === 1, has = new Set(b.bare.match(/[A-Za-z_$][\w$]*[?!]?/g) ?? []);
    if (f.lang === 'vue') for (const m of b.code.matchAll(/<([a-z]+(?:-[a-z\d]+)+)[\s/>]/g)) has.add(camel(m[1].replaceAll('-', '_'))); // <order-list> is OrderList
    const add = (to, piece, word, how) => { if (to === p && piece === k) return; const i = word ? b.bare.search(new RegExp(`(?<![\\w$])${word.replace(/[$?!]/g, '\\$&')}(?![\\w$])`)) : -1; out.push({ to, piece, line: b.first + (i < 0 ? 0 : b.bare.slice(0, i).split('\n').length - 1), word: i < 0 ? null : word, how }); };
    const byLine = (l) => l >= b.first && l <= b.end;
    for (const h of handlers.get(p) ?? []) if (handlers.get(p).length <= 3) for (const x of get(h.file).keys()) out.push({ to: h.file, piece: x, line: 1, word: null, how: `is handled by ${posix.basename(h.file)}` });
    for (const t of twinsOf(p)) for (const x of get(t).keys()) out.push({ to: t, piece: x, line: 1, word: null, how: 'is the other part of this file' });
    // A part that is loaded only when it is needed: import('./editor') inside a function.
    if (k || one) for (const i of f.imports) if (i.resolved && here.has(i.resolved) && byLine(i.line) && /\bimport\s*\(|\brequire\s*\(/.test(f.code.split('\n')[i.line - 1])) for (const h of get(i.resolved).keys()) out.push({ to: i.resolved, piece: h, line: i.line, word: null, how: 'loads it when it is needed' });
    if (k === 0 && !one) { // the top of a file: only what its class is made of
      const top = b.bare.split('\n').filter((l) => /^\s*(?:(?:abstract|final|public|internal|sealed|partial|export|default|readonly|open|data)\s+)*class\s|^\s*(include|extend|prepend|use)\s+[A-Z]/.test(l) && !/\\/.test(l)).join('\n');
      for (const w of namesOf(p)) if (w.parts.length && new RegExp(`\\b${w.parts[0]}\\b`).test(top)) add(w.to, 0, w.parts[0], 'is built on it');
    } else {
      for (const w of namesOf(p)) {
        if (!w.parts.length || !w.parts.every((x) => has.has(x))) continue;
        if (w.by) add(w.by, -1, w.parts[0], 'passes it on');
        const last = w.parts.at(-1), hit = find(w.to, w.name) ?? find(w.to, last); let any = false;
        if (hit) for (const h of hit) { add(w.to, h, w.parts[0], 'uses it'); any = true; }
        for (const m of b.bare.matchAll(new RegExp(`(?<![\\w$])${last.replace(/\$/g, '\\$')}\\s*(?:\\.|::|->|\\?\\.)\\s*(\\w+[?!]?)`, 'g'))) for (const h of find(w.to, m[1]) ?? []) { add(w.to, h, m[1], 'uses it'); any = true; }
        if (!any) add(w.to, 0, w.parts[0], 'uses it');
        else if (!JS.has(f.lang)) add(w.to, 0, w.parts[0], 'uses it');
      }
      // The other functions of the same file.
      for (const n of has) if (n !== b.name) for (const h of find(p, n) ?? []) if (JS.has(f.lang) || f.lang === 'python' || new RegExp(`(?<![\\w$])${n.replace(/[?!$]/g, '\\$&')}\\s*(\\(|\\b(?!\\s*[:=]))`).test(b.bare)) add(p, h, n, 'uses it');
      // Ruby calls a helper, or a method of what the class is built on, by its bare name.
      if (f.lang === 'ruby' || f.lang === 'erb') { const base = new Set(next(p, 0).filter((e) => e.how === 'is built on it').map((e) => e.to)); for (const n of has) if (n.length > 3) for (const t of [...base, ...[...(names.methods.get(`ruby\0${n}`) ?? new Map()).keys()].filter((x) => /(^|\/)helpers\//.test(x) && !here.get(x).test)]) for (const h of find(t, n) ?? []) add(t, h, n, 'calls it'); }
      // thing.save(): the file knows a class that has this method, or only one file of the project has it.
      for (const m of b.bare.matchAll(/(?:\.|->|::|\?\.)(\w+[?!]?)(?=\s*(\()?)/g)) {
        if (!m[2] && f.lang !== 'ruby' && f.lang !== 'erb') continue; const n = m[1]; let any = Boolean(find(p, n));
        for (const t of new Set([...namesOf(p).map((w) => w.to), ...(JS.has(f.lang) ? [] : importsOf.get(p) ?? [])].flatMap((x) => [x, ...keepersOf(x)]))) for (const h of find(t, n) ?? []) if (!/^(get|set|add|run|call|name|id|key|data|value|all|new|index|show|to_s|render)$/.test(n)) { add(t, h, n, 'calls it'); any = true; }
        if (any || !/[a-z][A-Z]\w|[a-z]_[a-z]/.test(n)) continue;
        const lang = { kotlin: 'java', erb: 'ruby', razor: 'csharp', blade: 'php' }[f.lang] ?? f.lang, owners = [...(names.methods.get(`${lang}\0${n}`) ?? new Map()).keys()].filter((x) => !here.get(x).test);
        if (owners.length && owners.length <= 4) for (const t of owners) for (const h of find(t, n) ?? []) add(t, h, n, owners.length === 1 ? 'calls it: only one place has this name' : 'calls it: these places have this name');
      }
    }
    // A Rails mailer shows the text with the name of its method.
    if (f.lang === 'ruby' && b.name && /(^|\/)app\/mailers\//.test(p)) for (const x of here.keys()) if (x.includes(`${p.replace(/^(.*)app\/mailers\//, '$1app/views/').replace(/\.rb$/, '')}/${b.name}.`)) out.push({ ...whole(x), line: b.line, word: b.name, how: 'shows this page' });
    for (const l of [...(pagesOf.get(p) ?? []), ...(aiOf.get(p) ?? [])]) if (byLine(l.line)) out.push({ ...whole(l.to), line: l.line, word: l.word, how: l.how });
    if (listen.size) for (const m of b.code.matchAll(/(?:\.|\b)(?:emit|dispatch|publish|trigger|invoke|send|emitSocket|broadcast)\w*\(\s*(['"`])([\w:.-]{4,})\1/g)) for (const x of listen.get(m[2]) ?? []) if (x.file !== p) out.push({ to: x.file, piece: pieceAt(x.file, x.line), line: b.first + b.code.slice(0, m.index + m[0].length).split('\n').length - 1, word: m[2], how: `sends the message ${m[2]}` });
    for (const c of callsOf.get(p) ?? []) {
      if (!byLine(c.line)) continue;
      // A link to another page is a way out of the feature. A request, or a form, is a part of it.
      if (!JS.has(f.lang) && !/vue|svelte|astro|razor/.test(f.lang)) { const t = f.code.split('\n').slice(Math.max(0, c.line - 2), c.line + 1).join(' '); if (!/<form|form_(with|for|tag)|button_to|hx-(post|put|delete|patch|get)|data-method|method:|method=|fetch|ajax|Async|client|curl|uri\(/i.test(t) || /redirect/i.test(t)) continue; } else if (/redirect\w*\(|router\.push\(|navigate\(/.test(f.code.split('\n')[c.line - 1] ?? '')) continue;
      const a = addressAt.get(`${c.to}\0${c.name}`); out.push({ to: c.to, piece: pieceAt(c.to, a?.line ?? c.to_line ?? 1), line: c.line, word: c.word, how: `calls ${c.name}` });
    }
    // Who uses a contract uses the class that keeps it. A class that is only built on the contract does not use its sisters.
    const has2 = new Set([b.name, ...[...b.bare.matchAll(/(?:\.|->|::|\?\.)(\w+)\s*\(/g)].map((m) => m[1])]);
    for (const e of [...out]) if (e.piece >= 0 && e.to !== p && /^(uses|calls) it/.test(e.how) && keeps.has(e.to) && !keeps.get(e.to).has(p) && namesOf(p).some((w) => w.to === e.to)) for (const t of keepersOf(e.to)) { if (t === p) continue; const same = [...has2].flatMap((n) => (n && find(e.to, n) ? find(t, n) ?? [] : [])); for (const x of new Set([0, ...same])) out.push({ ...e, to: t, piece: x, how: `uses ${posix.basename(e.to)}, and this file does the work` }); }
    return out;
  };
  const tableSeen = new Map(), tablesOf = (p, k) => { if (!usesOf.has(p)) return []; const key = `${p}\0${k}`; if (!tableSeen.has(key)) tableSeen.set(key, tablesIn(p, k)); return tableSeen.get(key); };
  const tablesIn = (p, k) => { const b = get(p)[k]; if (!b) return []; return (usesOf.get(p) ?? []).filter((u) => u.lines.some((l) => l >= b.first && l <= b.end)); };
  // Who uses a piece: made once, only for the side of the screens, where a button stands far above the call it makes.
  let up = null;
  const users = (p, k) => {
    if (!up) { up = new Map(); for (const f of files) if (!f.test && !f.made && (JS.has(f.lang) || /vue|svelte|astro/.test(f.lang))) get(f.path).forEach((x, i) => { for (const e of next(f.path, i)) if (e.piece >= 0 && !/only one place|these places/.test(e.how)) { const key = `${e.to}\0${e.piece}`; if (!up.has(key)) up.set(key, []); up.get(key).push({ file: f.path, piece: i, line: e.line, word: e.word }); } }); }
    return up.get(`${p}\0${k}`) ?? [];
  };
  return { users, links, files, here, get, find, pieceAt, next, tablesOf, addresses, namesOf, importsOf, named, tables };
}

// ---------- the ways into the app ----------
const HAND = /(^|\/)(scripts?|bin|tools?|cmd|cli|console\/commands|management\/commands|lib\/tasks|lib\/mix\/tasks|mix\/tasks)\/(?!.*(^|\/)(tests?|ci)\/)[^.]*\.(m?[jt]s|py|rb|rake|php|go|rs|ex|exs|sh)$/i;
export function findWays(project, map, graph, kinds) {
  const ways = [], seen = new Set(), add = (w) => { const k = `${w.kind}\0${w.name}\0${w.file}`; if (!seen.has(k) && graph.here.has(w.file) && !graph.here.get(w.file).test) { seen.add(k); ways.push(w); } };
  for (const s of findScreens(project, map).screens) if (s.status !== 'unused') add({ kind: 'screen', name: s.name, file: s.file, line: s.name.startsWith('/') ? null : s.line, address: s.name.startsWith('/') });
  // Razor pages: @page "/orders", or the place under Pages/
  for (const f of graph.files) if (f.lang === 'razor' && /^\s*@page\b/m.test(f.code)) { const given = f.code.match(/^\s*@page\s+"(\/[^"]*)"/m)?.[1]; add({ kind: 'screen', name: given ?? `/${f.path.replace(/^.*?(?:^|\/)Pages\//, '').replace(/(\/?Index)?\.\w+$/, '')}`, file: f.path, line: null, address: true }); }
  // Remix and React Router: the name of the file is the address.
  for (const f of graph.files) if (!/\.(server|client)\.\w+$/.test(f.path) && /(^|\/)app\/routes\/.+\.[jt]sx$/.test(f.path) && /\bexport\s+default\b/.test(f.bare)) add({ kind: 'screen', name: `/${f.path.replace(/^.*?(?:^|\/)app\/routes\//, '').replace(/\.[jt]sx$/, '').replace(/\+?\//g, '.').split('.').filter((x) => !/^_|^route$|^index$/.test(x)).map((x) => x.replace(/^\$(.*)$/, ':$1').replace(/_$/, '')).join('/')}`, file: f.path, line: null, address: true });
  // A list of screens in the code: { path: 'users', component: UserList }, <Route path="/users" element={<UserList />} />, loadComponent: () => import('./users')
  const isScreen = new Set(ways.map((w) => w.file));
  for (const f of graph.files) if (!f.test && JS.has(f.lang)) {
    const marks = [...f.code.matchAll(/\bpath\s*[:=]\s*\{?\s*(['"`])([^'"`\n]*)\1/g)]; if (!marks.length || !/\b(component|element|Component|loadComponent|lazy)\b/.test(f.bare)) continue;
    const words = new Map(graph.namesOf(f.path).map((w) => [w.parts[0], w.to])), lazy = new Map(f.imports.filter((i) => i.resolved).map((i) => [i.spec, i.resolved]));
    for (const m of f.code.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*[\w.]*\(?\s*(?:async\s*)?\(\)\s*=>\s*(?:\{\s*return\s*)?import\(\s*(?:\/\*[^*]*\*\/\s*)?['"`]([^'"`]+)['"`]/g)) if (lazy.has(m[2])) words.set(m[1], lazy.get(m[2]));
    marks.forEach((m, i) => { // what stands between this path and the next one
      const open = f.bare.lastIndexOf('{', m.index), part = f.code.slice(Math.max(m.index, 0), Math.min(marks[i + 1]?.index ?? f.code.length, m.index + 1500)), t = part.match(/\b(?:component|element|Component|loadComponent|lazy)\s*[:=]\s*\{?\s*(?:(?:async\s*)?\(\)\s*=>\s*import\(\s*(?:\/\*[^*]*\*\/\s*)?['"`]([^'"`]+)['"`]|<\s*([A-Z]\w*)|(?:\w+\()?([A-Z]\w*))/); if (!t || open < 0) return;
      const to = t[1] ? lazy.get(t[1]) : words.get(t[2] ?? t[3]); if (!to || isScreen.has(to) || !graph.here.has(to) || /[Ll]ayout\.\w+$/.test(to)) return; isScreen.add(to);
      const at2 = m[2].startsWith('/') ? m[2] : null; add({ kind: 'screen', name: at2 && at2.length > 1 ? at2 : posix.basename(to).replace(/\.(component|page|view)?\.?\w+$/, '') || posix.basename(to), file: to, line: null, ...(at2 && at2.length > 1 ? { address: true } : {}), from: f.path, at: f.code.slice(0, m.index).split('\n').length });
    });
  }
  for (const a of graph.addresses) if (!(a.how === 'gRPC' && a.path)) add({ kind: a.verb === 'ACTION' ? 'action' : 'address', name: a.name, file: a.file, line: a.line, at: a.at, from: a.from, how: a.how });
  const doors = new Set(ways.map((w) => w.file));
  for (const f of kinds?.groups?.Jobs ?? []) if (codeLanguage(f) && !doors.has(f)) add({ kind: 'by itself', name: posix.basename(f).replace(/\.\w+$/, ''), file: f, line: null });
  for (const f of graph.files) if (HAND.test(f.path) && !doors.has(f.path) && !(kinds?.groups?.Jobs ?? []).includes(f.path)) add({ kind: 'by hand', name: posix.basename(f.path).replace(/\.\w+$/, ''), file: f.path, line: null });
  ways.forEach((w, i) => { w.id = i + 1; });
  return ways;
}

const words = (s) => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[^A-Za-z\d]+/g, ' ').trim().toLowerCase();
const isParam = (s) => /^[:[<{(*]|^\\u|\{|</.test(s);
// What is done, not what it is done with: /orders/create is about orders.
const DOING = /^(new|create|store|add|edit|update|show|view|index|list|all|delete|destroy|remove|save|get|set|submit|search|find|bulk|batch|count|export|import|download|upload|preview|copy|clone|duplicate|move|sort|reorder|position|toggle|activate|deactivate|enable|disable|restore|archive|cancel|confirm|approve|reject|resolve|read|status|check|validate|verify|trigger|run|start|stop|test|info|details?|settings?|action|read)(-\w+)?$/i;
/** The first proposal: ways that are about the same thing stand together. Names come from the code; people say it better. */
export function draft(ways) {
  const segs = (w) => (w.name.match(/(?:^|\s)(\/\S*)/)?.[1] ?? '').replace(/\/\([^)]*\)/g, '').split('/').filter(Boolean).filter((s) => !/^(api|v\d+|rest|rpc|ajax|index|\[?:?(locale|lang)\]?)$/i.test(s) && !s.startsWith('(') && !s.startsWith('@'));
  let list = ways.map((w) => ({ w, s: w.kind === 'action' ? segs({ name: ` /${posix.dirname(w.file).replace(/^.*?\bapp\//, '')}` }) : segs(w), kept: null }));
  // A part that stands before many different things is only the way to them: /shops/:id/orders, /shops/:id/team.
  for (let round = 0; round < 4; round += 1) {
    const after = new Map(); for (const x of list) if (x.s.length > 1 && !isParam(x.s[0])) { let k = 1; while (k < x.s.length && isParam(x.s[k])) k += 1; if (k < x.s.length && !DOING.test(x.s[k])) after.set(x.s[0], (after.get(x.s[0]) ?? new Set()).add(x.s[k])); }
    let moved = false;
    for (const x of list) { if (isParam(x.s[0] ?? '')) { x.s = x.s.slice(1); moved = true; continue; } if ((after.get(x.s[0])?.size ?? 0) < 4) continue; let k = 1; while (k < x.s.length && isParam(x.s[k])) k += 1; if (k >= x.s.length || DOING.test(x.s[k])) continue; x.kept = x.s[0]; x.s = x.s.slice(1); while (x.s.length && isParam(x.s[0])) x.s = x.s.slice(1); moved = true; }
    if (!moved) break;
  }
  const NOISE = /^(controllers?|api|http|web|app|src|routes?|views?|handlers?|v\d+|main|index|endpoints?|apis|server|public|resource|resources|default|root)$/i;
  const about = ({ w, s, kept }, byCode) => {
    if (/^by /.test(w.kind)) return words(w.name);
    if (w.how === 'gRPC') return words(w.name.split('.')[0].replace(/Service$/, ''));
    const base = posix.basename(w.file).replace(/\.\w+$/, '');
    if (byCode && /Rails|Laravel|Spring|ASP|Phoenix|controller/.test(w.how ?? '') || byCode && /(controller|resource|_live|Endpoints?|Apis?)$/i.test(base)) { const n = words(base).replace(/ ?(api|rest)? ?(controller|resource|endpoints?|apis?|live)$/, '').replace(/^(api|admin) /, ''); if (n && !NOISE.test(n)) return DOING.test(n) ? words(posix.basename(posix.dirname(w.file))) : n; }
    const t = s.find((x) => !isParam(x)) ?? kept; if (t) return words(t);
    return words(/^(page|route|index|views?|main|app|server|urls)$/i.test(base) ? posix.basename(posix.dirname(w.file)) : base) || 'start page';
  };
  // The name of the code says it best, but with one class for each address there would be hundreds: then the address does.
  const make = (byCode) => { const groups = new Map(); for (const x of list) { const n = about(x, byCode) || words(posix.basename(x.w.file)) || 'start page', k = n.split(' ').map((y) => single(y)).join(' '); if (!groups.has(k)) groups.set(k, { name: n[0].toUpperCase() + n.slice(1), ways: [] }); groups.get(k).ways.push(x.w.id); } return [...groups.values()]; };
  const one = make(true); if (one.length <= 80) return one; const two = make(false); return two.length < one.length * 0.8 ? two : one;
}

// ---------- the files of one feature ----------
function reach(graph, starts) {
  const seen = new Map(), files = new Map(), tables = new Map(), queue = [], lists = new Set();
  const visit = (to, piece, by) => { const k = `${to}\0${piece}`; if (seen.has(k)) return; seen.set(k, by); if (!files.has(to)) files.set(to, by); queue.push([to, piece]); };
  for (const s of starts) { for (const p of s.pieces) visit(s.file, p, null); if (!s.pieces.length) lists.add(s.file); }
  while (queue.length) {
    const [p, k] = queue.shift(); const f = graph.here.get(p);
    for (const u of graph.tablesOf(p, k)) if (!/^(points|names it)/.test(u.does)) { const t = tables.get(u.table) ?? tables.set(u.table, { does: new Set(), file: p, line: u.lines[0] }).get(u.table); t.does.add(u.does); }
    if (!f) continue;
    for (const e of graph.next(p, k)) if (!graph.here.get(e.to)?.test) visit(e.to, e.piece, { file: p, line: e.line, word: e.word, how: e.how });
  }
  return { seen, files, tables, lists };
}

export function collect(project, graph, ways, list, kinds, none = []) {
  const kindOf = new Map(Object.entries(kinds?.groups ?? {}).flatMap(([k, fs2]) => fs2.map((f) => [f, k]))), byId = new Map(ways.map((w) => [w.id, w])); kindOf.unsure = Object.keys(kinds?.not_sure ?? {});
  const all = (p) => graph.get(p).map((_, i) => i);
  // An address on line 1 is the whole file (pages/api/orders.ts). A class that answers an address brings its methods: class Login: get, post.
  const ownPieces = (w) => { const list = graph.get(w.file), k = graph.pieceAt(w.file, w.line), f = graph.here.get(w.file), out = new Set([k, 0]); const row = f?.bare.split('\n')[list[k].line - 1] ?? ''; if (/^\s*(?:export\s+)?(?:default\s+)?class\s/.test(row)) { const deep = row.search(/\S/); for (let i = k + 1; i < list.length && !list[i].inside; i += 1) { if ((f.bare.split('\n')[list[i].line - 1] ?? '').search(/\S/) <= deep) break; out.add(i); } } return [...out]; };
  const starts = (w) => { const own = w.line > 1 ? ownPieces(w) : all(w.file); const s = [{ file: w.file, pieces: own }]; if (w.from && w.from !== w.file) s.push({ file: w.from, pieces: [] }); return s; };
  const features = list.map((x) => ({ ...x, ...reach(graph, x.from?.length
    // One address can serve several features. Then the feature starts at the functions that do its own work.
    ? [...x.ways.map((id) => ({ file: byId.get(id).file, pieces: [-1] })), ...x.from.map((s) => { const [file, name] = s.split('#'); return { file, pieces: graph.find(file, name) ?? [] }; })]
    : x.ways.flatMap((id) => starts(byId.get(id)))) }));
  const count = new Map(), nodes = new Map();
  features.forEach((f, i) => { for (const p of f.files.keys()) count.set(p, (count.get(p) ?? new Set()).add(i)); for (const k of f.seen.keys()) nodes.set(k, (nodes.get(k) ?? new Set()).add(i)); });
  const join = (p, i, by) => { if (!features[i].files.has(p)) { features[i].files.set(p, by); count.set(p, (count.get(p) ?? new Set()).add(i)); } };

  const wayOf = new Map(); features.forEach((f, i) => { for (const id of f.ways) { const w = byId.get(id), k = `${w.file}\0${w.name}`; if (w.kind !== 'screen') wayOf.set(k, (wayOf.get(k) ?? new Set()).add(i)); } });
  const callsFrom = new Map(); for (const c of graph.links.calls) callsFrom.set(c.file, [...(callsFrom.get(c.file) ?? []), c]);
  // The code that calls an address of the feature is a part of the feature: the button and its form.
  for (const c of graph.links.calls) if (!graph.here.get(c.file)?.test) for (const i of wayOf.get(`${c.to}\0${c.name}`) ?? []) {
    join(c.file, i, { file: c.file, line: c.line, word: c.word, how: `calls ${c.name}` });
    // And upwards, to the screen: as long as few places use it. What many places use belongs to none of them.
    let level = [[c.file, graph.pieceAt(c.file, c.line)]]; const gone = new Set();
    for (let d = 0; d < 6 && level.length; d += 1) { const above = level.flatMap(([p, k]) => { const u = graph.users(p, k); return new Set(u.map((x) => x.file)).size <= 3 ? u : []; }); level = []; for (const x of above) { const key = `${x.file}\0${x.piece}`; if (gone.has(key)) continue; gone.add(key); join(x.file, i, { file: x.file, line: x.line, word: x.word, how: `leads to ${c.name}` }); level.push([x.file, x.piece]); } }
  }

  // The file where the address is written down, and the file that describes the table.
  features.forEach((f, i) => { for (const w of f.ways.map((id) => byId.get(id))) if (w.from && w.from !== w.file) join(w.from, i, { file: w.from, line: w.at, word: null, how: `the address ${w.name} is written here` }); for (const t of f.tables.keys()) { const x = graph.links.tables.find((y) => y.name === t); if (x && graph.here.has(x.file)) join(x.file, i, { file: x.file, line: x.line, word: null, how: `describes the table ${t}` }); } });

  // The files that make or change a table belong to the features that use it, when those are few.
  const users = new Map(); features.forEach((f, i) => { for (const t of f.tables.keys()) users.set(t, (users.get(t) ?? new Set()).add(i)); });
  for (const u of graph.links.uses) if (u.does.includes('sets it up') && !graph.here.get(u.file)?.test) { for (const i of users.get(u.table) ?? []) join(u.file, i, { file: u.file, line: u.lines[0], word: u.words?.[u.lines[0]] ?? null, how: `sets up the table ${u.table}`, part: 'database' }); }

  // The trail from function to function can break: a name that is made while the app runs, a list that code is put into. Then
  // the file itself still says what it uses. Such a file joins the features of the file that uses it, and the list says so.
  const usedBy = new Map(), say = (to, x) => { if (x.file === to || graph.here.get(x.file)?.test) return; if (!usedBy.has(to)) usedBy.set(to, []); usedBy.get(to).push(x); };
  for (const l of graph.links.files) if (!/only one place|these places/.test(l.how)) say(l.to, { file: l.file, line: l.line, word: l.word && (graph.here.get(l.file)?.text.split('\n')[l.line - 1] ?? '').includes(l.word) ? l.word : null });
  for (const f of graph.files) if (!f.test) for (const i of f.imports) if (i.resolved) say(i.resolved, { file: f.path, line: i.line, word: null });
  // A file that only passes names on, or that lists the whole app, does not say who uses them.
  const onlyNames = new Map(), handsOn = (p) => { if (!onlyNames.has(p)) onlyNames.set(p, !(graph.here.get(p)?.bare ?? 'x').replace(/^[ \t]*(?:import|export)\b(?:[^;'"{]*\{[^}]*\}[^;\n]*|[^;\n{(=]*);?[ \t]*$|^[ \t]*from\s+[.\w]+\s+import\s*(?:\([^)]*\)|[^\n]*)$|^__all__\s*=\s*[[(][^\])]*[\])]/gm, '').trim()); return onlyNames.get(p); };
  const passes = (p) => handsOn(p) || /(^|\/)(index|__init__|mod|public-api|types?|exports?)\.\w+$/.test(p) && (count.get(p)?.size ?? 0) >= SHARED_FROM || lists.has(p), lists = new Set(); { const n = new Map(); for (const w of ways) if (w.from) n.set(w.from, (n.get(w.from) ?? new Set()).add(w.file)); for (const [p, s] of n) if (s.size > 2) lists.add(p); }
  for (let round = 0; round < 8; round += 1) {
    const found = []; for (const [p, list2] of usedBy) { const f = graph.here.get(p); if (!f || f.test || f.made || count.has(p) || kindOf.get(p) === 'Tests') continue; for (const u of list2) if (count.has(u.file) && !passes(u.file)) for (const i of count.get(u.file)) found.push([p, i, { ...u, how: 'uses it; the function is not known', loose: true }]); }
    if (!found.length) break; for (const x of found) join(...x);
  }

  // The styles: a sheet belongs to the features whose pages use its names, as a class or as a colour (--color-ink is text-ink).
  const sheets = graph.files.filter((f) => /(?<!\.module|\.component)\.(css|scss|sass|less|styl)$/.test(f.path) && !f.made && !/[^\n]{20000}/.test(f.text) && !/\.min\.|(^|\/)(vendor|libs?|node_modules)\//.test(f.path)), owner = new Map();
  for (const s of sheets) for (const m of s.code.matchAll(/\.(-?[a-zA-Z_][\w-]{2,})(?=[\s.,:{>~+)[#])|--(?:color|font|text|radius|shadow|spacing|animate)-([a-z][\w-]+)\s*:/g)) { const k = m[1] ?? `--${m[2]}`; owner.set(k, (owner.get(k) ?? new Set()).add(s.path)); }
  if (owner.size) for (const f of graph.files) {
    if (!count.has(f.path) || f.test || !/\.([jt]sx|vue|svelte|astro|html?|erb|haml|slim|php|twig|jinja2?|heex|leex|ex|cshtml|razor|hbs|ejs|gohtml|tmpl|component\.html|rb)$/.test(f.path)) continue;
    const hit = new Map(); f.code.split('\n').forEach((row, i) => { const texts = [...row.matchAll(/\b(?:class|className|ngClass|class_names?|cn|clsx|cx|classnames|addClass)\b\]?\s*(?:[=:(]|=>)\s*[{([]*\s*((?:"[^"]*"|'[^']*'|`[^`]*`|[^"'`>]*?(?=["'`]))(?:[^"'`<>;]*(?:"[^"]*"|'[^']*'|`[^`]*`))*)/gi)].flatMap((m) => [...m[1].matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g)].map((x) => (x[1] ?? x[2] ?? x[3]).replace(/<%.*?%>|\{\{.*?\}\}|\$\{[^}]*\}/g, ' '))).join(' '); if (!texts) return; for (const t of texts.match(/(?<![\w-])[a-zA-Z_][\w-]{2,}/g) ?? []) for (const k of [t, `--${t.replace(/^[a-z]+-/, '')}`]) { const o = owner.get(k); if (o && o.size <= 3) for (const s of o) if (s !== f.path && !hit.has(s)) hit.set(s, { file: f.path, line: i + 1, word: t, how: 'uses its styles', part: 'style' }); } });
    for (const [s, by] of hit) for (const i of [...count.get(f.path)]) join(s, i, by);
  }

  // Tests: what does the test use or call, and which features is that? The rarest piece says most.
  const byBase = new Map(), tests = new Map(), screens = ways.filter((w) => w.kind === 'screen' && w.address).map((w) => ({ name: w.name, seg: w.name.split('/').filter((x) => x && !/^\(.*\)$/.test(x)), who: features.flatMap((f, i) => (f.ways.includes(w.id) ? [i] : [])) }));
  for (const f of graph.files) if (f.test || kindOf.get(f.path) === 'Tests') {
    const hits = [];
    for (const [k] of graph.get(f.path).entries()) for (const e of graph.next(f.path, k)) { const who = nodes.get(`${e.to}\0${e.piece}`); if (who && !graph.here.get(e.to)?.test) hits.push({ who, e }); }
    for (const c of callsFrom.get(f.path) ?? []) { const who = wayOf.get(`${c.to}\0${c.name}`); if (who) hits.push({ who, e: { line: c.line, word: c.word, how: `calls ${c.name}` }, call: true }); }
    // A test that opens a page: page.goto('/orders/1')
    if (screens.length) for (const m of f.code.matchAll(/(["'`])(?:https?:\/\/[^/"'`]+|\$\{[^}]*\})?(\/[^"'`\s?#]*)/g)) { const seg = m[2].replace(/\$\{[^}]*\}/g, 'x').split('/').filter(Boolean); if (!seg.length) continue; const fit = (skip) => screens.filter((s) => s.seg.length - skip === seg.length && s.seg.slice(skip).every((b, k) => isParam(b) || b === seg[k]) && s.seg.slice(skip).some((b) => !isParam(b))); const on = [0, 1, 2].map(fit).find((x) => x.length); if (on) { const who = new Set(on.flatMap((s) => s.who)); hits.push({ who, e: { line: f.code.slice(0, m.index).split('\n').length, word: null, how: `opens the page ${on[0].name}` } }); } }
    // order.test.ts stands for order.ts
    const base = posix.basename(f.path).replace(/\.\w+$/, '').replace(/[._-]?(tests?|spec|int|e2e|unit|cy)\b/gi, '').replace(/^test_|_(test|spec)$|Tests?$/g, '');
    if (!byBase.size) for (const p of count.keys()) if (!graph.here.get(p)?.test) { const n = posix.basename(p).replace(/\.\w+$/, ''); byBase.set(n, [...(byBase.get(n) ?? []), p]); }
    const near = base.length > 3 && !/^(index|main|page|route|layout|types?|utils?|helpers?|config|models?|views?|urls|admin|forms?)$/i.test(base) ? byBase.get(base) ?? [] : [];
    // Of several files with this name, the one in the same place: test/api/v2/orders_test.rb stands for app/controllers/api/v2/orders.rb
    const alike = (p) => { const a = posix.dirname(p).split('/').reverse(), b = posix.dirname(f.path).split('/').reverse(); let n = 0; while (n < a.length && a[n] === b[n]) n += 1; return n; }, rank = near.map((p) => [alike(p), p]).sort((a, b) => b[0] - a[0]);
    const twin = near.length === 1 ? near[0] : rank.length && rank[0][0] > rank[1][0] ? rank[0][1] : undefined; if (twin && count.get(twin)) hits.push({ who: count.get(twin), e: { line: 1, word: null, how: `has the name of ${twin}` }, twin: true });
    if (!hits.length) continue; const least = hits.reduce((n, h) => Math.min(n, h.who.size), Infinity), limit = Math.max(least, SHARED_FROM - 1);
    const mine = new Set(); for (const h of hits) if (h.who.size <= limit) for (const i of h.who) { mine.add(i); join(f.path, i, { file: f.path, line: h.e.line, word: h.e.word, how: h.e.how }); }
    tests.set(f.path, mine);
  }

  // ---------- every file has one place ----------
  const PROJECT = new Set(['Settings', 'Documents', 'Content']), out = { shared: [], whole: [], not_sure: {}, tests_open: [] };
  // What stands around every page: layouts, the menu, what runs before each request.
  const FRAME = /(^|\/)(layout|template|error|not-found|loading|global-error|middleware|proxy|instrumentation|_app|_document|Program|Startup|\w*Application|\+layout[\w.]*|\+error|App|main|app|application|server)\.\w+(\.\w+)?$|(^|\/)layouts\/|(^|\/)(js|javascripts?|src|client|frontend|web)\/(index|app)\.\w+$/;
  const noFeature = new Set(none.map((id) => byId.get(id)?.file)); // a way in that is no feature, and what only it uses
  const frame = reach(graph, graph.files.filter((f) => !f.test && !count.has(f.path) && (FRAME.test(f.path) || noFeature.has(f.path))).map((f) => ({ file: f.path, pieces: all(f.path) }))).files;
  const inFolder = new Map(); for (const p of count.keys()) { const d = posix.dirname(p); inFolder.set(d, [...(inFolder.get(d) ?? []), p]); }
  const linkedTo = new Map(); for (const l of graph.links.files) linkedTo.set(l.file, [...(linkedTo.get(l.file) ?? []), l.to]);
  for (const f of map2(project, graph, kindOf)) {
    const who = count.get(f)?.size ?? 0;
    if (who >= SHARED_FROM && !tests.has(f)) out.shared.push(f);
    if (who) continue;
    const kind = kindOf.get(f);
    if (PROJECT.has(kind) || frame.has(f) || /(^|\/)(lang|langs|locales?|i18n|translations|[\w]*migrations|migrate)\//.test(f) || (!codeLanguage(f) && !/\.(erb|haml|slim|html?|sql|twig|jinja2?|heex|cshtml|razor)$/.test(f))) out.whole.push(f); else if (kind === 'Tests') out.tests_open.push(f); else {
      // Only a suggestion: the features of what it uses, or of its neighbours in the folder.
      const near = new Map(); const vote = (p, n) => { for (const i of count.get(p) ?? []) if ((count.get(p)?.size ?? 9) < SHARED_FROM) near.set(i, (near.get(i) ?? 0) + n); };
      for (const p of new Set([...(linkedTo.get(f) ?? []), ...(graph.importsOf.get(f) ?? [])])) vote(p, 2); for (const p of inFolder.get(posix.dirname(f)) ?? []) if (p !== f) vote(p, 1);
      const best = [...near].sort((a, b) => b[1] - a[1])[0]; out.not_sure[f] = best ? { suggest: features[best[0]].name } : {};
    }
  }
  return {
    made: new Date().toISOString(), ways,
    features: features.map((f) => ({ name: f.name, ...(f.from ? { from: f.from } : {}), ...(f.who ? { who: f.who } : {}), ...(f.what ? { what: f.what } : {}), ways: f.ways, tables: [...f.tables].map(([t, x]) => ({ table: t, does: [...x.does].join(', '), file: x.file, line: x.line })), files: [...f.files].map(([p, by]) => ({ file: p, in: count.get(p).size, ...(by ? { by } : { start: true }) })).sort((a, b) => a.in - b.in || a.file.localeCompare(b.file)) })),
    ...out,
  };
}
const map2 = (project, graph, kindOf) => new Set([...kindOf.keys(), ...(kindOf.unsure ?? []), ...graph.files.map((f) => f.path)]);

/** What usually changed together with a feature, from the git history, and that the code does not show. */
function addHistory(project, r, kinds) {
  const h = readHistory(project), skip = new Set(['Settings', 'Documents', 'Content'].flatMap((k) => kinds?.groups?.[k] ?? [])), known = new Set([...Object.values(kinds?.groups ?? {}).flat(), ...Object.keys(kinds?.not_sure ?? {})]), history = { read: h.read, learned_from: h.commits.length, ...(h.short ? { short: true } : {}), ...(h.why ? { why: h.why } : {}) };
  if (h.why) return { ...r, history };
  const partners = learn(h, (f) => known.has(f) && !skip.has(f)), byId = new Map(r.ways.map((w) => [w.id, w])), pairs = {};
  for (const f of known) if (!skip.has(f)) { const l = partners(f).slice(0, 8); if (l.length) pairs[f] = l.map(({ file, times, of, ids }) => ({ file, times, of, ids })); }
  return { ...r, history, together: pairs, features: r.features.map((f) => { const have = new Set(f.files.map((x) => x.file)), own = [...new Set(f.ways.map((id) => byId.get(id)?.file).filter(Boolean))]; const t = togetherWith(partners, own, have); return t.length ? { ...f, together: t } : f; }) };
}

/** Every file and what it is used by; the list of features comes from the saved one, or from the first proposal. */
export function writeFeatures(project, map = buildMap(project), inventory = takeInventory(project, map)) {
  sortProject(project); const kinds = readJson(at(project, 'kinds.json')), graph = makeGraph(project, map, inventory), ways = findWays(project, map, graph, kinds);
  const saved = readJson(at(project, 'features-list.json')), list = saved ? fromSaved(saved, ways, graph) : { list: draft(ways), left: [], gone: [] };
  const r = { ...addHistory(project, collect(project, graph, ways, list.list, kinds, list.none), kinds), named: Boolean(saved), by_owner: Boolean(saved?.said), new_ways: list.left, gone_ways: list.gone };
  makeFolder(project); saveJson(at(project, 'features.json'), r); const check = checkFeatures(project, at(project, 'features.json')); saveJson(at(project, 'features.json'), { ...r, check }); return { ...r, check };
}

// A way is known by its name and its file, so that a list stays right when the numbers change.
const keyOf = (w) => `${w.kind} ${w.name} ${w.file}`;
function fromSaved(saved, ways, graph) {
  const by = new Map(ways.map((w) => [keyOf(w), w.id])), used = new Set(), gone = [];
  const list = saved.features.map((f) => ({ name: f.name, who: f.who, what: f.what, ...(f.from ? { from: f.from.filter((s) => graph.here.has(s.split('#')[0]) && graph.find(...s.split('#'))) } : {}), ways: f.ways.flatMap((k) => { if (by.has(k)) { used.add(by.get(k)); return [by.get(k)]; } gone.push(k); return []; }) })).filter((f) => f.ways.length);
  const none = new Set((saved.none ?? []).map((x) => x.way)); return { list, gone, none: ways.filter((w) => none.has(keyOf(w))).map((w) => w.id), left: ways.filter((w) => !used.has(w.id) && !none.has(keyOf(w))).map((w) => w.id) };
}

/** Takes over a list of features: [{ name, who, what, ways: [numbers] }], and { none: [{ way, why }] } for ways that are no feature. */
export function takeList(project, file, said) {
  const r = readJson(at(project, 'features.json')); if (!r) throw new Error('Run features.js PROJECT ways first.');
  const given = JSON.parse(fs.readFileSync(file, 'utf8')), byId = new Map(r.ways.map((w) => [w.id, w])), wrong = [], used = new Set(), names = new Set(); let graph = null;
  for (const f of given.features ?? []) { if (!(typeof f.name === 'string' && f.name.trim().length > 2)) wrong.push('a feature has no name'); else if (names.has(f.name.trim().toLowerCase())) wrong.push(`"${f.name}" is there twice`); names.add(f.name?.trim().toLowerCase()); if (!Array.isArray(f.ways) || !f.ways.length) wrong.push(`"${f.name}" has no way into the app`); for (const w of f.ways ?? []) { if (!byId.has(w)) wrong.push(`"${f.name}": there is no way ${w}`); used.add(w); } for (const s of f.from ?? []) { const [file, name] = String(s).split('#'); if (!graph) graph = makeGraph(project, buildMap(project), takeInventory(project, buildMap(project))); if (!graph.here.has(file) || !graph.find(file, name)) wrong.push(`"${f.name}": there is no ${name} in ${file}`); } }
  for (const n of given.none ?? []) { if (!byId.has(n.way)) wrong.push(`there is no way ${n.way}`); if (!n.why?.trim()) wrong.push(`way ${n.way} is left out without a reason`); used.add(n.way); }
  const left = r.ways.filter((w) => !used.has(w.id)); if (left.length) wrong.push(`${left.length} ways are in no feature: ${left.slice(0, 12).map((w) => `${w.id} ${w.name}`).join(', ')}`);
  if (wrong.length) throw new Error(`Nothing was kept. ${wrong.slice(0, 15).join('; ')}`);
  const old = readJson(at(project, 'features-list.json'));
  saveJson(at(project, 'features-list.json'), { ...(said || old?.said ? { said: said ?? old.said } : {}), when: new Date().toISOString(), features: given.features.map((f) => ({ name: f.name.trim(), ...(f.who ? { who: f.who } : {}), ...(f.what ? { what: f.what } : {}), ...(f.from?.length ? { from: f.from } : {}), ways: f.ways.map((w) => keyOf(byId.get(w))) })), none: (given.none ?? []).map((n) => ({ way: keyOf(byId.get(n.way)), why: n.why })) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, ...rest] = process.argv.slice(2);
  try {
    if (!where) throw new Error('Usage: features.js PROJECT [ways | list FILE [--said "WORDS"]]');
    const project = fs.realpathSync(where);
    if (rest[0] === 'list') { const i = rest.indexOf('--said'); takeList(project, rest[1], i < 0 ? undefined : rest[i + 1]); }
    const r = writeFeatures(project), byId = new Map(r.ways.map((w) => [w.id, w]));
    if (rest[0] === 'ways') for (const f of r.features) { console.log(`${f.name}:`); for (const id of f.ways) { const w = byId.get(id); console.log(`  ${id} ${w.kind} ${w.name} (${w.file})`); } } else console.log(JSON.stringify({ ways: r.ways.length, features: r.features.length, shared: r.shared.length, whole: r.whole.length, not_sure: Object.keys(r.not_sure).length, tests_open: r.tests_open.length, wrong: r.check.wrong.slice(0, 8) }));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
