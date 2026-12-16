// `factory eval <subcommand>`.

import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { readJson } from '../repo.js';
import { readMap } from '../map/build.js';
import { formatReplay, loadCorpus, replay, selectCommits } from './replay.js';
import { plant } from './plant.js';
import { sample, score } from './audit.js';
import { scipCheck } from './scip.js';
import { gate, measured } from './gate.js';
import { sortKeys } from './stats.js';

export const EVAL_FLAGS = {
  '--out': true,
  '--corpus': true,
  '--config': true,
  '--seed': true,
  '--seeds': true,
  '--count': true,
  '--holdout': true,
  '--split': true,
  '--depth': true,
  '--jobs': true,
  '--legacy': false,
  '--factory': true,
  '--per-kind': true,
  '--per-type': true,
  '--labels': true,
  '--misses': true,
  '--scip': true,
  '--against': true,
  '--tolerance': true,
  '--run-log': true,
  '--at': true,
};

const USAGE = `usage: factory eval <subcommand>
  select      --out corpus.json [--count 50] [--holdout 0.3] [--at REF] [--config DIR] [--legacy]
  replay      --corpus corpus.json [--config DIR] [--split holdout|tune|all] [--seeds 5] [--seed 42] [--depth 2]
              [--jobs N] [--factory BIN] [--legacy] [--out scores.json] [--run-log run.json]
  plant       [--config DIR] [--seed 42] [--per-kind 20] [--at REF] [--factory BIN] [--out plants.json]
  sample      --labels audit.jsonl [--per-type 60] [--seed 777] [--misses scores.json]
  score       --labels audit.jsonl [--out precision.json]
  scip-check  --scip index.scip [--out scip.json]
  gate        <results.json ...> [--against baseline.json] [--tolerance 0.02]`;

function write(path, data) {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  writeFileSync(resolve(path), JSON.stringify(sortKeys(data), null, 2) + '\n');
}
function readResults(path) {
  const j = readJson(resolve(path));
  if (!j) throw new Error(`cannot read ${path}`);
  return j;
}

export async function runEval(args, opts, root) {
  const str = (name, def) => (typeof opts[name] === 'string' ? opts[name] : def);
  const need = (name) => str(name) ?? fail(`"eval ${args[0]}" needs ${name} <value>\n${USAGE}`);
  const num = (name, def, min) => {
    const n = Number(str(name, def));
    return Number.isFinite(n) && n >= min ? n : fail(`${name} must be a number of at least ${min} (got "${opts[name]}")`);
  };
  const path = (name) => (str(name) ? resolve(str(name)) : undefined);
  switch (args[0]) {
    case 'select': {
      const out = resolve(need('--out'));
      // The config is recorded relative to the manifest, so the pair can move together.
      const config = path('--config') && relative(dirname(out), path('--config'));
      const holdout = num('--holdout', 0.3, 0);
      if (!(holdout > 0 && holdout <= 1)) fail(`--holdout must be a share above 0 and at most 1 (got "${opts['--holdout']}")`);
      const m = await selectCommits(root, { count: num('--count', 50, 1), holdout, at: str('--at', 'HEAD'), legacy: opts['--legacy'] === true, config });
      write(out, m);
      console.log(`Wrote ${opts['--out']}: ${m.commits.length} commit(s) (tune ${m.split.tune.length}, held out ${m.split.holdout.length}), ${m.skipped.length} skipped.`);
      return true;
    }
    case 'replay': {
      const corpus = resolve(need('--corpus'));
      const manifest = loadCorpus(corpus);
      const split = str('--split', 'holdout');
      if (!['tune', 'holdout', 'all'].includes(split)) fail(`--split must be tune, holdout or all (got "${split}")`);
      const { results, run } = await replay(root, manifest, {
        config: path('--config') || (manifest.config ? resolve(dirname(corpus), manifest.config) : undefined),
        factory: path('--factory'),
        legacy: opts['--legacy'] === true,
        split,
        seeds: num('--seeds', 5, 1),
        seed: str('--seed', '42'),
        depth: num('--depth', 2, 1),
        jobs: num('--jobs', Math.min(4, availableParallelism()), 1),
      });
      if (opts['--out']) write(opts['--out'], results);
      if (opts['--run-log']) write(opts['--run-log'], run);
      console.log('\n' + formatReplay(results));
      if (measured(results)) return true;
      console.log(`Nothing measured: 0 queries on split "${split}". Use --split all, or a corpus whose ${split} split has commits.`);
      return false;
    }
    case 'plant': {
      const r = await plant(root, { config: path('--config'), factory: path('--factory'), seed: str('--seed', '42'), perKind: num('--per-kind', 20, 1), at: str('--at', 'HEAD') });
      if (opts['--out']) write(opts['--out'], r);
      for (const [k, v] of Object.entries(r.summary.by_kind)) console.log(`${k}: ${v.found}/${v.n} found, ${v.unknown} unknown, ${v['silent-miss']} silent miss(es), ${v.error} error(s)`);
      for (const [k, why] of Object.entries(r.skipped_kinds)) console.log(`${k}: skipped (${why})`);
      console.log(`decoys: ${r.summary.decoys_linked} of ${r.summary.decoys} linked`);
      return true;
    }
    case 'sample': {
      const r = sample(root, { labels: resolve(need('--labels')), perType: num('--per-type', 60, 1), seed: str('--seed', '777'), results: opts['--misses'] && readResults(opts['--misses']) });
      console.log(`Wrote ${opts['--labels']}: ${r.total} entries. New to label: ${Object.entries(r.added).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
      return true;
    }
    case 'score': {
      const r = score(root, { labels: resolve(need('--labels')) });
      if (opts['--out']) write(opts['--out'], r);
      for (const [t, v] of Object.entries(r.types)) console.log(`${t}: precision ${v.precision ?? '-'} (${v.real}/${v.labelled} real, ${v.unlabelled} unlabelled)`);
      if (r.kappa.pairs) console.log(`kappa ${r.kappa.value} over ${r.kappa.pairs} double-labelled entries`);
      if (r.misses.labelled) console.log(`unexplained misses: tangled rate ${r.misses.tangled_rate} (${r.misses.tangled}/${r.misses.labelled})`);
      return true;
    }
    case 'scip-check': {
      const r = scipCheck(readMap(root), resolve(need('--scip')));
      if (opts['--out']) write(opts['--out'], r);
      for (const [l, v] of Object.entries(r.by_language)) console.log(`${l}: recall ${v.recall ?? '-'} (${v.scip_found}/${v.scip_edges} SCIP edges), precision ${v.precision ?? '-'} (${v.map_confirmed}/${v.map_edges} map imports)`);
      console.log(`disagreements: ${r.scip_only.length} SCIP-only, ${r.map_only.length} map-only`);
      return true;
    }
    case 'gate': {
      if (args.length < 2) fail(`"eval gate" needs at least one results file\n${USAGE}`);
      const r = gate(args.slice(1).map((p) => ({ name: p, data: readResults(p) })), opts['--against'] && readResults(opts['--against']), num('--tolerance', 0.02, 0));
      for (const n of r.ok) console.log(`ok:      ${n}`);
      for (const f of r.fail) console.log(`FAIL:    ${f}`);
      console.log(r.fail.length ? `Gate failed: ${r.fail.length} problem(s).` : 'Gate passed.');
      return !r.fail.length;
    }
    default:
      fail(args[0] ? `unknown eval subcommand "${args[0]}"\n${USAGE}` : USAGE);
  }
}

function fail(message) {
  throw new Error(message);
}
