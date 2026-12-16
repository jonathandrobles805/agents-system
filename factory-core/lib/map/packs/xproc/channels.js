// Message channels between separately running code: every place a message,
// port, port message, window/worker message, Electron IPC message, storage key
// or method called by name is sent (written) or received (read), with the
// name it uses.
//
// A first-party wrapper of a raw API (a "messenger" with send/reply) is looked
// through: its callers become the sites, and the wrapper's own internal sites,
// whose names are its parameters, are framing, never channel names.

import { matchParen } from '../../extract.js';
import { stringSpans } from '../../source.js';
import { callArgs, enclosingFunction, esc, listenerOf, nameOf, spreadFields } from './names.js';

// The object a postMessage / message listener is called on decides the
// transport: window-like, worker-like, or else a port (runtime.Port, MessagePort).
const domTransport = (who) => (!who || /^(?:parent|top|opener)$|window|frame/i.test(who) ? 'window' : /^self$|worker|client|controller/i.test(who) ? 'worker' : 'port-message');
// Any object may hold the extension API (`chrome`, `browser`, `this.extension`,
// `browserApi`), and any step may be optional (`chrome?.runtime?.sendMessage?.(`).
const D = '\\s*\\??\\.\\s*';
const C = '\\s*(?:\\?\\.)?\\s*\\(';
const ID = '[A-Za-z_$][\\w$]*';
// One row per raw API: transport, role, pattern ending at the call's "(" (or "="),
// how the name is read (first or second argument, a listener body, a port's
// name, storage keys, a computed member), and a word the pattern needs,
// checked first: most files hold none of them.
const RAW = [
  ['message', 'send', `\\bruntime${D}sendMessage${C}`, 'message', 'sendMessage'],
  ['message', 'send', `\\btabs${D}sendMessage${C}`, 'arg1', 'sendMessage'],
  ['message', 'recv', `\\bruntime${D}onMessage(?:External)?${D}addListener${C}`, 'listener', 'onMessage'],
  ['port', 'send', `\\b(?:runtime|tabs)${D}connect${C}`, 'port', 'connect'],
  ['port', 'recv', `\\bruntime${D}onConnect(?:External)?${D}addListener${C}`, 'listener', 'onConnect'],
  // window, worker and port messages share one API; the object they are called on decides.
  ['dom', 'send', `\\??\\.\\s*postMessage${C}`, 'arg0', 'postMessage'],
  ['dom', 'recv', `\\baddEventListener\\s*\\(\\s*(['"])message\\1\\s*,`, 'listener', 'addEventListener'],
  ['dom', 'recv', `\\.onmessage\\s*=`, 'assign', 'onmessage'],
  ['port-message', 'recv', `(?<!\\bruntime\\s*\\??\\s*)\\??\\.\\s*onMessage${D}addListener${C}`, 'listener', 'onMessage'],
  ['ipc', 'send', `\\bipcRenderer\\.(?:send|invoke|sendSync|sendToHost)\\s*\\(`, 'arg0', 'ipc'],
  ['ipc', 'send', `\\bwebContents\\.send\\s*\\(`, 'arg0', 'webContents'],
  ['ipc', 'recv', `\\bipc(?:Main|Renderer)\\.(?:on|once|handle|handleOnce)\\s*\\(`, 'arg0', 'ipc'],
  ['storage', 'send', `\\bstorage${D}(?:local|sync|session|managed)${D}set${C}`, 'set', 'storage'],
  ['storage', 'send', `\\bstorage${D}(?:local|sync|session|managed)${D}remove${C}`, 'keys', 'storage'],
  ['storage', 'recv', `\\bstorage${D}(?:local|sync|session|managed)${D}get${C}`, 'keys', 'storage'],
  ['storage', 'recv', `\\bstorage${D}onChanged${D}addListener${C}`, 'changes', 'storage'],
  // A method called by a name passed in (`background[method](...)` on a
  // module-level connection), and one picked by a message's method (`api[data.method]`).
  ['rpc', 'send', `\\b(${ID})\\s*\\[\\s*(${ID})\\s*\\]\\s*\\(`, 'dispatch', ']('],
  ['rpc', 'recv', `\\b${ID}\\s*\\[\\s*(?:${ID}\\s*\\??\\.\\s*)+method\\s*\\]`, 'dispatch', 'method]'],
].map(([transport, role, re, how, hint]) => ({ transport, role, re: new RegExp(re, 'g'), how, hint }));
const HINTS = [...new Set(RAW.map((r) => r.hint))];

// Fields of a message object that name it. A port is named only by `name`.
const NAME_FIELDS = ['type', 'topic', 'action', 'method', 'event', 'name', 'target', 'cmd', 'command', 'channel', 'message'];
// Wrapper methods, by what the wrapper wraps.
const VERBS = {
  message: { send: ['send', 'request', 'post', 'postMessage', 'sendMessage', 'invoke', 'call', 'broadcast'], recv: ['reply', 'handle', 'listen', 'onMessage', 'subscribe', 'answer'] },
  storage: { send: ['set', 'setItem', 'write', 'save', 'remove', 'removeItem'], recv: ['get', 'getItem', 'read', 'load'] },
  rpc: { send: [], recv: [] },
};
const VAL = '\'[^\'\\n]*\'|"[^"\\n]*"|`[^`]*`|[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)?';
const NOT_NAMES = /^(?:undefined|null|true|false|\d.*)$/;
const MAX_COMBINATIONS = 64;

// Every channel site in the code files. Site: { file, line, transport, role,
// names: [{ name, basis, from, keys? }] } or { ..., dynamic: true }. A name of
// several fields (`event=x&target=y`) lists them in `keys`.
export function findSites(S, files, importsOf) {
  const raw = [];
  for (const f of files) raw.push(...rawSites(S, f));

  // Wrappers: files whose raw sites take their name from a parameter, the
  // files those import (types, base classes), and files that forward through
  // them in turn. Each traces back to one wrapper (its root: the file, or the
  // plain function the site is in), which tells what field its callers' names
  // go under (`send(topic) { ...({ topic }) }`).
  const adapters = new Map(); // file -> { transport, root }
  const fields = new Map(); // root -> Map field -> fixed names
  // Window and worker messengers share one name space; ports, storage and rpc keep theirs.
  const norm = (t) => (t === 'window' || t === 'worker' ? 'message' : t);
  const bare = new Map(); // `${file}\0${function}` -> { transport, role, root }
  // The plain function a site's parameter belongs to: callers call it bare.
  const ownFunction = (s) => {
    const fn = enclosingFunction(S.src(s.file).code, s.index);
    return fn && new RegExp(`(?<![\\w$])${esc(s.param)}(?![\\w$])`).test(fn.params) ? `${s.file}\0${fn.name}` : null;
  };
  const params = raw.filter((s) => s.param);
  for (const s of params) {
    const t = norm(s.transport);
    const a = adapters.get(s.file);
    adapters.set(s.file, { transport: a && a.transport !== t ? 'message' : t, root: s.file });
    s.root = ownFunction(s) || s.file;
    if (s.root !== s.file) bare.set(s.root, { transport: t, role: s.role, root: s.root });
    // The field, and the fields the wrapper fixes itself ({ target: 'bg', action }).
    // (A method is also reached through its object: `messenger.send('x')`, root the file.)
    for (const r of new Set([s.root, s.file])) if (s.field) (fields.get(r) || fields.set(r, new Map()).get(r)).set(s.field, s.names || []);
  }
  for (const [f, a] of [...adapters]) {
    for (const e of importsOf(f)) if (!adapters.has(e)) adapters.set(e, a);
  }
  let wrapped = [];
  for (let round = 0; round < 3; round++) {
    const keys = new Map(bare);
    keys.names = new Set();
    keys.bare = new Map();
    for (const [k, a] of bare) {
      const [f, n] = k.split('\0');
      keys.names.add(n);
      (keys.bare.get(f) || keys.bare.set(f, []).get(f)).push([n, a]);
    }
    for (const [f, a] of adapters) for (const n of declaredNames(S.src(f)?.code || '')) if (!keys.has(`${f}\0${n}`)) keys.set(`${f}\0${n}`, a) && keys.names.add(n);
    const defining = new Set(adapters.keys());
    wrapped = files.filter((f) => S.reaches(f, defining)).flatMap((f) => wrapperSites(S, f, keys, fields));
    const forwarders = wrapped.filter((s) => s.param && !adapters.has(s.file));
    if (!forwarders.length) break;
    for (const s of forwarders) {
      s.root = s.via;
      adapters.set(s.file, { transport: s.transport, root: s.via });
      const fn = ownFunction(s);
      if (fn) bare.set(fn, { transport: s.transport, role: s.role, root: s.via });
    }
  }
  // Inside a wrapper, unnamed raw sites and names passed in are framing, once
  // anything uses that wrapper with a name.
  const used = new Set(wrapped.filter((s) => s.names).map((s) => s.via));
  // A port name passed in (`connect(name)`) is not what the wrapper's message verbs name: it stays.
  return [...raw, ...wrapped].filter((s) => !(s.dynamic && (s.param ? s.transport !== 'port' && (used.has(s.root ?? s.via) || used.has(s.file)) : !s.wrapper && used.has(adapters.get(s.file)?.root))));
}

function rawSites(S, file) {
  const s = S.src(file);
  const out = [];
  const present = new Set(HINTS.filter((h) => s.code.includes(h))); // each word looked up once, not once per row
  if (!present.size) return out;
  const quoted = stringSpans(s.code); // API names quoted in a string are text, not calls
  const accepts = []; // onConnect listeners here: which ports a `port.onMessage` inside one belongs to
  for (const row of RAW) {
    if (!present.has(row.hint)) continue;
    row.re.lastIndex = 0;
    let m;
    while ((m = row.re.exec(s.code))) {
      if (quoted(m.index)) continue;
      const end = m.index + m[0].length;
      let transport = row.transport;
      const before = s.code.slice(Math.max(0, m.index - 60), m.index);
      const who = (/^[.?]/.test(m[0]) ? /([\w$]+)\s*\??\s*$/ : /([\w$]+)\s*\??\.\s*$/).exec(before)?.[1];
      if (transport === 'dom') transport = domTransport(who);
      const site = { file, line: s.lineOf(m.index), index: m.index, transport, role: row.role };
      if (row.how === 'dispatch') {
        if (row.role === 'recv') out.push({ ...site, dynamic: true });
        else if (new RegExp(`^(?:export\\s+)?(?:let|var|const)\\s+${esc(m[1])}\\b`, 'm').test(s.code)) {
          // The key is a parameter, or a local made from one (`const method = a ? 'x' : param`).
          const fn = enclosingFunction(s.code, m.index);
          const isParam = (x) => fn && new RegExp(`(?<![\\w$])${esc(x)}(?![\\w$])`).test(fn.params);
          const made = new RegExp(`\\b(?:const|let)\\s+${esc(m[2])}\\s*(?::[^=]+)?=\\s*([^;]*)`).exec(s.code)?.[1].match(/[A-Za-z_$][\w$]*/g) || [];
          const param = isParam(m[2]) ? m[2] : made.find(isParam);
          if (param) out.push({ ...site, dynamic: true, param });
        }
        continue;
      }
      const port = transport === 'port-message' ? portOf(S, file, who, m.index, accepts) : null;
      let text;
      if (row.how === 'assign') text = exprAt(s.code, end);
      else {
        const open = m[0].endsWith('(') ? end - 1 : s.code.lastIndexOf('(', end);
        const { args, close } = callArgs(s.code, open);
        const pick = row.how === 'arg1' ? args[1] : row.how === 'message' ? args.find((a) => a.text.startsWith('{')) || args[0] : args[0];
        if (row.how === 'port') {
          const n = /\bname\s*(?::\s*([^,}]+))?[,}]/.exec(args.map((a) => a.text).join(','));
          out.push(named(S, file, site, n ? (n[1] ?? 'name') : null));
          continue;
        }
        text = row.role === 'recv' && row.how !== 'keys' && row.how !== 'arg0' ? args.at(-1)?.text : pick?.text;
        if (/^['"]message['"]$/.test(args[0]?.text || '') && args[1]) text = args[1].text;
        if (transport === 'port' && row.role === 'recv') {
          const r = sitesFor(S, file, site, row.how, text)[0];
          accepts.push({ start: m.index, end: close, param: text && listenerOf(S, file, text)?.param, names: r.names });
          out.push(r);
          continue;
        }
      }
      out.push(...sitesFor(S, file, site, row.how, text, port));
    }
  }
  return out;
}

// The port a port message travels on: `port = chrome.runtime.connect({ name })`
// in this file, or the onConnect listener around it; else any port ("port=*").
function portOf(S, file, who, i, accepts) {
  const code = S.src(file).code;
  const c = who && new RegExp(`(?<![\\w$])${esc(who)}\\s*(?::[^=;]+)?=\\s*(?:await\\s+)?[\\w$.?]*\\bconnect\\s*\\(\\s*(?:[^,(){}]*,\\s*)?\\{[^}]*?\\bname\\s*:\\s*(${VAL})`).exec(code);
  const a = !c && accepts.find((x) => x.start < i && i < x.end && (!who || x.param === who));
  // Inside `if (port.name === 'x') { ... }` it is port x.
  const inside = a?.param && [...code.slice(a.start, i).matchAll(new RegExp(`\\bif\\s*\\(\\s*${esc(a.param)}\\??\\.name\\s*===?\\s*(${VAL})\\s*\\)\\s*`, 'g'))].filter((m) => {
    const from = a.start + m.index + m[0].length;
    return i < (code[from] === '{' ? matchParen(code, from) : code.indexOf('\n', from));
  }).at(-1);
  const r = c ? nameOf(S, file, c[1]) : inside ? nameOf(S, file, inside[1]) : a;
  return r?.names ? { names: r.names.map((n) => ({ ...n, name: `port=${n.name}` })) } : { names: [{ name: 'port=*', basis: 'pattern' }] };
}

function sitesFor(S, file, site, how, text, port) {
  const extra = port ? [port] : [];
  if (how === 'listener' || how === 'assign' || how === 'changes') {
    const l = text && listenerOf(S, file, text);
    if (!l) return [finish(site, combos(extra).names, {})];
    const fields = how === 'changes' ? null : site.transport === 'port' ? ['name'] : NAME_FIELDS;
    return [checks(S, l, fields, site, extra)];
  }
  if (how === 'set' || how === 'keys') {
    const t = (text || '').trim();
    if (!t || /^(?:null|undefined)$/.test(t)) return [{ ...site, dynamic: true }]; // reads or clears every key
    const fields = spreadFields(S, file, t);
    if (fields) return [merge(site, fields.map((f) => (f.spread ? { dynamic: true } : f.computed ? nameOf(S, f.file, f.computed) : { names: [{ name: f.key, basis: 'literal' }] })))];
    if (t.startsWith('[')) return [merge(site, t.slice(1, matchParen(t, 0)).split(',').filter((x) => x.trim()).map((x) => nameOf(S, file, x)))];
    return [named(S, file, site, t)];
  }
  const fields = text && site.transport !== 'ipc' && spreadFields(S, file, text);
  if (fields) {
    const parts = fields.filter((f) => NAME_FIELDS.includes(f.key) && f.value).map((f) => prefixed(f.key, nameOf(S, f.file, f.value), f.value));
    // A spread of what is not a constant object may hold any field: the name is unknown.
    const spread = fields.some((f) => f.spread) ? [{ dynamic: true }] : [];
    const c = combos([...parts, ...extra, ...spread]);
    return [finish(site, c.names, c.dyn)];
  }
  if (!port) return [named(S, file, site, text)];
  const c = combos([text ? nameOf(S, file, text) : { dynamic: true }, port]);
  return [finish(site, c.names, c.dyn)];
}

// A name passed in under a field (`{ topic }`) tells a wrapper's callers that field.
const prefixed = (field, r, value) => (r.names ? { names: r.names.map((n) => ({ ...n, name: `${field}=${n.name}` })) } : r.param && new RegExp(`^${ID}$`).test((value || '').trim()) ? { ...r, field } : r);
const named = (S, file, site, text) => (text ? merge(site, [nameOf(S, file, text)]) : { ...site, dynamic: true });
const merge = (site, results) => finish(site, results.flatMap((r) => r.names || []), results.find((r) => !r.names));
function finish(site, names, dyn) {
  if (!dyn && names.length) return { ...site, names };
  const d = { ...site, dynamic: true, param: dyn?.param || false, ...(dyn?.field ? { field: dyn.field } : {}) };
  return names.length ? { ...d, names } : d;
}

// Fields that must all hold at once: one name per combination of the values
// each can have, its fields sorted (`event=a&target=bg`). A name of nothing
// but "any port" names nothing.
function combos(results) {
  const known = results.filter((r) => r.names);
  let alts = [[]];
  for (const r of known) alts = alts.flatMap((a) => r.names.map((n) => [...a, n])).slice(0, MAX_COMBINATIONS);
  const names = known.length ? alts.map(join).filter((n) => !(n.keys || [n.name]).every((k) => k.endsWith('=*'))) : [];
  return { names, dyn: results.find((r) => !r.names) };
}
function join(ns) {
  if (ns.length === 1) return ns[0];
  const keys = ns.map((n) => n.name).sort();
  const basis = ['pattern', 'value-set'].find((b) => ns.some((n) => n.basis === b)) || ns[0].basis;
  const from = ns.find((n) => n.from)?.from;
  return { name: keys.join('&'), keys, basis, ...(from ? { from } : {}) };
}

// Names a listener checks its message against: msg.type === 'x', case 'x',
// msg.type.startsWith('x'), event.data.type, destructured { type }, and
// storage changes.key / changes[KEY] / 'key' in changes. Checks joined by &&
// must all hold; a guard (`if (msg.target !== 'x') return;`) holds for every
// other check. A listener that checks no name takes every message: dynamic,
// unless `extra` (its port) names it.
function checks(S, l, fields, site, extra = []) {
  const { body, param } = l;
  const file = l.file || site.file;
  const results = [];
  const hits = []; // { at, end, r, guard, sw }
  const p = param.replace(/^\{\s*/, '');
  const fieldRe = fields ? `(${fields.join('|')})` : `([A-Za-z_$][\\w$]*)`;
  let heads = [];
  if (param.startsWith('{')) {
    for (const d of param.slice(1, param.lastIndexOf('}')).split(',')) {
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
  const real = (r) => !r.names || r.names.every((n) => !NOT_NAMES.test(n.name));
  for (const h of heads) {
    if (!fields) {
      for (const m of body.matchAll(new RegExp(h.re, 'g'))) if (!/^(?:newValue|oldValue|hasOwnProperty)$/.test(m[1])) results.push(nameOf(S, file, `'${m[1]}'`));
      continue;
    }
    const g = h.field === undefined ? 1 : 0;
    const hit = (m, f, value, extraHit) => {
      const r = nameOf(S, file, value);
      if (real(r)) hits.push({ at: m.index, end: m.index + m[0].length, r: site.transport !== 'port' ? prefixed(h.field ?? f, r, value) : r, ...extraHit });
    };
    // `if (a !== x || b !== y) return;`: each holds for the rest of the listener.
    const guard = (m) => {
      const after = body.slice(m.index + m[0].length, m.index + m[0].length + 400);
      const r = /\)\s*(?:\{\s*)?return\b/.exec(after);
      const between = r ? after.slice(0, r.index) : '&&';
      return !/&&|[;{}]/.test(between) && (!between.trim() || /^\s*\|\|/.test(between) || /^[\s)]*$/.test(between));
    };
    for (const m of body.matchAll(new RegExp(`(?<!typeof\\s+)${h.re}\\s*(===|!==|==|!=)\\s*(${VAL})`, 'g'))) hit(m, m[1], m[2 + g], { guard: m[1 + g][0] === '!' && guard(m) });
    for (const m of body.matchAll(new RegExp(`(${VAL})\\s*(===|!==|==|!=)\\s*${h.re}\\b`, 'g'))) hit(m, m[3], m[1], { guard: m[2][0] === '!' && guard(m) });
    for (const m of body.matchAll(new RegExp(`${h.re}\\??\\.startsWith\\(\\s*(['"])([^'"]+)\\${1 + g}`, 'g'))) {
      const r = { names: [{ name: `${m[2 + g]}*`, basis: 'pattern' }] };
      hits.push({ at: m.index, end: m.index + m[0].length, r: site.transport !== 'port' ? prefixed(h.field ?? m[1], r) : r });
    }
    for (const m of body.matchAll(new RegExp(`\\bswitch\\s*\\(\\s*${h.re}\\s*\\)\\s*\\{`, 'g'))) {
      const open = m.index + m[0].length - 1;
      for (const c of caseValues(body.slice(open, matchParen(body, open)))) hit(m, m[1], c, { sw: true });
    }
  }
  if (!fields) {
    const kept = results.filter(real);
    return kept.length ? merge(site, kept) : { ...site, dynamic: true };
  }
  hits.sort((a, b) => a.at - b.at);
  // Checks joined by && hold together; `a === x || a === y` (or `a !== x &&
  // a !== y`) on one field is one check with either value.
  const fieldOf = (h) => h.r.names?.[0]?.name.split('=')[0];
  const groups = [];
  for (const h of hits) {
    const last = groups.at(-1);
    const op = last && !h.sw && !last.sw && /^[\s()]*(&&|\|\|)[\s(]*$/.exec(body.slice(last.end, h.at))?.[1];
    if (op === '&&' || (op === '||' && fieldOf(last.items.at(-1)) === fieldOf(h))) {
      last.items.push(h);
      last.end = h.end;
    } else groups.push({ items: [h], end: h.end, sw: h.sw });
  }
  const isGuard = (g) => g.items.length === 1 && g.items[0].guard;
  const guards = groups.filter(isGuard).map((g) => g.items[0]);
  const rest = groups.filter((g) => !isGuard(g));
  const all = (rest.length ? rest.map((g) => [...g.items, ...guards]) : guards.length ? [guards] : [[]]).map((items) => combos([...oneOf(items.map((i) => i.r)), ...extra]));
  return finish(site, all.flatMap((c) => c.names), all.find((c) => c.dyn)?.dyn);
}

// Checks of the same field are alternatives: their names are one check.
function oneOf(results) {
  const by = new Map();
  for (const r of results) {
    const f = r.names?.[0]?.name.split('=')[0] ?? Symbol('unnamed');
    const prev = by.get(f);
    by.set(f, prev ? { ...prev, names: [...prev.names, ...r.names] } : r);
  }
  return [...by.values()];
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
// (`messenger: Messenger`), or picked between two (`a ? b : c`). Each maps to
// { transport, root, role? }; a role marks a plain function called bare.
function wrapperBindings(S, file, keys) {
  const s = S.src(file);
  const bound = new Map();
  for (const [local, i] of s.imports) {
    if (!keys.names.has(i.imported) && !S.reexported().has(i.imported) && i.imported !== 'default') continue;
    const o = S.origin(file, local);
    const a = keys.get(`${o.file}\0${o.name}`);
    if (a) bound.set(local, a);
  }
  for (const n of declaredNames(s.code)) if (keys.has(`${file}\0${n}`)) bound.set(n, keys.get(`${file}\0${n}`));
  for (const [n, a] of keys.bare.get(file) || []) bound.set(n, a); // methods too: `this.invoke('x')`
  if (!bound.size) return bound;
  // What a plain function returns is its reply, not a wrapper.
  const from = (n) => (bound.get(n)?.role ? undefined : bound.get(n));
  for (let i = 0; i < 2; i++) {
    for (const m of s.code.matchAll(/(?:\b(?:const|let|var)\s+|\bthis\.)([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*(?:await\s+)?(?:new\s+)?([A-Za-z_$][\w$]*)\s*[(<]/g)) if (from(m[2])) bound.set(m[1], from(m[2]));
    for (const m of s.code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n?]*\?\s*([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)/g)) if (from(m[2]) && from(m[3])) bound.set(m[1], from(m[2]));
    for (const m of s.code.matchAll(/\b([A-Za-z_$][\w$]*)\s*\??:\s*([A-Za-z_$][\w$]*)\b(?!\s*[(.])/g)) if (from(m[2]) && !bound.has(m[1])) bound.set(m[1], from(m[2]));
  }
  return bound;
}

// Calls of a wrapper: `messenger.send('x')`, `m.reply('x', cb)`, or a plain
// function `send('x')`. A name gets the field the wrapper puts it under.
function wrapperSites(S, file, keys, fields) {
  const bound = wrapperBindings(S, file, keys);
  if (!bound.size) return [];
  const s = S.src(file);
  const out = [];
  const names = (list) => list.sort().map(esc).join('|');
  const bare = [...bound].filter(([, a]) => a.role).map(([n]) => n);
  // Storage functions that pass a parameter on as the keys (`load(keys) { storage.get(keys) }`).
  const passOn = new Set([...keys].filter(([, a]) => a.role && a.transport === 'storage').map(([k]) => k.split('\0')[1]));
  const calls = [...s.code.matchAll(new RegExp(`(?<![\\w$])(?:this\\.)?(${names([...bound.keys()])})\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)\\s*(?:<[^>()]*>)?\\s*\\(`, 'g'))];
  if (bare.length) calls.push(...s.code.matchAll(new RegExp(`(?:(?<=\\bthis\\.)|(?<![\\w$.]|\\bfunction\\s+))(${names(bare)})\\s*(?:<[^>()]*>)?\\s*\\(`, 'g')));
  for (const m of calls.sort((a, b) => a.index - b.index)) {
    const a = bound.get(m[1]);
    const verbs = VERBS[a.transport] || VERBS.message;
    const role = m[2] === undefined ? a.role : verbs.send.includes(m[2]) ? 'send' : verbs.recv.includes(m[2]) ? 'recv' : null;
    if (!role) continue;
    const { args, close } = callArgs(s.code, m.index + m[0].length - 1);
    if (m[2] === undefined && /^\s*(?::[^{;=]*)?\{/.test(s.code.slice(close + 1, close + 200))) continue; // a method of that name being defined
    const site = { file, line: s.lineOf(m.index), index: m.index, transport: a.transport, role, wrapper: true, via: a.root };
    const first = args[0]?.text;
    // An object given to any other wrapper function is its options (`get({ reportErrors })`), not keys.
    const options = a.transport === 'storage' && first && !passOn.has(m[2] ?? m[1]) && spreadFields(S, file, first);
    const found = options ? [{ ...site, dynamic: true }] : role === 'recv' && first && listenerOf(S, file, first) && !/^['"`]/.test(first)
      ? [checks(S, listenerOf(S, file, first), NAME_FIELDS, site)]
      : sitesFor(S, file, site, a.transport === 'storage' ? 'keys' : 'arg0', first);
    const [field, fixed] = fields.get(a.root)?.size === 1 ? [...fields.get(a.root)][0] : [];
    const put = (n) => (n.keys || n.name.includes('=') ? [n] : combos([{ names: [{ ...n, name: `${field}=${n.name}` }] }, ...(fixed.length ? [{ names: fixed }] : [])]).names);
    for (const f of found) out.push(field && f.names ? { ...f, names: f.names.flatMap(put) } : f);
  }
  return out;
}
