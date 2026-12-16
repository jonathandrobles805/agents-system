// Precision audits that carry across versions.
//
// `eval sample` draws a stratified sample of map links into a JSONL labels
// file, keyed by sha256(from, to, type, line text): a link that survives into
// a new version keeps its label, so only new links need a person. Unexplained
// replay misses can be sampled too. About 20% of new entries are marked
// `double` for a second auditor (`label2`), which gives kappa.
// `eval score` turns the labels into precision per link type.
//
// Labels: real | fake | unclear for links, real | tangled for misses.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readMap } from '../map/build.js';
import { hashOrder, kappa, round, sha256, wilson } from './stats.js';

const ALLOWED = { link: ['real', 'fake', 'unclear'], miss: ['real', 'tangled'] };

function links(root) {
  const lines = new Map();
  const lineAt = (at) => {
    const m = /^(.*):(\d+)$/.exec(at || '');
    if (!m) return '';
    if (!lines.has(m[1])) lines.set(m[1], existsSync(join(root, m[1])) ? readFileSync(join(root, m[1]), 'utf8').split('\n') : []);
    return (lines.get(m[1])[m[2] - 1] || '').trim();
  };
  const out = new Map();
  for (const e of readMap(root).edges) {
    const line = lineAt(e.at);
    const key = sha256(JSON.stringify([e.from, e.to, e.type, line]));
    if (!out.has(key)) out.set(key, { set: 'link', key, type: e.type, from: e.from, to: e.to, at: e.at || '', line });
  }
  return out;
}

function readLabels(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l, i) => [l.trim(), i + 1])
    .filter(([l]) => l)
    .map(([l, n]) => {
      let e;
      try {
        e = JSON.parse(l);
      } catch (err) {
        throw new Error(`${path}:${n} is not valid JSON: ${err.message}`);
      }
      const ok = ALLOWED[e.set];
      if (!ok || !e.key) throw new Error(`${path}:${n}: needs "set" (link or miss) and "key"`);
      for (const f of ['label', 'label2']) if (e[f] != null && !ok.includes(e[f])) throw new Error(`${path}:${n}: ${f} must be one of ${ok.join(', ')} or null (got ${JSON.stringify(e[f])})`);
      return e;
    });
}

export function sample(root, { labels, perType, seed, results }) {
  const have = new Map(readLabels(labels).map((e) => [e.key, e]));
  const double = (key) => (parseInt(sha256(`${seed}\0${key}`).slice(0, 4), 16) < 0x10000 * 0.2 ? { double: true, label2: null } : {});
  const added = {};
  // Keep every labelled entry; top each stratum up to perType with new ones.
  const fill = (stratum, entries) => {
    let n = entries.filter((e) => have.has(e.key)).length;
    added[stratum] = 0;
    for (const e of hashOrder(entries.filter((x) => !have.has(x.key)), `${seed}\0${stratum}`, (x) => x.key)) {
      if (n++ >= perType) break;
      have.set(e.key, { ...e, label: null, ...double(e.key) });
      added[stratum]++;
    }
  };
  const byType = new Map();
  for (const e of links(root).values()) byType.set(e.type, [...(byType.get(e.type) || []), e]);
  for (const [type, es] of [...byType].sort()) fill(type, es);
  if (results) {
    const misses = results.instances.flatMap((i) =>
      i.truth.filter((t, j) => i.ranks.tool[j] === null && t.cause === 'unexplained').map((t) => ({ set: 'miss', key: sha256(JSON.stringify(['miss', i.commit, i.seed, t.file])), commit: i.commit, seed: i.seed, file: t.file })),
    );
    fill('misses', misses);
  }
  const sorted = [...have.values()].sort((a, b) => (`${a.set}\0${a.type || ''}\0${a.key}` < `${b.set}\0${b.type || ''}\0${b.key}` ? -1 : 1));
  mkdirSync(dirname(labels), { recursive: true });
  writeFileSync(labels, sorted.map((e) => JSON.stringify(e) + '\n').join(''));
  return { added, total: sorted.length };
}

export function score(root, { labels }) {
  const entries = readLabels(labels);
  if (!entries.length) throw new Error(`no labels in ${labels}. Run "factory eval sample" first.`);
  const current = links(root);
  const types = {};
  const pairs = entries.filter((e) => e.label && e.label2);
  for (const e of entries.filter((x) => x.set === 'link' && current.has(x.key))) {
    const t = (types[e.type] ||= { in_sample: 0, labelled: 0, real: 0, fake: 0, unclear: 0, unlabelled: 0 });
    t.in_sample++;
    if (e.label) {
      t.labelled++;
      t[e.label]++;
    } else t.unlabelled++;
  }
  for (const t of Object.values(types)) {
    // Unclear counts against precision: an unverified link is not a real one.
    t.precision = t.labelled ? round(t.real / t.labelled) : null;
    t.wilson95 = wilson(t.real, t.labelled).map((x) => round(x));
  }
  const ms = entries.filter((e) => e.set === 'miss' && e.label);
  const tangled = ms.filter((m) => m.label === 'tangled').length;
  return {
    kind: 'precision',
    version: 1,
    types: Object.fromEntries(Object.entries(types).sort()),
    stale_labels: entries.filter((e) => e.set === 'link' && !current.has(e.key)).length,
    kappa: { pairs: pairs.length, value: pairs.length ? round(kappa(pairs.map((e) => e.label), pairs.map((e) => e.label2))) : null },
    misses: { labelled: ms.length, tangled, tangled_rate: ms.length ? round(tangled / ms.length) : null, wilson95: wilson(tangled, ms.length).map((x) => round(x)) },
  };
}
