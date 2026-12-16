// Proxy joins: a UI calls `wallet.approveToken()` on an object that forwards
// every property name to another process, which calls the method of the same
// name on its controller. Neither side imports the other's code at runtime;
// the cast type is the join key, and both sides already name it:
//   - `new Proxy({}, { get(_, key) { ... method: key ... } }) as T`, where T
//     maps over `keyof C` (a class), or
//   - a client typed `RouterClient<typeof router>` / `Remote<T>` over a nested
//     router object.
// Members are indexed once per contract (depth-1 class members with the base
// class, or router leaves). A contract is "confirmed" when the receiving side
// dispatches through it (`controller[data.method]` on an instance of C, or
// `new RPCHandler(router)`).

import { matchParen } from '../../extract.js';
import { callArgs, esc, objectFields, skipQuote } from './names.js';

const ID = '[A-Za-z_$][\\w$]*';
const CLIENT_TYPES = 'RouterClient|ContractRouterClient|Remote|CreateTRPCProxyClient';
const MEMBER = /^\s*(?:@[\w$.]+(?:\([^)]*\))?\s*)*(?:(?:public|private|protected|static|readonly|async|override|declare|get|set)\s+)*([A-Za-z_$][\w$]*)\s*[?!]?\s*[=(<:]/;

export function findProxies(S, files) {
  const contracts = new Map(); // contract id -> contract
  const add = (decl, at, kindOfRef) => {
    const c = resolve(S, decl.file, decl.name, kindOfRef);
    if (!c) return null;
    const id = `contract:${c.file}`;
    if (!contracts.has(id)) contracts.set(id, { id, ...c, members: members(S, c), types: [], exports: [], proxies: [] });
    const k = contracts.get(id);
    k.proxies.push(at);
    return k;
  };

  for (const f of files) {
    const s = S.src(f);
    for (const m of s.code.matchAll(/\bnew\s+Proxy\s*\(/g)) {
      const { args, close } = callArgs(s.code, m.index + m[0].length - 1);
      if (!args[1] || !/\bget\b/.test(args[1].text) || !/\bmethod\b/.test(args[1].text)) continue;
      const cast = new RegExp(`^\\s*\\)?\\s*as\\s+(${ID})`).exec(s.code.slice(close + 1));
      if (!cast) continue;
      const k = add({ file: f, name: cast[1] }, `${f}:${s.lineOf(m.index)}`, 'type');
      if (!k) continue;
      k.types.push(S.origin(f, cast[1]));
      const v = new RegExp(`(?:const|let|var)\\s+(${ID})\\s*=\\s*$`).exec(s.code.slice(Math.max(0, m.index - 80), m.index));
      const fac = [...s.code.slice(0, m.index).matchAll(new RegExp(`\\bexport\\s+(?:const|function)\\s+(${ID})`, 'g'))].at(-1);
      if (fac) k.factories = [...(k.factories || []), { file: f, name: fac[1], prop: v?.[1] }];
    }
    if (!/RouterClient|Remote|TRPCProxyClient/.test(s.code)) continue;
    for (const m of s.code.matchAll(new RegExp(`(\\bexport\\s+(?:const|let)\\s+)?\\b(${ID})\\s*:\\s*(?:${CLIENT_TYPES})\\s*<\\s*(typeof\\s+)?(${ID})`, 'g'))) {
      const k = add({ file: f, name: m[4] }, `${f}:${s.lineOf(m.index)}`, m[3] ? 'value' : 'type');
      if (!k) continue;
      k.types.push(S.origin(f, m[4]));
      if (m[1]) k.exports.push({ file: f, name: m[2] });
    }
  }
  const list = [...contracts.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const k of list) {
    k.confirmed = confirm(S, files, k);
    k.calls = calls(S, files, k);
  }
  return list;
}

// The class or router a type (or `typeof value`) stands for: { of, name, file, open }.
function resolve(S, file, name, ref, depth = 0) {
  if (depth > 4) return null;
  const o = S.origin(file, name);
  const s = S.src(o.file);
  if (!s) return null;
  let m;
  if (ref === 'value') {
    m = new RegExp(`\\b(?:const|let)\\s+${esc(o.name)}\\s*(?::[^=]+)?=\\s*\\{`).exec(s.code);
    return m ? { of: 'router', name: o.name, file: o.file, open: m.index + m[0].length - 1 } : null;
  }
  m = new RegExp(`\\bclass\\s+${esc(o.name)}\\b[^{]*\\{`).exec(s.code);
  if (m) return { of: 'class', name: o.name, file: o.file, open: m.index + m[0].length - 1 };
  m = new RegExp(`\\btype\\s+${esc(o.name)}\\s*(?:<[^=]*>)?\\s*=`).exec(s.code);
  if (!m) return null;
  const text = s.code.slice(m.index + m[0].length, m.index + m[0].length + 600);
  if ((m = new RegExp(`\\btypeof\\s+(${ID})`).exec(text))) return resolve(S, o.file, m[1], 'value', depth + 1);
  if ((m = new RegExp(`\\bkeyof\\s+(${ID})`).exec(text))) return resolve(S, o.file, m[1], 'type', depth + 1);
  for (const id of text.split(/[;\n]/)[0].match(new RegExp(`\\b[A-Z][\\w$]*`, 'g')) || []) {
    const r = resolve(S, o.file, id, 'type', depth + 1);
    if (r) return r;
  }
  return null;
}

// path -> { file, line } for every member of the contract.
function members(S, c) {
  const out = new Map();
  if (c.of === 'class') classMembers(S, c.file, c.name, c.open, out, 0);
  else routerMembers(S, c.file, c.open, '', out, 0);
  return out;
}

function classMembers(S, file, name, open, out, depth) {
  const s = S.src(file);
  const close = matchParen(s.code, open);
  const take = (at) => {
    const m = MEMBER.exec(s.code.slice(at, at + 300));
    if (m && m[1] !== 'constructor' && !out.has(m[1])) out.set(m[1], { file, line: s.lineOf(at + m[0].lastIndexOf(m[1])) });
  };
  let d = 0;
  for (let i = open; i < close; i++) {
    const ch = s.code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuote(s.code, i);
      continue;
    }
    if ('([{'.includes(ch)) d++;
    else if (')]}'.includes(ch)) d--;
    if (d !== 1 || !'{;}\n'.includes(ch)) continue;
    take(i + 1);
  }
  // Lines indented like the first member are members too: one unbalanced
  // bracket (a regex literal with "//" reads as a comment) must not hide the rest.
  const first = /\n([ \t]+)\S/.exec(s.code.slice(open, close));
  if (first) for (const m of s.code.slice(open, close).matchAll(new RegExp(`\\n${first[1]}(?=[\\w$@])`, 'g'))) take(open + m.index + 1);
  const base = new RegExp(`\\bclass\\s+${esc(name)}\\s+extends\\s+(${ID})`).exec(s.code);
  if (base && depth < 3) {
    const b = resolve(S, file, base[1], 'type');
    if (b?.of === 'class') classMembers(S, b.file, b.name, b.open, out, depth + 1);
  }
}

// Router leaves: `key: procedure`, `key: os.router(subRouter)`, `key: { ... }`.
// A leaf is defined where its procedure is declared.
function routerMembers(S, file, open, prefix, out, depth) {
  const s = S.src(file);
  const text = s.code.slice(open, matchParen(s.code, open) + 1);
  for (const f of objectFields(text) || []) {
    if (!f.key || !f.value) continue;
    const at = { file, line: s.lineOf(open + 1 + f.offset) };
    const v = f.value.trim();
    const sub = new RegExp(`\\.router\\(\\s*(${ID})\\s*\\)\\s*$`).exec(v) || new RegExp(`^(${ID})$`).exec(v);
    if (v.startsWith('{') && depth < 4) {
      routerMembers(S, file, s.code.indexOf('{', open + 1 + f.offset), `${prefix}${f.key}.`, out, depth + 1);
      continue;
    }
    if (sub) {
      const r = resolve(S, file, sub[1], 'value');
      if (r && depth < 4) {
        routerMembers(S, r.file, r.open, `${prefix}${f.key}.`, out, depth + 1);
        continue;
      }
      const o = S.origin(file, sub[1]);
      const d = S.src(o.file) && new RegExp(`\\b(?:const|let|function)\\s+${esc(o.name)}\\b`).exec(S.src(o.file).code);
      if (d) {
        out.set(prefix + f.key, { file: o.file, line: S.src(o.file).lineOf(d.index) });
        continue;
      }
    }
    out.set(prefix + f.key, at);
  }
}

// Where the receiving side dispatches through the contract, or null.
function confirm(S, files, k) {
  for (const f of files) {
    const s = S.src(f);
    // What each pattern must hold, found far faster than the pattern itself.
    if (k.of === 'class' ? !/method\s*\]/.test(s.code) : !s.code.includes('andler')) continue;
    const re = k.of === 'class'
      ? new RegExp(`\\(?(${ID})(?:\\s+as\\s+\\w+\\))?\\s*\\[\\s*(?:${ID}\\??\\.)*method\\s*\\]`, 'g')
      : new RegExp(`\\b(?:new\\s+)?[\\w$]*[hH]andler\\s*\\(\\s*(${ID})\\b`, 'g');
    for (const m of s.code.matchAll(re)) {
      const o = S.origin(f, m[1]);
      const hit = k.of === 'class'
        ? new RegExp(`\\b${esc(o.name)}\\s*(?::[^=;]+)?=\\s*new\\s+${esc(k.name)}\\s*\\(`).test(S.src(o.file)?.code || '')
        : o.file === k.file && o.name === k.name;
      if (hit) return `${f}:${s.lineOf(m.index)}`;
    }
  }
  return null;
}

// Every call through the contract: { file, line, path, member, basis }.
function calls(S, files, k) {
  const sameType = (f, name) => k.types.some((t) => {
    const o = S.origin(f, name);
    return o.file === t.file && o.name === t.name;
  });
  // Local names of the contract types in a file (most files have none).
  const typeFiles = new Set(k.types.map((t) => t.file));
  // An import can only be the type if it imports that name (or a default).
  const typeNames = new Set([...k.types.map((t) => t.name), 'default']);
  const typesIn = (f) => {
    if (!k.types.some((t) => S.src(f).code.includes(t.name)) || !S.reaches(f, typeFiles)) return [];
    const imported = [...S.src(f).imports].filter(([, i]) => typeNames.has(i.imported) || S.reexported().has(i.imported)).map(([local]) => local);
    return [...imported, ...k.types.filter((t) => t.file === f).map((t) => t.name)].filter((n) => sameType(f, n));
  };
  const isExport = (o) => k.exports.some((e) => e.file === o.file && e.name === o.name);

  // Exports holding the proxy: `export const wallet = client.wallet` where
  // client = createWallet(...), and values derived from one (`utils(client)`).
  for (const fac of k.factories || []) {
    const home = new Set([fac.file]);
    for (const f of files.filter((x) => S.reaches(x, home))) {
      const s = S.src(f);
      for (const [local] of s.imports) {
        const o = S.origin(f, local);
        if (o.file !== fac.file || o.name !== fac.name) continue;
        for (const v of s.code.matchAll(new RegExp(`\\b(?:const|let)\\s+(${ID})\\s*=\\s*${esc(local)}\\s*\\(`, 'g'))) {
          for (const e of s.code.matchAll(new RegExp(`\\bexport\\s+const\\s+(${ID})\\s*=\\s*${esc(v[1])}\\.${esc(fac.prop || '')}\\b`, 'g'))) k.exports.push({ file: f, name: e[1] });
        }
      }
    }
  }
  for (const e of [...k.exports]) {
    for (const m of S.src(e.file).code.matchAll(new RegExp(`\\bexport\\s+const\\s+(${ID})\\s*=\\s*[\\w$.]+\\(\\s*${esc(e.name)}\\b`, 'g'))) k.exports.push({ file: e.file, name: m[1] });
  }
  // Hooks returning the contract type: `const useWallet = () => x as T`.
  const hooks = [];
  const types = new Map(files.map((f) => [f, typesIn(f)]));
  for (const f of files) {
    const s = S.src(f);
    if (!types.get(f).length) continue;
    for (const m of s.code.matchAll(new RegExp(`\\b(?:const|let)\\s+(${ID})\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*(?::\\s*(${ID}))?\\s*=>([^;]{0,300})`, 'g'))) {
      const cast = new RegExp(`\\bas\\s+(${ID})\\s*\\)*\\s*$`).exec(m[3].trim().replace(/;$/, ''));
      if ((m[2] && sameType(f, m[2])) || (cast && sameType(f, cast[1]))) hooks.push({ file: f, name: m[1] });
    }
  }

  const bound = new Map(); // file -> Set of names
  const exportFiles = new Set(k.exports.map((e) => e.file));
  const hookFiles = new Set(hooks.map((h) => h.file));
  const hookIds = new Set([...hooks.map((h) => h.name), 'default']);
  for (const f of files) {
    const s = S.src(f);
    const names = new Set();
    const exportNames = new Set(k.exports.map((e) => e.name));
    if (k.exports.some((e) => s.code.includes(e.name)) && S.reaches(f, exportFiles)) for (const [local, i] of s.imports) if ((exportNames.has(i.imported) || i.imported === 'default' || S.reexported().has(i.imported)) && isExport(S.origin(f, local))) names.add(local);
    for (const e of k.exports) if (e.file === f) names.add(e.name);
    const local = types.get(f);
    if (local.length) for (const m of s.code.matchAll(new RegExp(`\\b(${ID})\\s*\\??:\\s*(?:[\\w$.]+\\s*<\\s*(?:typeof\\s+)?)?(?:${local.map(esc).join('|')})\\b`, 'g'))) names.add(m[1]);
    const hookNames = !hooks.some((h) => s.code.includes(h.name)) || !S.reaches(f, hookFiles) ? [] : [...s.imports].filter(([, i]) => hookIds.has(i.imported) || S.reexported().has(i.imported)).map(([n]) => n).filter((n) => hooks.some((h) => { const o = S.origin(f, n); return h.file === o.file && h.name === o.name; }));
    if (hookNames.length) for (const m of s.code.matchAll(new RegExp(`\\b(?:const|let)\\s+(${ID})\\s*=\\s*(?:${hookNames.map(esc).join('|')})\\s*\\(`, 'g'))) names.add(m[1]);
    if (names.size) bound.set(f, names);
  }
  // A name that holds the proxy in two or more files may be bound by name
  // alone elsewhere (an untyped parameter), but then only to real members.
  const count = new Map();
  for (const names of bound.values()) for (const n of names) count.set(n, (count.get(n) || 0) + 1);
  const byName = [...count].filter(([, c]) => c >= 2).map(([n]) => n);

  const out = [];
  const isNamespace = (p) => [...k.members.keys()].some((m) => m.startsWith(p + '.'));
  for (const f of files) {
    const s = S.src(f);
    const strong = bound.get(f) || new Set();
    const weak = byName.filter((n) => !strong.has(n) && s.code.includes(n) && !declaresOther(s, n));
    // A property with the proxy's name (`state.app.wallet.x()`) is bound by name too.
    const props = byName.filter((n) => s.code.includes(`.${n}`));
    const all = [...new Set([...strong, ...weak, ...props])];
    if (!all.length) continue;
    const re = new RegExp(`(?:(\\.)\\s*|(?<![\\w$.]))(${all.map(esc).join('|')})\\s*\\??\\.\\s*(${ID})((?:\\s*\\??\\.\\s*${ID})*)\\s*(?:<[^>()]*>)?\\s*(\\()?`, 'g');
    for (const raw of s.code.matchAll(re)) {
      if (!raw[1] && !strong.has(raw[2]) && !weak.includes(raw[2])) continue;
      const m = [raw[0], ...raw.slice(2)];
      m.index = raw.index;
      const basis = !raw[1] && strong.has(m[1]) ? 'contract' : 'name';
      const line = s.lineOf(m.index);
      if (k.of === 'class') {
        if (m[3] || !m[4]) continue;
        if (k.members.has(m[2])) out.push({ file: f, line, path: m[2], member: true, basis });
        else if (basis === 'contract') out.push({ file: f, line, path: m[2], member: false, basis });
        continue;
      }
      const segs = [m[2], ...m[3].split('.').map((x) => x.replace(/[\s?]/g, '')).filter(Boolean)];
      let hit = null;
      for (let n = segs.length; n > 0 && !hit; n--) if (k.members.has(segs.slice(0, n).join('.'))) hit = segs.slice(0, n).join('.');
      if (hit) out.push({ file: f, line, path: hit, member: true, basis });
      else if (basis === 'contract' && (segs.length > 1 ? isNamespace(segs.slice(0, -1).join('.')) : !!m[4])) out.push({ file: f, line, path: segs.join('.'), member: false, basis });
    }
  }
  return out;
}

// The file gives the name another meaning: imports it, assigns it, or types it.
function declaresOther(s, n) {
  return s.imports.has(n) || new RegExp(`\\b(?:const|let|var)\\s+${esc(n)}\\s*=|\\b${esc(n)}\\s*\\??:\\s*[A-Za-z_$]`).test(s.code);
}
