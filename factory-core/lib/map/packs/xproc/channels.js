// Message channels between separately running code: every place a message,
// port, window/worker message, Electron IPC message or storage key is sent
// (written) or received (read), with the name it uses.
//
// A first-party wrapper of a raw API (a "messenger" with send/reply) is looked
// through: its callers become the sites, and the wrapper's own internal sites,
// whose names are its parameters, are framing, never channel names.

import { matchParen } from '../../extract.js';
import { stringSpans } from '../../source.js';
import { callArgs, esc, listenerOf, nameOf, objectFields } from './names.js';

// A word each pattern needs, checked first: most files hold none of them.
const HINTS = ['sendMessage', 'onMessage', 'connect', 'onConnect', 'postMessage', 'addEventListener', 'onmessage', 'ipc', 'webContents', 'storage'];
const ANY_HINT = new RegExp(HINTS.join('|'));
// The object a window or worker message API is called on: window-like, worker-like, or neither (a port).
const domTransport = (who) => (!who || /^(?:window|parent|top|opener|contentWindow)$/.test(who) ? 'window' : /^self$|worker/i.test(who) ? 'worker' : null);
const API = '(?:chrome|browser|Browser)';
// One row per raw API: transport, role, pattern ending at the call's "(" (or "="),
// and how the name is read: from the first or second argument, a listener body,
// a port's name, storage keys.
const RAW = [
  ['message', 'send', `\\b${API}\\.runtime\\.sendMessage\\s*\\(`, 'message'],
  ['message', 'send', `\\b${API}\\.tabs\\.sendMessage\\s*\\(`, 'arg1'],
  ['message', 'recv', `\\b${API}\\.runtime\\.onMessage(?:External)?\\.addListener\\s*\\(`, 'listener'],
  ['port', 'send', `\\b${API}\\.(?:runtime|tabs)\\.connect\\s*\\(`, 'port'],
  ['port', 'recv', `\\b${API}\\.runtime\\.onConnect(?:External)?\\.addListener\\s*\\(`, 'listener'],
  // window and worker messages share one API; the object they are called on decides.
  ['dom', 'send', `\\.postMessage\\s*\\(`, 'arg0'],
  ['dom', 'recv', `\\baddEventListener\\s*\\(\\s*(['"])message\\1\\s*,`, 'listener'],
  ['dom', 'recv', `\\.onmessage\\s*=`, 'assign'],
  ['ipc', 'send', `\\bipcRenderer\\.(?:send|invoke|sendSync|sendToHost)\\s*\\(`, 'arg0'],
  ['ipc', 'send', `\\bwebContents\\.send\\s*\\(`, 'arg0'],
  ['ipc', 'recv', `\\bipc(?:Main|Renderer)\\.(?:on|once|handle|handleOnce)\\s*\\(`, 'arg0'],
  ['storage', 'send', `\\b${API}\\.storage\\.(?:local|sync|session|managed)\\.set\\s*\\(`, 'set'],
  ['storage', 'send', `\\b${API}\\.storage\\.(?:local|sync|session|managed)\\.remove\\s*\\(`, 'keys'],
  ['storage', 'recv', `\\b${API}\\.storage\\.(?:local|sync|session|managed)\\.get\\s*\\(`, 'keys'],
  ['storage', 'recv', `\\b${API}\\.storage\\.onChanged\\.addListener\\s*\\(`, 'changes'],
].map(([transport, role, re, how]) => ({ transport, role, re: new RegExp(re, 'g'), how, hint: HINTS.find((h) => re.includes(h)) }));

// Fields of a message object that name it. A port is named only by `name`.
const NAME_FIELDS = ['type', 'topic', 'action', 'method', 'event', 'name', 'target', 'cmd', 'command', 'channel'];
// Wrapper methods, by what the wrapper wraps.
const VERBS = {
  message: { send: ['send', 'request', 'post', 'postMessage', 'sendMessage', 'invoke', 'call', 'broadcast'], recv: ['reply', 'handle', 'listen', 'onMessage', 'subscribe', 'answer'] },
  storage: { send: ['set', 'setItem', 'write', 'save', 'remove', 'removeItem'], recv: ['get', 'getItem', 'read', 'load'] },
};
const VAL = '\'[^\'\\n]*\'|"[^"\\n]*"|`[^`]*`|[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)?';
const NOT_NAMES = /^(?:undefined|null|true|false|\d.*)$/;

// Every channel site in the code files. Site: { file, line, transport, role,
// names: [{ name, basis, from }] } or { ..., dynamic: true }.
export function findSites(S, files, importsOf) {
  const raw = [];
  for (const f of files) raw.push(...rawSites(S, f));

  // Wrappers: files whose raw sites take their name from a parameter, the
  // files those import (types, base classes), and files that forward through
  // them in turn.
  const adapters = new Map(); // file -> transport
  for (const s of raw) if (s.param) adapters.set(s.file, s.transport === 'storage' && adapters.get(s.file) !== 'message' ? 'storage' : 'message');
  for (const [f, t] of [...adapters]) {
    for (const e of importsOf(f)) if (!adapters.has(e)) adapters.set(e, t);
  }
  let wrapped = [];
  for (let round = 0; round < 3; round++) {
    const keys = new Map();
    keys.names = new Set();
    for (const [f, t] of adapters) for (const n of declaredNames(S.src(f)?.code || '')) keys.set(`${f}\0${n}`, t) && keys.names.add(n);
    const defining = new Set(adapters.keys());
    wrapped = files.filter((f) => S.reaches(f, defining)).flatMap((f) => wrapperSites(S, f, keys));
    const forwarders = wrapped.filter((s) => s.param && !adapters.has(s.file));
    if (!forwarders.length) break;
    for (const s of forwarders) adapters.set(s.file, s.transport);
  }
  // Inside a wrapper, unnamed raw sites and names passed in are framing, once
  // anything uses the wrapper with a name.
  const used = wrapped.some((s) => s.names);
  return [...raw, ...wrapped].filter((s) => !(used && s.dynamic && adapters.has(s.file) && (s.param || !s.wrapper)));
}

function rawSites(S, file) {
  const s = S.src(file);
  const out = [];
  if (!ANY_HINT.test(s.code)) return out;
  const present = new Set(HINTS.filter((h) => s.code.includes(h))); // each word looked up once, not once per row
  const quoted = stringSpans(s.code); // API names quoted in a string are text, not calls
  for (const row of RAW) {
    if (!present.has(row.hint)) continue;
    row.re.lastIndex = 0;
    let m;
    while ((m = row.re.exec(s.code))) {
      if (quoted(m.index)) continue;
      const end = m.index + m[0].length;
      let transport = row.transport;
      if (transport === 'dom') {
        const before = s.code.slice(Math.max(0, m.index - 60), m.index);
        const who = (m[0][0] === '.' ? /([\w$]+)\s*\??\s*$/ : /([\w$]+)\s*\??\.\s*$/).exec(before)?.[1];
        transport = who || m[0][0] !== '.' ? domTransport(who) : null;
        if (!transport) continue;
      }
      const site = { file, line: s.lineOf(m.index), transport, role: row.role };
      let text;
      if (row.how === 'assign') text = exprAt(s.code, end);
      else {
        const open = m[0].endsWith('(') ? end - 1 : s.code.lastIndexOf('(', end);
        const { args } = callArgs(s.code, open);
        const pick = row.how === 'arg1' ? args[1] : row.how === 'message' ? args.find((a) => a.text.startsWith('{')) || args[0] : args[0];
        if (row.how === 'port') {
          const n = /\bname\s*(?::\s*([^,}]+))?[,}]/.exec(args.map((a) => a.text).join(','));
          out.push(named(S, file, site, n ? (n[1] ?? 'name') : null));
          continue;
        }
        text = row.role === 'recv' && row.how !== 'keys' && row.how !== 'arg0' ? args.at(-1)?.text : pick?.text;
        if (/^['"]message['"]$/.test(args[0]?.text || '') && args[1]) text = args[1].text;
      }
      out.push(...sitesFor(S, file, site, row.how, text));
    }
  }
  return out;
}

function sitesFor(S, file, site, how, text) {
  if (how === 'listener' || how === 'assign' || how === 'changes') {
    const l = text && listenerOf(S, file, text);
    if (!l) return [{ ...site, dynamic: true }];
    const fields = how === 'changes' ? null : site.transport === 'port' ? ['name'] : NAME_FIELDS;
    return [checks(S, l, fields, site)];
  }
  if (how === 'set' || how === 'keys') {
    const t = (text || '').trim();
    if (!t || /^(?:null|undefined)$/.test(t)) return [{ ...site, dynamic: true }]; // reads or clears every key
    const fields = objectFields(t);
    if (fields) return [merge(site, fields.map((f) => (f.computed ? nameOf(S, file, f.computed) : { names: [{ name: f.key, basis: 'literal' }] })))];
    if (t.startsWith('[')) return [merge(site, t.slice(1, matchParen(t, 0)).split(',').filter((x) => x.trim()).map((x) => nameOf(S, file, x)))];
    return [named(S, file, site, t)];
  }
  const fields = text && objectFields(text);
  if (fields && site.transport !== 'ipc') {
    const parts = fields.filter((f) => NAME_FIELDS.includes(f.key) && f.value).map((f) => prefixed(f.key, nameOf(S, file, f.value)));
    return [parts.length ? merge(site, parts) : { ...site, dynamic: true }];
  }
  return [named(S, file, site, text)];
}

const prefixed = (field, r) => (r.names ? { names: r.names.map((n) => ({ ...n, name: `${field}=${n.name}` })) } : r);
const named = (S, file, site, text) => (text ? merge(site, [nameOf(S, file, text)]) : { ...site, dynamic: true });
function merge(site, results) {
  const names = results.flatMap((r) => r.names || []);
  const dyn = results.find((r) => !r.names);
  if (dyn && !names.length) return { ...site, dynamic: true, param: !!dyn.param };
  return dyn ? { ...site, names, dynamic: true, param: !!dyn.param } : { ...site, names };
}

// Names a listener checks its message against: msg.type === 'x', case 'x',
// msg.type.startsWith('x'), event.data.type, destructured { type }, and
// storage changes.key / changes[KEY] / 'key' in changes. A listener that checks
// no name takes every message: dynamic.
function checks(S, l, fields, site) {
  const { body, param } = l;
  const file = l.file || site.file;
  const results = [];
  const p = param.replace(/^\{\s*/, '');
  const fieldRe = fields ? `(${fields.join('|')})` : `([A-Za-z_$][\\w$]*)`;
  let heads = [];
  if (param.startsWith('{')) {
    for (const d of param.slice(1).split(',')) {
      const [k, alias] = d.split(':').map((x) => x.trim());
      if (fields?.includes(k)) heads.push({ re: `\\b${esc(alias || k)}\\b`, field: k });
    }
  } else if (/^[A-Za-z_$][\w$]*$/.test(p)) {
    const aliases = [...body.matchAll(new RegExp(`\\b(?:const|let)\\s+([\\w$]+)\\s*=\\s*${esc(p)}\\??\\.data\\b`, 'g'))].map((m) => m[1]);
    const head = `(?:${[esc(p) + '(?:\\??\\.data)?', ...aliases.map(esc)].join('|')})\\??\\.${fieldRe}`;
    heads.push({ re: head });
    if (!fields) {
      for (const m of body.matchAll(new RegExp(`(['"])([^'"]+)\\1\\s+in\\s+${esc(p)}\\b`, 'g'))) results.push(nameOf(S, file, `'${m[2]}'`));
      for (const m of body.matchAll(new RegExp(`\\b${esc(p)}\\s*\\[\\s*(${VAL})\\s*\\]`, 'g'))) results.push(nameOf(S, file, m[1]));
      heads = [{ re: `\\b${esc(p)}\\??\\.([A-Za-z_$][\\w$]*)\\b(?!\\s*\\()`, field: '' }];
    }
  }
  for (const h of heads) {
    const field = (m, i) => (h.field ?? m[i]);
    const withField = (f, r) => (fields && site.transport !== 'port' ? prefixed(f, r) : r);
    if (!fields) {
      for (const m of body.matchAll(new RegExp(h.re, 'g'))) if (!/^(?:newValue|oldValue|hasOwnProperty)$/.test(m[1])) results.push(nameOf(S, file, `'${m[1]}'`));
      continue;
    }
    const g = h.field === undefined ? 1 : 0;
    for (const m of body.matchAll(new RegExp(`(?<!typeof\\s+)${h.re}\\s*(?:===|!==|==|!=)\\s*(${VAL})`, 'g'))) results.push(withField(field(m, 1), nameOf(S, file, m[1 + g])));
    for (const m of body.matchAll(new RegExp(`(${VAL})\\s*(?:===|!==|==|!=)\\s*${h.re}\\b`, 'g'))) results.push(withField(field(m, 2), nameOf(S, file, m[1])));
    for (const m of body.matchAll(new RegExp(`${h.re}\\??\\.startsWith\\(\\s*(['"])([^'"]+)\\${1 + g}`, 'g'))) results.push(withField(field(m, 1), { names: [{ name: `${m[2 + g]}*`, basis: 'pattern' }] }));
    for (const m of body.matchAll(new RegExp(`\\bswitch\\s*\\(\\s*${h.re}\\s*\\)\\s*\\{`, 'g'))) {
      const open = m.index + m[0].length - 1;
      const sw = body.slice(open, matchParen(body, open));
      for (const c of caseValues(sw)) results.push(withField(field(m, 1), nameOf(S, file, c)));
    }
  }
  const kept = results.filter((r) => !r.names || r.names.every((n) => !NOT_NAMES.test(n.name.replace(/^\w+=/, ''))));
  return kept.length ? merge(site, kept) : { ...site, dynamic: true };
}

// `case X:` values at the top level of a switch body (starting at "{").
function caseValues(sw) {
  const out = [];
  let depth = 0;
  for (let i = 0; i < sw.length; i++) {
    const c = sw[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 1 && sw.startsWith('case', i) && !/[\w$]/.test(sw[i - 1] || '')) {
      const m = new RegExp(`^case\\s+(${VAL})\\s*:`).exec(sw.slice(i));
      if (m) out.push(m[1]);
    }
  }
  return out;
}

// `= handler` or `= (e) => { ... }` after an assignment.
function exprAt(code, i) {
  const rest = code.slice(i).trimStart();
  const id = /^[A-Za-z_$][\w$]*(?=\s*[;\n])/.exec(rest);
  if (id) return id[0];
  const open = rest.indexOf('{');
  return open < 0 ? rest.split('\n')[0] : rest.slice(0, matchParen(rest, open) + 1);
}

function declaredNames(code) {
  return [...code.matchAll(/\b(?:const|let|var|function|class|type|interface)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
}

// Names in a file bound to a wrapper: imported from one, made by one
// (`const m = initializeMessenger()`, `new PortMessage()`), typed as one
// (`messenger: Messenger`), or picked between two (`a ? b : c`).
function wrapperBindings(S, file, keys) {
  const s = S.src(file);
  const bound = new Map();
  for (const [local, i] of s.imports) {
    if (!keys.names.has(i.imported) && !S.reexported().has(i.imported) && i.imported !== 'default') continue;
    const o = S.origin(file, local);
    const t = keys.get(`${o.file}\0${o.name}`);
    if (t) bound.set(local, t);
  }
  for (const n of declaredNames(s.code)) if (keys.has(`${file}\0${n}`)) bound.set(n, keys.get(`${file}\0${n}`));
  if (!bound.size) return bound;
  for (let i = 0; i < 2; i++) {
    for (const m of s.code.matchAll(/(?:\b(?:const|let|var)\s+|\bthis\.)([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*(?:await\s+)?(?:new\s+)?([A-Za-z_$][\w$]*)\s*[(<]/g)) if (bound.has(m[2])) bound.set(m[1], bound.get(m[2]));
    for (const m of s.code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n?]*\?\s*([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)/g)) if (bound.has(m[2]) && bound.has(m[3])) bound.set(m[1], bound.get(m[2]));
    for (const m of s.code.matchAll(/\b([A-Za-z_$][\w$]*)\s*\??:\s*([A-Za-z_$][\w$]*)\b(?!\s*[(.])/g)) if (bound.has(m[2]) && !bound.has(m[1])) bound.set(m[1], bound.get(m[2]));
  }
  return bound;
}

function wrapperSites(S, file, keys) {
  const bound = wrapperBindings(S, file, keys);
  if (!bound.size) return [];
  const s = S.src(file);
  const out = [];
  const names = [...bound.keys()].sort().map(esc).join('|');
  const re = new RegExp(`(?<![\\w$])(?:this\\.)?(${names})\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)\\s*(?:<[^>()]*>)?\\s*\\(`, 'g');
  let m;
  while ((m = re.exec(s.code))) {
    const transport = bound.get(m[1]);
    const verbs = VERBS[transport];
    const role = verbs.send.includes(m[2]) ? 'send' : verbs.recv.includes(m[2]) ? 'recv' : null;
    if (!role) continue;
    const { args } = callArgs(s.code, m.index + m[0].length - 1);
    const site = { file, line: s.lineOf(m.index), transport, role, wrapper: true };
    const first = args[0]?.text;
    if (role === 'recv' && first && listenerOf(S, file, first) && !/^['"`]/.test(first)) out.push(checks(S, listenerOf(S, file, first), NAME_FIELDS, site));
    else out.push(...sitesFor(S, file, site, transport === 'storage' ? 'keys' : 'arg0', first));
  }
  return out;
}
