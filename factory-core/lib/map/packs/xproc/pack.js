// xproc: links between separately running parts (extension background, popup,
// content scripts, offscreen pages, Electron processes, workers). They never
// import each other at runtime; they meet on a message name, a port name, a
// storage key or a proxied method. This pack names every such meeting point
// and joins its two sides.
//
// Nodes: entry:<runtime>:<built file>, channel:<transport>:<name>,
// member:<Contract>.<path>, contract:<file>. Every channel and member carries
// a state: paired | sender-only | receiver-only | unknown | ambiguous.
// "unknown" means a site whose name is not literal could be its other side;
// such sites are listed (unknown-name) and every receiver on that transport is
// told how many could reach it. "ambiguous" names (generic words, or more
// than 25 receivers) are listed, never linked.

import { findSites } from './channels.js';
import { findEntries, manifests } from './entries.js';
import { sources } from './names.js';
import { findProxies } from './proxy.js';

const GENERIC = new Set(['message', 'messages', 'request', 'response', 'data', 'event', 'update', 'change', 'default', 'error', 'connect', 'disconnect', 'close', 'open', 'init']);
const MAX_RECEIVERS = 25;
const CONFIDENCE = { literal: 0.9, constant: 0.9, enum: 0.9, 'value-set': 0.8, pattern: 0.7 };
const TYPES = { send: { port: 'connects', storage: 'writes-key' }, recv: { port: 'accepts', storage: 'reads-key' } };
const edgeType = (role, transport) => TYPES[role][transport] || (role === 'send' ? 'sends' : 'receives');

export default {
  id: 'xproc',
  version: 1,
  detect(ctx) {
    const ev = manifests(ctx).map((m) => `${m.file}:manifest_version`);
    for (const f of ctx.files.filter((x) => /(^|\/)package\.json$/.test(x))) {
      try {
        const p = JSON.parse(ctx.read(f) || '{}');
        if (p.dependencies?.electron || p.devDependencies?.electron) ev.push(`${f}:dependencies.electron`);
      } catch {
        // an unreadable package.json proves nothing
      }
    }
    return ev.length ? ev : null;
  },
  produce(ctx) {
    const imports = new Map();
    for (const e of ctx.edges) if (e.type === 'imports') (imports.get(e.from) || imports.set(e.from, []).get(e.from)).push(e.to);
    const importsOf = (f) => imports.get(f) || [];
    const S = sources(ctx, importsOf);
    const files = ctx.files.filter((f) => !ctx.isTest(f) && S.src(f));

    const nodes = {};
    const edges = [];
    const unresolved = [];
    const link = (from, to, type, at, confidence, extra) => edges.push({ from, to, type, at, confidence, ...extra });

    const E = findEntries(ctx, S, files, importsOf);
    for (const e of E.entries) nodes[e.id] = { kind: 'entry', runtime: e.runtime, file: e.name };
    for (const d of E.declares) link(d.from, d.entry, 'declares', d.at, 1);
    for (const r of E.runs) link(r.file, r.entry, 'runs-in', r.at, 0.9);
    for (const u of E.unresolved) unresolved.push({ from: u.from, kind: 'unresolved-import', at: u.at, detail: u.detail });

    joinChannels(findSites(S, files, importsOf), E.runtimeOf, nodes, link, unresolved);
    joinProxies(findProxies(S, files), nodes, link, unresolved);
    return { nodes, edges, unresolved };
  },
};

// A name's fields: `event=a&target=bg` -> [['event','a'], ['target','bg']]; a
// plain name has field ''.
const split = (k) => {
  const m = /^(\w+(?:-\w+)*)=([\s\S]*)$/.exec(k);
  return m ? [m[1], m[2]] : ['', k];
};
const fits = (a, b) => a === b || (a.endsWith('*') && b.startsWith(a.slice(0, -1))) || (b.endsWith('*') && a.startsWith(b.slice(0, -1)));
// A receiver hears a sender when every field it checks is in the message with
// a value that fits, and at least one fits by more than "any" (a message on an
// unknown port is not heard just for being on some port).
const hears = (sent, checked) => {
  const fit = checked.map((r) => {
    const [f, v] = split(r);
    return sent.map(split).find(([g, w]) => f === g && fits(v, w));
  });
  return fit.every(Boolean) && checked.some((r, i) => split(r)[1] !== '*' && fit[i][1] !== '*');
};

// Channels are named by what senders send. A receiver joins every channel
// whose message it would take; one that takes none gets its own channel.
function joinChannels(sites, runtimeOf, nodes, link, unresolved) {
  const at = (s) => `${s.file}:${s.line}`;
  const channels = new Map(); // id -> { transport, name, keys, send: [], recv: [] }
  const dynamic = new Map(); // transport -> { send: [], recv: [] }
  const channel = (transport, n) => {
    const id = `channel:${transport}:${n.name}`;
    return channels.get(id) || channels.set(id, { transport, name: n.name, keys: n.keys || [n.name], send: [], recv: [] }).get(id);
  };
  const receivers = [];
  for (const s of sites) {
    if (s.dynamic) {
      const d = dynamic.get(s.transport) || dynamic.set(s.transport, { send: [], recv: [] }).get(s.transport);
      d[s.role].push(s);
      unresolved.push({ from: s.file, kind: 'unknown-name', at: at(s), detail: `${s.transport} ${s.role === 'send' ? 'sender' : 'receiver'}: name is not a literal or constant` });
    }
    for (const n of s.names || []) {
      if (s.role === 'send') channel(s.transport, n).send.push({ ...s, n });
      else receivers.push({ ...s, n });
    }
  }
  const senders = [...channels.values()];
  for (const r of receivers) {
    const checked = r.n.keys || [r.n.name];
    // Both ends of one port are in different files: a file never hears its own port messages.
    const heard = senders.filter((c) => c.transport === r.transport && hears(c.keys, checked) && !(r.transport === 'port-message' && c.send.every((x) => x.file === r.file)));
    for (const c of heard) if (!c.recv.some((x) => x.file === r.file && x.line === r.line)) c.recv.push(checked.every((k) => c.keys.includes(k)) ? r : { ...r, n: { ...r.n, basis: 'pattern' } });
    if (heard.length) continue;
    const own = channels.get(`channel:${r.transport}:${r.n.name}`);
    if (own?.send.length) unresolved.push({ from: r.file, kind: 'unknown-name', at: at(r), detail: `channel:${r.transport}:${r.n.name}: only this file sends on it; the other end is not named` });
    else channel(r.transport, r.n).recv.push(r);
  }

  for (const [id, c] of [...channels].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const d = dynamic.get(c.transport) || { send: [], recv: [] };
    const all = [...c.send, ...c.recv];
    const words = c.keys.filter((k) => split(k)[0] !== 'port').map((k) => split(k)[1]);
    const generic = words.length > 0 && words.every((w) => GENERIC.has(w));
    const many = new Set(c.recv.map((s) => s.file)).size > MAX_RECEIVERS;
    let state;
    if (generic || many) state = 'ambiguous';
    else if (c.send.length && c.recv.length) state = 'paired';
    else if (c.send.length) state = d.recv.length ? 'unknown' : 'sender-only';
    else state = d.send.length ? 'unknown' : 'receiver-only';
    const runtimes = [...new Set(all.flatMap((s) => [...(runtimeOf(s.file) || [])]))].sort();
    nodes[id] = { kind: 'channel', transport: c.transport, name: c.name, state, senders: c.send.length, receivers: c.recv.length, ...(runtimes.length ? { runtimes } : {}) };
    if (state === 'ambiguous') {
      for (const s of all) unresolved.push({ from: s.file, kind: 'ambiguous-call', at: at(s), detail: `${id}: ${generic ? 'generic name' : `${c.recv.length} receivers`}, listed not linked` });
      continue;
    }
    for (const s of all) link(s.file, id, edgeType(s.role, c.transport), at(s), CONFIDENCE[s.n.basis], { basis: s.n.basis });
    // A sender no receiver names may still reach one that reads names at runtime.
    if (state === 'unknown' && c.send.length) for (const s of c.send) unresolved.push({ from: s.file, kind: 'unknown-name', at: at(s), detail: `${id}: no receiver names it; ${d.recv.length} ${c.transport} receiver(s) with a dynamic name may take it` });
    // A file both sides take the name from is the channel's contract.
    const from = (list) => new Set(list.map((s) => s.n.from).filter(Boolean));
    const shared = [...from(c.send)].filter((f) => from(c.recv).has(f)).sort();
    for (const k of shared) {
      const cid = `contract:${k}`;
      nodes[cid] ||= { kind: 'contract', of: 'names' };
      link(k, cid, 'declares', `${k}:1`, 1);
      for (const s of all) if (s.n.from === k) link(s.file, cid, 'uses-contract', at(s), 0.9);
    }
  }

  // Every receiver hears how many dynamic names on its transport may reach it.
  for (const [transport, d] of [...dynamic].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!d.send.length) continue;
    const receivers = new Set(sites.filter((s) => s.transport === transport && s.role === 'recv').map((s) => s.file));
    for (const f of [...receivers].sort()) unresolved.push({ from: f, kind: 'unknown-name', at: at(d.send[0]), detail: `${d.send.length} dynamic ${transport} name(s) may reach here` });
  }
}

function joinProxies(contracts, nodes, link, unresolved) {
  for (const k of contracts) {
    nodes[k.id] = { kind: 'contract', of: k.of, name: k.name, ...(k.confirmed ? { confirmed: k.confirmed } : {}) };
    link(k.file, k.id, 'declares', `${k.file}:1`, 1);
    for (const p of [...new Set(k.proxies)].sort()) link(p.replace(/:\d+$/, ''), k.id, 'proxies-to', p, 1);
    if (k.confirmed) link(k.confirmed.replace(/:\d+$/, ''), k.id, 'dispatches', k.confirmed, 1);
    const callers = new Map();
    for (const c of k.calls) callers.set(c.path, (callers.get(c.path) || 0) + 1);
    const mid = (path) => `member:${k.name}.${path}`;
    for (const [path, m] of k.members) {
      nodes[mid(path)] = { kind: 'member', contract: k.id, file: m.file, line: m.line, state: callers.has(path) ? 'paired' : 'receiver-only', callers: callers.get(path) || 0 };
      link(m.file, mid(path), 'defines', `${m.file}:${m.line}`, 1);
    }
    for (const c of k.calls) {
      const id = mid(c.path);
      if (!c.member) {
        nodes[id] = { kind: 'member', contract: k.id, state: 'sender-only', callers: callers.get(c.path) };
        unresolved.push({ from: c.file, kind: 'unresolved-call', at: `${c.file}:${c.line}`, detail: `${k.name} has no member "${c.path}"` });
      }
      const confidence = c.basis === 'name' ? 0.7 : k.confirmed ? 1 : 0.9;
      link(c.file, id, 'calls', `${c.file}:${c.line}`, confidence, { basis: c.basis });
    }
  }
}
