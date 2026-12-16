// The regression gate: a list of failures, empty when every rule holds.
// - replay: a results file (or baseline) edited after replay wrote it; 0 queries measured; any query ranked by a model trained on its commit or later; the
//   paired recall@10/@20 change against the baseline results has a 95% CI
//   lower bound below -tolerance (legacy: the pooled drop); a baseline query the results
//   lack, or another --seeds: a subset of the baseline's queries proves nothing;
// - precision: a sampled link type below 95%, or sampled links unlabelled;
// - plant: any decoy linked, or a Python/Go plant neither found nor flagged
//   unknown (a silent miss).

import { pairedDiff, round, sha256, sortKeys } from './stats.js';

const MIN_PRECISION = 0.95;

// Queries a replay (or legacy) results file measured: 0 proves nothing.
export const measured = (data) => (data.kind === 'legacy' ? data.summary.scored : data.summary.instances);

// Over the whole file but this field, keys sorted: reformatting is not an edit.
export const digest = (d) => 'sha256:' + sha256(JSON.stringify(sortKeys({ ...d, integrity: undefined })));
const sealed = (d) => d.integrity === digest(d);
const query = (i) => `${i.commit}\0${i.seed}`;
const EDITED = 'edited after "eval replay" wrote it (or written before results were sealed): re-run "eval replay"';

export function gate(files, against, tolerance) {
  const fail = [];
  const ok = [];
  const sign = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
  for (const { name, data } of files) {
    if (data.kind === 'replay' || data.kind === 'legacy') {
      if (!sealed(data)) {
        fail.push(`${name}: ${EDITED}`);
        continue;
      }
      if (!measured(data)) {
        fail.push(`${name}: 0 queries measured, nothing to judge`);
        continue;
      }
      if (data.summary.ranking?.leaked) fail.push(`${name}: ${data.summary.ranking.leaked} quer(ies) ranked by a model trained on the commit or later (answer leak)`);
      if (!against) {
        ok.push(`${name}: no --against baseline, recall not compared`);
        continue;
      }
      if (against.kind !== data.kind) {
        fail.push(`${name} is "${data.kind}" but the baseline is "${against.kind}"`);
        continue;
      }
      if (!sealed(against)) {
        fail.push(`the --against baseline: ${EDITED}`);
        continue;
      }
      if (data.settings.seeds !== against.settings.seeds) fail.push(`${name}: run with --seeds ${data.settings.seeds} but the baseline used --seeds ${against.settings.seeds}`);
      const have = new Set(data.instances.map(query));
      const missing = against.instances.filter((i) => !have.has(query(i))).length;
      if (missing) fail.push(`${name}: ${missing} of the baseline's ${against.instances.length} queries are missing, so the change is not measured on them`);
      for (const k of ['10', '20']) {
        let line;
        let low;
        if (data.kind === 'legacy') {
          low = round(data.summary[`d2_top${k}`].pooledRecall - against.summary[`d2_top${k}`].pooledRecall);
          line = `${name}: legacy top ${k} pooled recall change ${sign(low)}`;
        } else {
          const d = pairedDiff(data.instances, 'tool', 'tool', `at${k}`, 'gate', against.instances);
          if (!d.paired_instances) {
            fail.push(`${name}: no (commit, seed) query in common with the baseline`);
            break;
          }
          low = d.ci[0];
          line = `${name}: recall@${k} change ${sign(d.value)} [95% CI ${sign(d.ci[0])}, ${sign(d.ci[1])}] over ${d.paired_instances} paired queries`;
        }
        (low < -tolerance ? fail : ok).push(low < -tolerance ? `${line}: below -${tolerance}` : line);
      }
    } else if (data.kind === 'precision') {
      for (const [type, t] of Object.entries(data.types)) {
        if (t.unlabelled) fail.push(`${name}: ${t.unlabelled} sampled "${type}" link(s) not labelled yet`);
        if (!t.labelled) continue;
        const line = `${name}: "${type}" precision ${t.precision} (${t.real}/${t.labelled})`;
        (t.precision < MIN_PRECISION ? fail : ok).push(t.precision < MIN_PRECISION ? `${line} below ${MIN_PRECISION}` : line);
      }
    } else if (data.kind === 'plant') {
      for (const d of data.decoys.filter((x) => x.linked)) fail.push(`${name}: decoy ${d.id} (${d.variant}) linked: ${d.file} -> ${d.query}`);
      for (const p of data.plants.filter((x) => x.lang !== 'js' && x.outcome === 'silent-miss')) fail.push(`${name}: silent miss on unread plant ${p.id}: ${p.file} -> ${p.target}`);
      for (const [kind, k] of Object.entries(data.summary.by_kind)) ok.push(`${name}: ${kind} plants ${k.found}/${k.n} found, ${k.unknown} unknown, ${k['silent-miss']} silent`);
    } else if (data.kind === 'scip') {
      ok.push(`${name}: SCIP comparison is informational`);
    } else {
      fail.push(`${name} is not a "factory eval" results file`);
    }
  }
  return { fail, ok };
}
