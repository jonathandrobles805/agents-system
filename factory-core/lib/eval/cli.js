// `factory eval <subcommand>`.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJson } from '../repo.js';
import { readMap } from '../map/build.js';
import { formatReplay, loadCorpus, replay, selectCommits } from './replay.js';
import { plant } from './plant.js';
import { sample, score } from './audit.js';
import { scipCheck } from './scip.js';
import { gate, measured } from './gate.js';
import { sortKeys } from './stats.js';
import { git } from './replay.js';
import { BASELINES, DOMAINS, candidates, checkPlants, claudeOwner, criteriaPrecision, draft, freeze, keywordOwner, loadDataset, runIntake, scoreRuns } from './intake.js';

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
  '--domain': true,
  '--in': true,
  '--clones': true,
  '--dataset': true,
  '--agent': true,
  '--owner': true,
  '--check': true,
  '--plants': true,
};

const USAGE = `usage: factory eval <subcommand>
  select      --out corpus.json [--count 50] [--holdout 0.3] [--at REF] [--config DIR] [--legacy]
  replay      --corpus corpus.json [--config DIR] [--split holdout|tune|all] [--seeds 5] [--seed 42] [--depth 2]
              [--jobs N] [--factory BIN] [--legacy] [--out scores.json] [--run-log run.json]
  plant       [--config DIR] [--seed 42] [--per-kind 20] [--at REF] [--factory BIN] [--out plants.json]
  sample      --labels audit.jsonl [--per-type 60] [--seed 777] [--misses scores.json]
  score       --labels audit.jsonl [--out precision.json]
  scip-check  --scip index.scip [--out scip.json]
  gate        <results.json ...> [--against baseline.json] [--tolerance 0.02]
  intake draft   --domain wallet|marketplace|api --out drafts.json [--count 40]     (run in a clone)
  intake freeze  --in items.json --clones DIR --out dataset.json
  intake run     --dataset dataset.json --agent ask-nothing|ask-everything|<module.js> [--owner keyword|claude]
                 [--check "CMD" --clones DIR] [--plants DIR] [--out results.json]
                 --check: each planted goal, as goal.md in a worktree at its base, goes to CMD <file> there
  intake criteria --labels labels.json --clones DIR   sentence rules of the check against hand-labelled real criteria`;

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
    case 'intake':
      return intake(args[1], opts, root, { str, need, num });
    default:
      fail(args[0] ? `unknown eval subcommand "${args[0]}"\n${USAGE}` : USAGE);
  }
}

async function intake(sub, opts, root, { str, need, num }) {
  switch (sub) {
    case 'draft': {
      const domain = need('--domain');
      if (!DOMAINS.includes(domain)) fail(`--domain must be one of ${DOMAINS.join(', ')}`);
      const url = await git(root, 'remote', 'get-url', 'origin');
      const drafts = (await candidates(root, { count: num('--count', 40, 1) })).map((c) => draft(c, { domain, url }));
      write(need('--out'), drafts);
      console.log(`Wrote ${opts['--out']}: ${drafts.length} draft item(s). Fill vague, decisions, acceptance, labels and made from each PR, then freeze.`);
      return true;
    }
    case 'freeze': {
      const items = readResults(need('--in'));
      const ds = await freeze(items, clonesIn(items, need('--clones')));
      write(need('--out'), ds);
      for (const [d, c] of Object.entries(ds.counts)) console.log(`${d}: ${c.items} item(s), ${c.clear} clear`);
      for (const i of ds.items) {
        const r = i.expected.reach;
        if (r.error) console.log(`unknown reach: ${i.id} (${r.error})`);
        if (r.missing_tests?.length) console.log(`acceptance test not in the merge commit: ${i.id} ${r.missing_tests.join(', ')}`);
        if (r.unresolved?.length) console.log(`contract name not found at the base: ${i.id} ${r.unresolved.join(', ')}`);
      }
      console.log(`sha256 ${ds.sha256}`);
      return true;
    }
    case 'run': {
      const ds = loadDataset(resolve(need('--dataset')));
      const name = need('--agent');
      const agent = BASELINES[name] ?? (await import(pathToFileURL(resolve(name)).href)).default;
      if (typeof agent !== 'function') fail(`--agent ${name}: not a baseline (${Object.keys(BASELINES).join(', ')}) nor a module whose default export is a function`);
      const ownerName = str('--owner', 'keyword');
      const owner = { keyword: keywordOwner, claude: (it) => claudeOwner(it) }[ownerName] ?? fail('--owner must be keyword or claude');
      const runs = await runIntake(ds, agent, owner);
      let planted = null;
      if (str('--check')) {
        const dir = str('--plants') ? resolve(str('--plants')) : mkdtempSync(join(tmpdir(), 'factory-intake-'));
        mkdirSync(dir, { recursive: true });
        planted = await checkPlants(str('--check'), ds.items, clonesIn(ds.items, need('--clones')), dir);
        if (!str('--plants')) rmSync(dir, { recursive: true, force: true });
      }
      const scores = scoreRuns(ds, runs, planted);
      if (opts['--out']) write(opts['--out'], { agent: name, owner: ownerName, dataset_sha256: ds.sha256, runs, scores, planted });
      for (const [k, m] of [['all', scores.all], ...Object.entries(scores.by_domain)]) {
        console.log(`${k}: ${m.questions} questions over ${m.runs} run(s), code-answerable ${m.code_answerable_share}, decision recall ${m.decision_recall}, consumer recall ${m.consumer_recall} (${m.consumers_unknown} unknown), over-asking ${m.over_asking}, fields ${JSON.stringify(m.fields)}`);
      }
      if (planted) {
        for (const [f, b] of Object.entries(planted.by_fault)) console.log(`planted ${f}: ${JSON.stringify(b)}`);
        for (const [rule, b] of Object.entries(planted.smells.by_rule)) console.log(`smells ${rule}: ${b.caught}/${b.n} caught`);
      }
      console.log(`gates: ${Object.entries(scores.gates).map(([g, v]) => `${g} ${v === null ? 'not measured' : v ? 'pass' : 'FAIL'}`).join(', ')}`);
      return true;
    }
    case 'criteria': {
      const labels = readResults(need('--labels'));
      const clone = join(resolve(need('--clones')), basename(labels.source));
      const lines = (await git(clone, 'show', `${labels.commit}:${labels.path}`)).split('\n');
      const r = criteriaPrecision(labels, (n) => lines[n - 1]);
      if (opts['--out']) write(opts['--out'], r);
      for (const [k, v] of Object.entries(r.by_rule)) console.log(`${k}: ${v.flagged} flagged, ${v.labelled} labelled, ${v.false_flags} false flag(s), ${v.missed} missed`);
      console.log(`warnings: ${r.warnings.warnings} on ${r.warnings.warned} of ${r.warnings.criteria} criteria, ${r.warnings.false_warnings} false (rate ${r.warnings.rate})`);
      return true;
    }
    default:
      fail(`"eval intake" needs draft, freeze, run or criteria\n${USAGE}`);
  }
}

// A repo URL -> its clone in DIR (named as the URL's last part), for the clones that exist.
const clonesIn = (items, dir) => Object.fromEntries(items.map((i) => [i.repo, join(resolve(dir), basename(i.repo))]).filter(([, p]) => existsSync(p)));

function fail(message) {
  throw new Error(message);
}
