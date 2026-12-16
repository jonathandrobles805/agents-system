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

function joinChannels(sites, runtimeOf, nodes, link, unresolved) {
  const at = (s) => `${s.file}:${s.line}`;
  const channels = new Map(); // id -> { transport, name, send: [], recv: [] }
  const dynamic = new Map(); // transport -> { send: [], recv: [] }
  for (const s of sites) {
    if (s.dynamic) {
      const d = dynamic.get(s.transport) || dynamic.set(s.transport, { send: [], recv: [] }).get(s.transport);
      d[s.role].push(s);
      unresolved.push({ from: s.file, kind: 'unknown-name', at: at(s), detail: `${s.transport} ${s.role === 'send' ? 'sender' : 'receiver'}: name is not a literal or constant` });
    }
    for (const n of s.names || []) {
      const id = `channel:${s.transport}:${n.name}`;
      const c = channels.get(id) || channels.set(id, { transport: s.transport, name: n.name, send: [], recv: [] }).get(id);
      c[s.role].push({ ...s, n });
    }
  }
  // A literal name also meets a pattern of the other side: "rate:5" and "rate:*".
  const patterns = [...channels.values()].filter((c) => c.name.endsWith('*'));
  for (const c of channels.values()) {
    if (c.name.endsWith('*')) continue;
    for (const p of patterns) {
      if (p.transport !== c.transport || !c.name.startsWith(p.name.slice(0, -1))) continue;
      for (const role of ['send', 'recv']) {
        const [mine, theirs] = [c[role].length, p[role].length];
        if (mine && !theirs) p[role].push(...c[role].map((s) => ({ ...s, n: { ...s.n, basis: 'pattern' } })));
        if (theirs && !mine) c[role].push(...p[role].map((s) => ({ ...s, n: { ...s.n, basis: 'pattern' } })));
      }
    }
  }

  for (const [id, c] of [...channels].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const d = dynamic.get(c.transport) || { send: [], recv: [] };
    const all = [...c.send, ...c.recv];
    const word = c.name.replace(/^\w+=/, '');
    let state;
    if (GENERIC.has(word) || c.recv.length > MAX_RECEIVERS) state = 'ambiguous';
    else if (c.send.length && c.recv.length) state = 'paired';
    else if (c.send.length) state = d.recv.length ? 'unknown' : 'sender-only';
    else state = d.send.length ? 'unknown' : 'receiver-only';
    const runtimes = [...new Set(all.flatMap((s) => [...(runtimeOf(s.file) || [])]))].sort();
    nodes[id] = { kind: 'channel', transport: c.transport, name: c.name, state, senders: c.send.length, receivers: c.recv.length, ...(runtimes.length ? { runtimes } : {}) };
    if (state === 'ambiguous') {
      for (const s of all) unresolved.push({ from: s.file, kind: 'ambiguous-call', at: at(s), detail: `${id}: ${GENERIC.has(word) ? 'generic name' : `${c.recv.length} receivers`}, listed not linked` });
      continue;
    }
    for (const s of all) link(s.file, id, edgeType(s.role, c.transport), at(s), CONFIDENCE[s.n.basis], { basis: s.n.basis });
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
