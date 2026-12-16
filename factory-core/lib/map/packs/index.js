// The pack registry: framework and language producers that add links, nodes
// and read states to the ONE map without touching build.js.
//
// A pack is a module `lib/map/packs/<id>.pack.js` (or `<dir>/pack.js`) whose
// default export is:
//   { id, version, detect(ctx) -> evidence | null, produce(ctx) -> { nodes, edges, coverage, unresolved } }
// Every such file is loaded here, so adding a pack never edits a shared file.
// See README.md in this folder for the full contract.
//
// Packs run in a fixed order (sorted by id) and each sees the same core view of
// the map, so the result never depends on the order packs are found in.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PARTIAL_FLAGS, READ_REASONS, READ_STATES } from '../coverage.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACK_ID = /^[a-z][a-z0-9-]*$/;

async function loadPacks() {
  const paths = [];
  for (const name of readdirSync(HERE).sort()) {
    const full = join(HERE, name);
    if (name.endsWith('.pack.js')) paths.push(full);
    else if (statSync(full).isDirectory() && existsSync(join(full, 'pack.js'))) paths.push(join(full, 'pack.js'));
  }
  const packs = [];
  for (const p of paths) {
    const mod = await import(pathToFileURL(p).href);
    const pack = mod.default;
    const errors = validatePack(pack);
    if (errors.length) throw new Error(`pack ${p}: ${errors.join('; ')}`);
    packs.push(pack);
  }
  return sortPacks(packs);
}

export function sortPacks(packs) {
  return [...packs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Every pack found in this folder. factory-core itself ships none.
export const PACKS = await loadPacks();

export function validatePack(pack) {
  const errors = [];
  if (!pack || typeof pack !== 'object') return ['a pack must be an object'];
  if (typeof pack.id !== 'string' || !PACK_ID.test(pack.id)) errors.push('"id" must be lowercase letters, digits and dashes');
  if (pack.version !== undefined && !(Number.isInteger(pack.version) && pack.version > 0)) errors.push('"version" must be a whole number of 1 or more');
  if (typeof pack.detect !== 'function') errors.push('"detect(ctx)" must be a function');
  if (typeof pack.produce !== 'function') errors.push('"produce(ctx)" must be a function');
  return errors;
}

export const producerOf = (pack) => `pack:${pack.id}@${pack.version || 1}`;

function normalizeEvidence(ev) {
  if (ev === null || ev === undefined || ev === false) return null;
  const list = (Array.isArray(ev) ? ev : [ev]).map((e) => (typeof e === 'string' ? e : JSON.stringify(e)));
  if (!list.length) return null;
  return [...new Set(list)].sort();
}

// Checks one pack's output against the contract. Returns { errors, out }.
// `isNode(id)` says whether an id already exists in the core map.
export function checkOutput(raw, isNode, producer) {
  const errors = [];
  if (!raw || typeof raw !== 'object') return { errors: ['produce() must return { nodes, edges, coverage, unresolved }'], out: null };
  const nodes = raw.nodes || {};
  const edges = raw.edges || [];
  const coverage = raw.coverage || {};
  const unresolved = raw.unresolved || [];
  if (typeof nodes !== 'object' || Array.isArray(nodes)) errors.push('"nodes" must be an object of id -> { kind, ... }');
  if (!Array.isArray(edges)) errors.push('"edges" must be a list');
  if (typeof coverage !== 'object' || Array.isArray(coverage)) errors.push('"coverage" must be an object of file -> { read, reason }');
  if (!Array.isArray(unresolved)) errors.push('"unresolved" must be a list');
  if (errors.length) return { errors, out: null };

  for (const [id, n] of Object.entries(nodes)) {
    if (!n || typeof n.kind !== 'string' || !n.kind) errors.push(`node ${id}: needs a "kind"`);
    else if (n.kind === 'file') errors.push(`node ${id}: packs cannot add file nodes (every file is already in the map)`);
    else if (!/^[a-z][a-z0-9-]*:/.test(id)) errors.push(`node ${id}: ids look like "<kind>:<name>"`);
  }
  const known = (id) => isNode(id) || Object.hasOwn(nodes, id);
  edges.forEach((e, i) => {
    if (!e || typeof e !== 'object') return errors.push(`edge ${i}: must be an object`);
    for (const k of ['from', 'to', 'type', 'at']) if (typeof e[k] !== 'string' || !e[k]) errors.push(`edge ${i}: needs "${k}"`);
    if (typeof e.confidence !== 'number' || !(e.confidence > 0 && e.confidence <= 1)) errors.push(`edge ${i}: needs "confidence", a number above 0 and at most 1`);
    if ('producer' in e) errors.push(`edge ${i}: "producer" is set by the registry`);
    for (const end of ['from', 'to']) if (typeof e[end] === 'string' && e[end] && !known(e[end])) errors.push(`edge ${i}: "${e[end]}" is not in the map or in this pack's nodes`);
  });
  for (const [file, c] of Object.entries(coverage)) {
    if (!isNode(file) || !c) {
      errors.push(`coverage ${file}: not a file in the map`);
      continue;
    }
    if (!READ_STATES.includes(c.read)) errors.push(`coverage ${file}: "read" must be one of ${READ_STATES.join(', ')}`);
    if ((c.read === 'text-only' || c.read === 'unread') && !READ_REASONS.includes(c.reason)) errors.push(`coverage ${file}: "reason" must be one of ${READ_REASONS.join(', ')}`);
  }
  unresolved.forEach((u, i) => {
    if (!u || typeof u.from !== 'string' || !isNode(u.from)) errors.push(`unresolved ${i}: "from" must be a file in the map`);
    if (!PARTIAL_FLAGS.includes(u?.kind)) errors.push(`unresolved ${i}: "kind" must be one of ${PARTIAL_FLAGS.join(', ')}`);
    if (typeof u?.at !== 'string' || !u.at) errors.push(`unresolved ${i}: needs "at"`);
  });
  if (errors.length) return { errors, out: null };
  return {
    errors,
    out: {
      nodes,
      edges: edges.map((e) => ({ ...e, producer })),
      coverage,
      unresolved: unresolved.map((u) => ({ ...u, producer })),
    },
  };
}

// Runs every pack against one context. `settings.packs.enable|disable` lists
// ids: a detected pack that is disabled is reported, never silently dropped.
// Returns { report, outputs } where report rows go into map.json "packs".
export function runPacks(packs, ctx, settings = {}) {
  const enable = settings?.packs?.enable || null;
  const disable = new Set(settings?.packs?.disable || []);
  const report = [];
  const outputs = [];
  for (const pack of sortPacks(packs)) {
    const version = pack.version || 1;
    const producer = producerOf(pack);
    let evidence;
    try {
      evidence = normalizeEvidence(pack.detect(ctx));
    } catch (err) {
      report.push({ id: pack.id, version, status: 'error', evidence: [], error: `detect: ${err?.message ?? err}` });
      continue;
    }
    if (!evidence && !(enable && enable.includes(pack.id))) continue;
    evidence ||= ['settings.json:packs.enable'];
    if (disable.has(pack.id) || (enable && !enable.includes(pack.id))) {
      report.push({ id: pack.id, version, status: 'disabled', evidence });
      continue;
    }
    let raw;
    try {
      raw = pack.produce({ ...ctx, evidence });
    } catch (err) {
      report.push({ id: pack.id, version, status: 'error', evidence, error: String(err?.message ?? err) });
      continue;
    }
    const { errors, out } = checkOutput(raw, ctx.isNode, producer);
    if (errors.length) {
      report.push({ id: pack.id, version, status: 'error', evidence, error: errors.slice(0, 5).join('; ') + (errors.length > 5 ? `; ... ${errors.length - 5} more` : '') });
      continue;
    }
    report.push({
      id: pack.id,
      version,
      status: 'ran',
      evidence,
      counts: { nodes: Object.keys(out.nodes).length, edges: out.edges.length, coverage: Object.keys(out.coverage).length, unresolved: out.unresolved.length },
    });
    outputs.push({ pack, producer, out });
  }
  return { report, outputs };
}

// ---------- factory packs ----------
// Builds the map in memory and reports what each detected pack did.
export async function listPacks(root, { packs = PACKS } = {}) {
  const { buildMap } = await import('../build.js'); // build.js imports this file
  return { available: packs.length, rows: buildMap(root, { packs }).packs };
}

export function formatPacks({ available, rows }) {
  if (!rows.length) return `No pack detected (${available} available). Only the core scanner ran.`;
  const lines = [];
  for (const r of rows) {
    lines.push(`${r.id}@${r.version}  ${r.status}`);
    lines.push(`  evidence: ${r.evidence.join(', ') || 'none'}`);
    if (r.counts) lines.push(`  ${r.counts.nodes} node(s), ${r.counts.edges} link(s), ${r.counts.coverage} coverage state(s), ${r.counts.unresolved} unresolved`);
    if (r.status === 'disabled') lines.push('  disabled in factory/map/settings.json: the links it would add are unknown');
    if (r.error) lines.push(`  error: ${r.error}`);
  }
  return lines.join('\n');
}
