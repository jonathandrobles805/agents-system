# Research: how factory-core can measure what its impact map misses, repeatably and inside this repository

- Question: How can factory-core measure the links its map misses (recall), not only the links it records (precision), in a way anyone can rerun, and how do large engineering organizations measure misses in impact and test-selection tools?
- Slug: factory-core-gap-1-measure-misses
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 1 of 9, plan Wave 1); decision 0020

## Method

A researcher read factory-core v4's evaluation reports in `factory-core/eval/reports/`, the v4 source, and the testers' one-off replay scripts (kept outside this repository), then read the papers, documentation and engineering blogs listed under Sources on 2026-12-15. Line citations were re-checked against the copies in this repository and corrected where the researcher's report pointed at other line numbers. Claims that rest on files outside this repository are tagged `[inferred]` and say where they come from.

## Findings

### The gap

- F1. Code the map does not read looks the same as code nobody depends on. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:122-122] `A blind spot looks exactly like "no dependents"`
- F2. On Outline, a commit whose seed was a custom lint rule got 0 candidates while the commit changed 37 other files. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:150-152] `37 of 37 missed`
- F3. Recall exists today only from the testers' one-off scripts, kept outside this repository; they seed each commit with the alphabetically first changed file and count only JS/TS files as truth, so misses in Go, Python and Solidity cannot appear. [inferred: from the researcher's reading of the testers' replay scripts, which are not in this repository]
- F4. The testers' first v4 run had a concurrency bug in their own harness, found and fixed by them. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:8-9] `both wrote to one temporary impact-output file`
- F5. The testers judged that full-list recall overstates the tool's skill, because the full list is large. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:65-65] `full-list recall overstates the tool's skill`
- F6. The only baseline used so far, every file in the seed's folder, matches v4's top 20. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:76-81] `A trivial yardstick does about as well as v4's top 20`
- F7. Non-import link kinds have no source of truth yet, and precision rests on 20-link samples per project; the earlier gap record asks the measurement harness to close both. [verified: docs/research/factory-core-impact-map-gaps.md:49-50] `planted links and audited samples per link kind`
- F8. `impact` reads the co-change file from the working tree. [verified: factory-core/lib/impact.js:146-146] `const co = readCochange(root);`
- F9. A co-change file built at HEAD therefore contains the answer for any replayed older commit, so a replay that does not rebuild history at the parent leaks the truth into the prediction. [inferred: from F8]

### How others measure misses

- F10. Meta's predictive test selection trains on 3 months of changes and evaluates on the held-out latest week; it reports test recall, change recall (at least one failing test caught) and selection rate against the build-dependency baseline, with ground truth from sampled changes that ran every dependent test and flaky failures retried; it caught over 95% of failures and over 99.9% of faulty changes with under a third of the tests. [docs: https://ar5iv.arxiv.org/html/1810.05286 @ 2026-12-15]
- F11. Google TAP replayed 500K changes and 4B outcomes, kept only flake-free transitions with a known culprit, and simulated distance cut-offs: a cut-off of 10 or less ran 61% of targets and missed no breakage. [docs: https://web.eecs.umich.edu/~xwangsd/courses/w23/readings/googletest.pdf @ 2026-12-15]
- F12. A later study of transition-based test selection at Google, simulated on real data, found the heuristics did worse than published results. [docs: https://2019.icse-conferences.org/details/icse-2019-Software-Engineering-in-Practice/6/Assessing-Transition-based-Test-Selection-Algorithms-at-Google @ 2026-12-15]
- F13. Microsoft Test Impact Analysis has a safe fallback that runs all tests on an unknown file type or an unanalysable commit, and recommends periodic full runs. [docs: https://learn.microsoft.com/en-us/vsts/build-release/test/test-impact-analysis @ 2026-12-15]
- F14. Launchable's confidence curve plots failing sessions caught against test time, computed on held-out sessions. [docs: https://help.launchableinc.com/features/predictive-test-selection/requesting-and-running-a-subset-of-tests/choosing-a-subset-optimization-target/how-a-confidence-curve-is-generated/ @ 2026-12-15]
- F15. Launchable's observation mode runs everything and records what the subset would have missed. [docs: https://changelog.launchableinc.com/announcements/observe-predictive-test-selection-behavior-before-you-roll-out-launchable @ 2026-12-15]
- F16. ROSE queried one changed entity, mined only earlier history, expected the rest of the transaction, and reported micro and macro precision and recall plus a top-3 hit rate. [docs: https://www.st.uni-trier.de/diehl/pubs/icse04.pdf @ 2026-12-15]
- F17. Herzig and Zeller found up to 15-20% of bug fixes tangled; their untangler, scored on artificially tangled commits, reached 0.58-0.80 precision. [docs: https://www.st.cs.uni-saarland.de/publications/files/herzig-msr-2013.pdf @ 2026-12-15]
- F18. Herbold et al. estimate 3-47% noise in commit data without manual untangling. [docs: https://arxiv.org/pdf/2011.06244 @ 2026-12-15]
- F19. Static call-graph recall measured against dynamic traces had a median of 0.884. [docs: https://2020.icse-conferences.org/details/icse-2020-papers/47/On-the-Recall-of-Static-Call-Graph-Construction-in-Practice @ 2026-12-15]
- F20. Static regression test selection was scored by the tests it missed that the dynamic tool Ekstazi selected. [docs: https://mir.cs.illinois.edu/~marinov/publications/LegunsenETAL16StaticRTS.pdf @ 2026-12-15]
- F21. SCIP indexers (Apache-2.0) give compiler-accurate references. [docs: https://github.com/sourcegraph/scip @ 2026-12-15]
- F22. scip-typescript needs `npm install` first and runs on Node 22/24. [docs: https://github.com/sourcegraph/scip-typescript @ 2026-12-15]
- F23. LAVA injects realistic bugs with known locations, because misses cannot be counted without known ground truth. [docs: https://css.csail.mit.edu/6.566/2018/readings/lava.pdf @ 2026-12-15]
- F24. No single source of truth suffices: mature systems combine several (history replay, cross-tool oracles, planted faults, audits), compare against a baseline at a fixed budget, and report "cannot analyse" as an outcome, never a pass. [inferred: from F10,F11,F12,F13,F14,F15,F16,F19,F20,F23]

## What I could not verify

- U1. Whether tangled-commit audits stay stable at about 50 misses [unknown] Resolve by: two-auditor labels on Outline and Actual; report Cohen's kappa and the interval width.
- U2. SCIP field numbers and how to normalise barrels before comparing [unknown] Resolve by: reading `scip.proto` in sourcegraph/scip and testing on Outline.
- U3. Whether planted links are as hard to find as real ones [unknown] Resolve by: comparing plant recall with audited real samples per link kind.
- U4. Run time of scip-python and the other indexers on NetBox and Grafana [unknown] Resolve by: timing them during the gap 3 work (any-language parsing).
- U5. Which signal best explains the `unexplained` misses [unknown] Resolve by: using the audit labels as training data for the gap 8 ranker.

## Confidence

High for F1 to F8: they come from the testers' verbatim reports and the v4 source in this repository. Medium for F3: it rests on scripts outside this repository. Medium-high for F10 to F23: papers and official documentation, read through the researcher's report. Medium for F9 and F24: design conclusions drawn from the findings above.

## Recommendation

Build the measurement harness as `factory eval` (option D below), staged: replay and baselines first, which must reproduce the v4 numbers, then planted links, then the compiler oracle. It answers F1 to F9 with the practice in F10 to F24, and every later step of `docs/plans/factory-core-plan.md` is gated by it.

### Options

| Option | Repeatable | Sees misses in unread code | Cost |
|---|---|---|---|
| A. Testers' ad-hoc scripts (today) | no | no | none |
| B. Replay in the repo | yes | only if truth covers all languages | low, but cannot separate tangled or newly added links |
| C. B plus baselines and miss attribution | yes | partly | medium (a map built at parent and child) |
| D. C plus SCIP oracle, plants, audits, observation mode | yes | yes (abstain vs silent miss) | medium-high (optional indexer; audit labour, cut by reusing labels) |

### Design: `factory eval`

- **Modules.** New `lib/eval/{corpus,replay,baselines,attribute,oracle-scip,plant,sample,stats,gate}.js`, dispatched from `bin/factory.js`. The harness is a black box: it reads only the public `impact --json` contract. Zero runtime dependencies.
- **Corpus manifest** (`eval/corpus/<project>.json`, frozen and sha256-hashed), for example `{"repo":"https://github.com/outline/outline","head":"805537b06","config":"eval/configs/outline/","split":{"tune":["<hash>"],"holdout":["<hash>"]},"select":{"max_files":40,"languages":"all"}}`. Commits are split by time (older for tuning, newest held out), plus one unseen project per gate.
- **Replay.** One `git worktree` per process at the parent commit. Co-change is rebuilt only from history at or before the parent (closes F9). Seeds: every changed file that existed in the parent, up to 5 per commit, chosen by a seeded hash. Truth: the other changed files in every language, labelled code, test, config or docs.
- **Metrics.** recall@{5,10,20,50} and full-list recall (micro and macro), hit@k, recall at a budget of 1/2/5% of repo files, and a recall-vs-size curve with its area.
- **Baselines**, scored on the same seeds: size-matched same-folder, earlier-history co-change, one-hop imports, and random (k/N). Headline: lift over the best baseline at k = 10 and 20.
- **Miss attribution.** The harness also builds the child map and gives each miss exactly one class: `unread`; `added-by-commit` (no path in the parent map, a path in the child map); `beyond-depth`; `ranked-out` (in the list, outside k); `unexplained` (a seeded audit sample labels these "real" or "tangled", giving the tangled rate τ with a Wilson interval). Raw and τ-adjusted recall are both reported.
- **The metric for this gap: silent-miss rate.** Misses where the output did not flag the seed or the missed file as unknown or unread. Abstentions are counted apart, never as hits.
- **Oracle** (`eval oracle --scip index.scip`). The user runs a SCIP indexer; an in-house protobuf reader of about 150 lines turns its references into file-to-definition-file edges. Barrels are collapsed to reachability before comparing. Output: recall and precision per language, each disagreement at file:line.
- **Plants** (`eval plant --seed 42 --per-kind 20`). In a scratch worktree, each link kind (import, route, env, table, event, key, each pack kind) is planted by copying a real idiom from the repo with a fresh name. Decoys in comments, strings and fixtures must not link. Plants in unread languages must return `unknown`.
- **Precision** (`eval sample --per-type 60 --seed 777`). A stratified sample goes to `eval/audits/<project>.jsonl`, keyed by `sha256(from,to,type,line text)`, so labels carry over and only new links need auditing. 60 links with 0 fakes gives a lower bound of about 95% (rule of three). Two auditors label 20% of the sample and their agreement (kappa) is reported.
- **Observation mode** (`eval observe`). Step 3 of the factory saves its predictions to `.factory/predictions/`; after merge they are compared with the PR's real files in a local log, which gives live recall on private projects without publishing it.
- **Determinism.** `scores.json` is sorted, has no timestamps and uses seeded random choices; timings go to `run.json`. Two runs must be byte-identical. Statistics: a fixed-seed clustered bootstrap (2,000 resamples) over commits; versions are compared paired, on the same seeds.
- **Scale.** One build per parent (about 10 s on Grafana, benchmark report line 30) shared by all seeds; 50 commits × 2 builds is about 17 min, run in parallel by worktree.
- **Gate** (`eval gate --against <v4 results>`) exits 1 if: any project's paired recall@10/20 difference has a lower CI bound below -0.02; any link type samples below 95% precision; any decoy links; any silent miss on an unread plant (once gap 2 lands).

### Proof gates

1. **Reproduction.** A `--legacy` mode (first-alphabetical seed, JS/TS truth) matches v4 within ±0.01: Outline 0.141 top 10, 0.184 top 20, 0.585 full list, same-folder 0.137 (replay report lines 125-135); Actual held-out top 10 0.159 (replay report line 47).
2. **Determinism.** Identical `scores.json` on Outline and Grafana.
3. **Planted faults.** Actual, Outline and Rabby, 20 plants per kind: import recall ≥ 99%, decoy links = 0. 20 Python importers in NetBox and 20 Go callers in Grafana `pkg/api`: today 20 silent misses; after gap 2, 20/20 `unknown`. Rabby `wallet.<method>` plants measure gap 6.
4. **Oracle.** scip-typescript on Outline and Actual sets the v4 edge recall and precision baseline, then gates regressions.

## Sources

- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- `factory-core/eval/reports/2026-12-15-replay-v4.md`
- `factory-core/lib/impact.js`
- `docs/research/factory-core-impact-map-gaps.md`
- https://ar5iv.arxiv.org/html/1810.05286
- https://web.eecs.umich.edu/~xwangsd/courses/w23/readings/googletest.pdf
- https://2019.icse-conferences.org/details/icse-2019-Software-Engineering-in-Practice/6/Assessing-Transition-based-Test-Selection-Algorithms-at-Google
- https://learn.microsoft.com/en-us/vsts/build-release/test/test-impact-analysis
- https://help.launchableinc.com/features/predictive-test-selection/requesting-and-running-a-subset-of-tests/choosing-a-subset-optimization-target/how-a-confidence-curve-is-generated/
- https://changelog.launchableinc.com/announcements/observe-predictive-test-selection-behavior-before-you-roll-out-launchable
- https://www.st.uni-trier.de/diehl/pubs/icse04.pdf
- https://www.st.cs.uni-saarland.de/publications/files/herzig-msr-2013.pdf
- https://arxiv.org/pdf/2011.06244
- https://2020.icse-conferences.org/details/icse-2020-papers/47/On-the-Recall-of-Static-Call-Graph-Construction-in-Practice
- https://mir.cs.illinois.edu/~marinov/publications/LegunsenETAL16StaticRTS.pdf
- https://github.com/sourcegraph/scip
- https://github.com/sourcegraph/scip-typescript
- https://css.csail.mit.edu/6.566/2018/readings/lava.pdf
