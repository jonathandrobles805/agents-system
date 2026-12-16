// A compiler-accurate yardstick: the map's import links against a SCIP index
// the user made (scip-typescript, scip-python, scip-go, ...).
//
// A minimal protobuf reader for the fields used (scip.proto):
//   Index      2: repeated Document
//   Document   1: relative_path   2: repeated Occurrence   4: language
//   Occurrence 1: range (packed int32)   2: symbol   3: symbol_roles (bit 1: Definition)
// Other fields are skipped by wire type. Groups (wire types 3/4) are not used
// by SCIP and are rejected. "local N" symbols are file-private and ignored.
//
// SCIP gives "A references a symbol defined in B"; the map gives "A imports
// B". Barrels (index.* files, or files defining nothing) are collapsed:
// A -> barrel -> B counts as A -> B.

import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { round } from './stats.js';

function varint(buf, pos) {
  let v = 0;
  for (let mul = 1, i = 0; i < 10; i++, mul *= 128) {
    if (pos >= buf.length) throw new Error('truncated varint');
    const b = buf[pos++];
    v += (b & 0x7f) * mul;
    if (!(b & 0x80)) return [v, pos];
  }
  throw new Error('varint too long');
}

// fn(field, wire, value): a number for varints, [start, end) for bytes.
export function fields(buf, start, end, fn) {
  let pos = start;
  while (pos < end) {
    const [tag, p] = varint(buf, pos);
    const wire = tag & 7;
    if (wire === 0) {
      const [v, q] = varint(buf, p);
      fn(tag >>> 3, wire, v);
      pos = q;
    } else if (wire === 2) {
      const [len, q] = varint(buf, p);
      if (q + len > end) throw new Error('length-delimited field runs past its message');
      fn(tag >>> 3, wire, [q, q + len]);
      pos = q + len;
    } else if (wire === 1 || wire === 5) pos = p + (wire === 1 ? 8 : 4);
    else throw new Error(`unsupported protobuf wire type ${wire}`);
  }
}

export function readScip(buf) {
  const str = ([a, b]) => buf.toString('utf8', a, b);
  const documents = [];
  fields(buf, 0, buf.length, (f, w, v) => {
    if (f !== 2 || w !== 2) return;
    const doc = { path: '', language: '', occurrences: [] };
    fields(buf, v[0], v[1], (df, dw, dv) => {
      if (dw !== 2) return;
      if (df === 1) doc.path = str(dv);
      if (df === 4) doc.language = str(dv);
      if (df !== 2) return;
      const occ = { line: 0, symbol: '', roles: 0 };
      fields(buf, dv[0], dv[1], (of, ow, ov) => {
        if (of === 1) occ.line = ow === 2 ? varint(buf, ov[0])[0] : ov; // first range element: the start line
        if (of === 2 && ow === 2) occ.symbol = str(ov);
        if (of === 3 && ow === 0) occ.roles = ov;
      });
      doc.occurrences.push(occ);
    });
    documents.push(doc);
  });
  return { documents };
}

const LANG = { '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.py': 'python', '.go': 'go' };

export function compareScip(map, index) {
  const docs = new Map(index.documents.map((d) => [d.path, d]));
  const defs = new Map();
  const defines = new Set();
  for (const d of index.documents) {
    for (const o of d.occurrences) {
      if (!o.symbol || o.symbol.startsWith('local ') || !(o.roles & 1)) continue;
      if (!defs.has(o.symbol)) defs.set(o.symbol, d.path);
      defines.add(d.path);
    }
  }
  const scip = new Map(); // from -> Map(to -> first line)
  for (const d of index.documents) {
    for (const o of d.occurrences) {
      const to = o.roles & 1 ? null : defs.get(o.symbol);
      if (!to || to === d.path) continue;
      const m = scip.get(d.path) || scip.set(d.path, new Map()).get(d.path);
      if (!m.has(to) || m.get(to) > o.line + 1) m.set(to, o.line + 1);
    }
  }
  const imports = new Map();
  const at = new Map();
  for (const e of map.edges) {
    if (e.type !== 'imports' || !docs.has(e.from) || !docs.has(e.to)) continue;
    (imports.get(e.from) || imports.set(e.from, new Set()).get(e.from)).add(e.to);
    if (!at.has(`${e.from}\0${e.to}`)) at.set(`${e.from}\0${e.to}`, e.at);
  }
  const isBarrel = (f) => /^index\.[cm]?[jt]sx?$/.test(posix.basename(f)) || !defines.has(f);
  // Files reachable from a through map imports, passing only through barrels.
  const reach = (a) => {
    const seen = new Set();
    let frontier = [...(imports.get(a) || [])];
    for (let hop = 0; hop < 4 && frontier.length; hop++) {
      frontier = frontier.filter((f) => !seen.has(f) && seen.add(f) && isBarrel(f)).flatMap((f) => [...(imports.get(f) || [])]);
    }
    return seen;
  };
  const per = {};
  const bucket = (a) => (per[(docs.get(a).language || LANG[posix.extname(a)] || 'other').toLowerCase()] ||= { scip_edges: 0, scip_found: 0, map_edges: 0, map_confirmed: 0 });
  const scipOnly = [];
  const mapOnly = [];
  for (const [a, tos] of scip) {
    const r = reach(a);
    for (const [b, line] of tos) {
      const p = bucket(a);
      p.scip_edges++;
      if (r.has(b)) p.scip_found++;
      else scipOnly.push({ from: a, to: b, at: `${a}:${line}` });
    }
  }
  for (const [a, tos] of imports) {
    const used = scip.get(a) || new Map();
    for (const b of tos) {
      const p = bucket(a);
      p.map_edges++;
      if (used.has(b) || (isBarrel(b) && [...reach(b)].some((f) => used.has(f)))) p.map_confirmed++;
      else mapOnly.push({ from: a, to: b, at: at.get(`${a}\0${b}`) });
    }
  }
  for (const p of Object.values(per)) {
    p.recall = p.scip_edges ? round(p.scip_found / p.scip_edges) : null;
    p.precision = p.map_edges ? round(p.map_confirmed / p.map_edges) : null;
  }
  const order = (x, y) => (`${x.from}\0${x.to}` < `${y.from}\0${y.to}` ? -1 : 1);
  return { kind: 'scip', version: 1, documents: index.documents.length, by_language: Object.fromEntries(Object.entries(per).sort()), scip_only: scipOnly.sort(order), map_only: mapOnly.sort(order) };
}

export const scipCheck = (map, path) => compareScip(map, readScip(readFileSync(path)));
