# factory-core evaluation

Evidence for every claim made about factory-core's accuracy. Nothing here is written by the authors of the code under test.

## How the reports were produced

- **Independent testers.** Agents that did not write factory-core, were allowed to read only its README, never its source, and could not edit it. The authors could not edit their tests.
- **Frozen acceptance suite.** Written from the README before any real-project run, then hashed. Later runs change only the path of the tool under test.
- **History replay.** For real commits, `factory impact` is asked about one changed file at the commit's parent. Its list is compared with the files the commit really changed (recall, precision, the same-folder baseline).
- **Held-out data.** Each project's newest commits and one project nobody used during development (Outline) are kept for judging, never for tuning.

## The harness: `factory eval`

A repeatable version of the testers' replay, in `lib/eval/`. It treats factory-core as a black box: it runs `factory map build`, `factory map cochange` and `factory impact --json` and reads only their output, so it keeps working as `impact` changes. Exit codes 0, 3 (partial) and 4 (unknown) are all read as answers; `status`, `unknown` and `must_review` are used when present. Only `sample`, `score` and `scip-check` read `factory/map/map.json`, whose format the main README documents. `--factory <bin>` measures another version of the tool.

| Command | What it does |
|---|---|
| `eval select --out corpus.json` | Freezes a commit list: the newest `--count` (50) non-merge commits with at most 40 changed files and at least 2 changed files (any language, not counting lock files, snapshots, build output and the factory config) that existed in the parent. Skips single-file, lock-file-only, rename-only, whitespace-only and formatting commits, and says why. Ordered by time; the newest `--holdout` share (0.3, above 0 and at most 1) is held out, the rest is for tuning. The manifest carries a sha256: an edited manifest is refused. |
| `eval replay --corpus corpus.json` | One git worktree per job at each commit's parent. The config's `map.json` and `cochange.json` are deleted and rebuilt there, so history never contains the commit being predicted. Up to `--seeds` (5) changed files per commit are seeds, chosen by a seeded hash. Truth: every other changed file that existed in the parent, in every language, labelled code/test/config/docs/asset, or generated (lock files, snapshots, build output: in the truth, never a seed, reported apart in `by_label`). Each query records how `impact` ranked it (`ranking`); a learned order whose training commit is not an ancestor of the commit's parent is flagged `leak`, and the gate fails the run. Runs on `--split holdout` by default. A replay that measures 0 queries (an empty split) still writes its results but exits 1. The results carry an `integrity` sha256 of the file. |
| `eval plant` | In a scratch worktree, plants new files that copy a real idiom of the repo (a sibling's relative import, an env read, a route call, an event listener) aimed at a target, plus decoys holding the same line in a comment or a string. A plant is found, and a decoy linked, when the answer's `impacted` (the map's links) holds it; the ranked list's same-folder and co-change files do not count. Python and Go plants must come back found or flagged unknown. |
| `eval sample --labels audit.jsonl` | Stratified sample of map links (`--per-type` 60 per link type) to a JSONL file keyed by `sha256(from, to, type, line text)`. Labels carry across versions; only new links are added. `--misses scores.json` adds unexplained replay misses to label `real` or `tangled`. About 20% of new entries are marked `double` for a second auditor (`label2`). |
| `eval score --labels audit.jsonl` | Precision per link type (unclear counts against), Wilson 95% interval, kappa over double-labelled entries, tangled rate of misses. |
| `eval scip-check --scip index.scip` | Compares map imports with a SCIP index you made (scip-typescript etc.), with a built-in protobuf reader. Barrels are collapsed. Recall and precision per language, each disagreement at file:line. |
| `eval gate <results...> [--against baseline.json]` | Exit 1 if: a replay results file or the baseline was edited after replay wrote it (`integrity` mismatch, or none); a replay results file has 0 queries; it lacks any of the baseline's (commit, seed) queries (the count missing is printed) or used another `--seeds`; a replay query was ranked by a model trained on its commit or later; the paired recall@10 or @20 change has a 95% CI lower bound below `--tolerance` (0.02) below zero; a sampled link type is below 95% precision or unlabelled; any decoy links; any Python/Go plant is a silent miss. |
| `eval intake draft / freeze / run` | The intake eval (Step 1 of the factory): drafts dataset items from a clone's merged pull requests, freezes the authored items with a sha256 after asking `impact` what each PR's seed reaches, and runs an intake agent against a simulated owner. Method, dataset and baseline numbers: `intake/README.md`. |

**Replay metrics** (`--out scores.json`): micro and macro recall and hit rate at 5/10/20/50, at 1/2/5% of the repo's files and over the full list, list size, a recall-vs-k curve with its area (k = 1..100), and the same for four baselines on the same seeds: nearest-folder (cut at k it is size-matched same-folder), co-change in earlier history, one-hop imports found by text in any language, and a seeded random order. Lift = tool minus the best baseline at 10 and 20, paired. All intervals: 2,000-resample bootstrap over commits, seeded.

**Miss causes**, one per miss: `unread` (the map can't read the file or the seed: from `status`/`unknown` when the answer has them, otherwise by the README's list of read languages), `ranked-out` (in the list, below k), `too-far` (reached only at depth 6), `added-by-commit` (a path only in the child commit's map, built with the parent's history), `unexplained`. A miss is **silent** when the answer named neither the seed nor the file as unknown.

**Determinism.** Results files have sorted keys, no timestamps and no machine paths; every random choice is seeded. Two runs give the same bytes. Timings go to `--run-log run.json`.

**`--legacy`** reproduces the testers' v4 method so old numbers compare: seed = the alphabetically first JS/TS file, truth = the other JS/TS files, config copied as is, depths 2 and 3, all / top 10 / top 20, same-folder = code files directly in the seed's folder. `eval select --legacy` applies their selection rules; their `selected.json` is also accepted as a corpus.

### Running it on a repository

```
cd <repo>
factory eval select --out eval/corpus.json --config <config dir>     # once; commit the manifest
factory eval replay --corpus eval/corpus.json --out scores.json --run-log run.json
factory eval plant  --config <config dir> --out plants.json
factory map build && factory eval sample --labels eval/audits/<project>.jsonl
#   ...label the new entries...
factory eval score  --labels eval/audits/<project>.jsonl --out precision.json
factory eval gate scores.json plants.json precision.json --against baseline-scores.json
```

### Checked on Outline (805537b06, the testers' config)

- `--legacy` with the testers' `selected.json` gives exactly the v4 report's numbers: top 10 0.141 (39/277), top 20 0.184 (51/277), full list 0.585 (162/277), same-folder 0.137 (38/277).
- Current method, held-out 15 commits, 40 queries: two runs byte-identical (about 30 s each, 2 jobs). Recall@10 0.108 [0.060, 0.302], @20 0.203 [0.153, 0.324], full list 0.905; same-folder @20 0.361. Over all 50 commits: @20 0.190 against same-folder 0.180 (lift +0.010 [-0.046, 0.063]); 117 of 517 full-list misses are unread files, all silent.
- Plants (20 per kind): imports 20/20, env 10/10, events 2/2, routes 6/8 found. 5 of 40 decoys link: env names and an event topic inside string literals.

## Reports

| File | What it measures |
|---|---|
| `reports/2026-12-15-acceptance-v4.md` | README promises, link precision and robustness on RealWorld, ProShop and Actual |
| `reports/2026-12-15-benchmark-v4.md` | Five public projects of different kinds (wallet extension, Solidity + TS, marketplace, Python, a 26,000-file Go + TS repo): coverage, precision, scale |
| `reports/2026-12-15-replay-v4.md` | History replay on Actual (original and held-out commits) and on Outline (unseen) |
| `reports/2026-12-16-independent-A.md` | v5, never silently safe, skipping, setup, Go/Python/Solidity: saleor, gitea, Uniswap v4-core, k6, temporalio/ui + built traps. First test and three re-tests |
| `reports/2026-12-16-independent-B.md` | v5 links (barrels, route packs, cross-process): MetaMask, polkadot-js, stretchly, b2b-starter-medusa, cal.com, TanStack/query. First test, two re-tests, a regression check |
| `reports/2026-12-16-independent-C.md` | v5 harness and learned ranker: documenso and safe-wallet-web with full history, recall checked by the tester's own script. First test, two re-tests, a regression check |
| `reports/2026-12-16-intake-real-run-1.md` | Step 1 intake: the /zi-start skill followed by agents on 12 dataset items (Talisman, Medusa, Saleor, Unleash), a simulated owner, scored by an independent tester. Fails 3 of 5 gates; 40% of recorded decisions unsupported |
| `reports/2026-12-16-intake-real-run-2.md` | Step 1 intake, run 2 after the C9 fix, 24 items (12 held out): over-asking fixed, unsupported decisions 40% → ~26%, decision recall 0.29 (19 decisions never asked). Not ready |
| `reports/2026-12-16-intake-real-run-3.md` | Step 1 intake, run 3, 36 items (set 3 never tuned on): check 36/36, consumer recall 7/7 on set 3, unsupported tags ~13%; decision recall 0.50 and clear-item over-asking 1.33 fail. Not ready |
| `reports/2026-12-16-intake-real-run-4.md` | Step 1 intake, run 4 on held-out set 4 (12 items): check 12/12, over-asking 1.0, isolation clean; adjudicated decision recall 0.62 (7 never asked, 1 different design), keyword owner misroutes 8/21. Not ready |
| `reports/2026-12-17-intake-real-run-5.md` | Step 1 intake, final run on held-out set 5 with a model owner: outcome-only recall 0.74 (gate 0.9) — 7 intake misses, 0 owner misroutes; every other gate passes (over-asking 0.33, consumers 12/12, check 12/12). Gate fails |
| `reports/2026-12-17-triage-blind-labels.md` | Step 2 triage, 5 runs on 30 real goals vs blind labels (goal + diff): agreement 70% (77% with the design's lane for owner-accepted breaks), under-triage 2/30, both from undeclared contracts in auto-initialised sections; all invariants pass |
| `reports/2026-12-17-locate-vs-merged-prs.md` | Step 3 locate, 4 runs on 30 goals vs their merged PRs: at focus ≤ 3× (median 2.4×) strict file recall 0.64; at 20× it reached 0.85; 16 changed files never listed or No impact (9 config/JSON/generated absent from the map, 7 with no symbol link); Must-change line overlap 0.51; invariants and determinism pass |
| `reports/2026-12-17-plan-black-box.md` | Step 4 plan, black box on 30 goals: determinism 30/30, coverage 2757/2757 entries, order and routing 0 gaps, 24/24 planted faults refused, 6/6 valid edits accepted; 13 refusals all from files no section owns; real-PR fit 53% (Step 3's recall). Ready |
| `reports/2026-12-17-rallly-setup-review.md` | Install-time setup on Rallly (public, unseen), two independent reviews: v1 not usable (12 findings), v2 most fixed; then decisions persistence |
| `reports/2026-12-17-rallly-zi-map-run.md` | /zi-map run on Rallly by a simulated maintainer: exposed decisions not sticking (fixed with factory review / decisions.json) |
| `reports/2026-12-17-rallly-steps1-4-review.md` | Steps 1–4 on 6 real Rallly changes, independent review v1 and v2: intake, triage, plan ready with limits; locate strict recall 0.46 (any 0.83) at ~2×, not ready vs 0.9 from the goal alone |

Reports are copied verbatim. They cover public repositories only. Private projects are measured the same way, but their reports stay out of this public repository.

What these results mean, and the plan they lead to: `docs/research/factory-core-impact-map-gaps.md`, `docs/decisions/0020-factory-core-impact-map.md`, `docs/plans/factory-core-plan.md`.
