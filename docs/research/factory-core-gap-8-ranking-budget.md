# Research: how factory-core can rank impact candidates well and size the "must review" list by a measured budget

- Question: How can factory-core rank impact candidates so the short list beats a same-folder baseline on every repository, and size that list from measured recall without dropping anything from the full set, and how do Meta, Google, Microsoft, Launchable and the change-coupling literature rank and budget?
- Slug: factory-core-gap-8-ranking-budget
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 8 of 9, plan Wave 3); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, read the papers and documentation listed under Sources on 2026-12-15, and checked npm metadata for machine-learning libraries. Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. On Outline, the top 10 has pooled recall 0.141, and the full list has 0.585 but averages 538 files. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:125-126] `0.585 (162/277)`
- F2. Outline's same-folder yardstick (about 34 files) has mean recall 0.455 and pooled 0.137. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:135-135] `mean 0.455, pooled 0.137`
- F3. Against it, v4's top 20 on Outline gets mean 0.378 and pooled 0.184. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:187-187] `mean recall 0.378 against 0.455, pooled 0.184 against 0.137`
- F4. On Actual's original commits the same-folder yardstick beats the top 20, 0.333 against 0.309 mean recall. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:78-80] `0.333 / 0.197 | 0.309 / 0.177`
- F5. One Grafana hub file returns 8,169 candidates (4.6 MB). [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:60-60] `8,169`
- F6. On a base-class change in Outline, 34 of 36 true files sit outside the top 20. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:162-162] `34 of the 36 are outside the top 20`
- F7. The fan-in divisor is fixed at `1 + log10(n)`. [verified: factory-core/lib/impact.js:51-51] `1 + Math.log10(Math.max(1, n))`
- F8. Each hop beyond the first multiplies the score by a fixed 0.6. [verified: factory-core/lib/impact.js:57-57] `(hop > 1 ? 0.6 : 1)`
- F9. Siblings score a fixed `0.5 / fan²`. [verified: factory-core/lib/impact.js:119-119] `0.5 / (fan(users.length) * fan(users.length))`
- F10. A file's score is the maximum of its reasons, so evidence never adds up. [verified: factory-core/lib/impact.js:185-185] `c.score = Math.max(c.score, score);`
- F11. History scores a fixed `0.7 × ratio`, and ties are broken alphabetically. [verified: factory-core/lib/impact.js:198-201] `offer(h.file, 0.7 * h.ratio,`
- F12. Folder proximity, churn, recency and ownership are not used at all. [inferred: from F7,F8,F9,F10,F11]
- F13. Co-change keeps only pairs that changed together at least 3 times with a ratio of at least 0.5. [verified: factory-core/lib/map/cochange.js:12-13] `min_together: 3`
- F14. The ratio filter is applied when pairs are read. [verified: factory-core/lib/map/cochange.js:50-53] `if (ratio < s.min_ratio) continue;`
- F15. The testers' replay ran with no history, so co-change contributed nothing to the measured numbers. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:17-17] `no card rules and no history`

### How others rank and budget

- F16. Meta's predictive test selection uses gradient-boosted trees on (change, test) pairs with features including change counts of the changed files over 3, 14 and 56 days, number of files changed, distinct authors, the test's failure rates over 7 to 56 days, minimal distance and common path tokens; it splits by time (3 months train, the last week test) and selects the union of "score ≥ ScoreCutoff" and "top CountCutoff", each tuned to a recall target. [docs: https://ar5iv.arxiv.org/html/1810.05286 @ 2026-12-15]
- F17. The result: it catches more than 99.9% of faulty changes while running about a third of the dependent tests. [docs: https://engineering.fb.com/developer-tools/predictive-test-selection/ @ 2026-12-15]
- F18. Google TAP (ICST 2025) uses shallow gradient-boosted trees on build-graph distance, failure counts per time window and change metadata, trained on a 3-week window; at a 25% budget it reaches 85% recall against 56% for random; its scores are not calibrated, so it takes the top k instead of a threshold. [docs: https://hackthology.com/speculative-testing-at-google-with-transition-prediction.html @ 2026-12-15]
- F19. At Google (ICSE-SEIP 2019), "shared directories" scored the same as random, counts of recent authors and of recent commits affecting the test did best, and flaky results caused over 80% of pass/fail flips. [docs: https://mpapad.github.io/publications/pdfs/ICSE-SEIP2019.pdf @ 2026-12-15]
- F20. Folder proximity predicts which files change together in the replayed repositories (F4) but not which tests fail at Google (F19), so each repository has to learn its own weight for it. [inferred: from F2,F4,F19]
- F21. ROSE ranks rules by confidence frq(x1∪x2)/frq(x1) filtered by support, skips transactions of more than 30 entities, evaluates each transaction only against rules mined from earlier history, and reached file-level recall 26% and precision 30%, with a correct file in the top 3 70% of the time. [docs: https://www.st.uni-trier.de/diehl/pubs/icse04.pdf @ 2026-12-15]
- F22. Ying et al. reached precision 0.3 to 0.5 at recall 0.1 to 0.3, and history found cross-language and non-code couplings that static analysis misses. [docs: https://www.eecs.yorku.ca/course_archive/2009-10/W/6431/Murphy.pdf @ 2026-12-15]
- F23. factory-core's blind spots (lint rules, i18n config, RPC names) are this kind of coupling. [inferred: from F22 and the replay report's non-import seeds]
- F24. Microsoft Test Impact Analysis always includes previously failing and new tests, and falls back to running all tests on an unknown file type. [docs: https://learn.microsoft.com/en-us/vsts/build-release/test/test-impact-analysis @ 2026-12-15]
- F25. Launchable's confidence-versus-budget curve comes from held-out sessions, and users pick a target on it. [docs: https://help.launchableinc.com/features/predictive-test-selection/requesting-and-running-a-subset-of-tests/choosing-a-subset-optimization-target/how-a-confidence-curve-is-generated/ @ 2026-12-15]
- F26. LambdaMART fits boosted trees to gradients computed within each query's ranked list, so it optimizes NDCG directly. [docs: https://course.ccs.neu.edu/cs6200s14/ssl/paper/to-lambdamart.pdf @ 2026-12-15]
- F27. Library options break zero-dependency or are stale or huge: `ml-xgboost` (MIT, 1.95 MB, last release 2022), `ml-random-forest` (MIT, 2022), `onnxruntime-node` (MIT, 307 MB). [inferred: from the researcher's `npm view` output on 2026-12-15]
- F28. Training on about 3×10⁷ floats takes under 10 s, and scoring 8k candidates under 50 ms. [inferred: from F5 and the feature counts in the design]
- F29. A ranker learned per repository on time-split history, with a budget calibrated on held-out commits and fixed rules always pinned, is the shared practice; fixed hand weights cannot be calibrated per repository. [inferred: from F16,F18,F21,F24,F25]

## What I could not verify

- U1. Whether squash-merge repositories put most commits over the 30-file cap [unknown] Resolve by: counting eligible commits on all 7 projects and making the cap a setting.
- U2. Whether feature interactions matter, for example in base-class ripple [unknown] Resolve by: an A/B of option C against option D on the gate.
- U3. Whether `Math.exp` gives the same bits across Node versions and operating systems [unknown] Resolve by: a CI determinism test on Linux, macOS and Windows, or a fixed sigmoid lookup table.
- U4. Whether the T0 map leaks links that training commits added [unknown] Resolve by: comparing against maps built at each commit's parent on Outline's 50 commits.
- U5. Whether a cross-repository prior helps cold starts [unknown] Resolve by: leaving one repository out in turn across the 7 projects.

## Confidence

High for F1 to F15: the testers' reports and the v4 source in this repository. Medium-high for F16 to F26: papers and official documentation, read through the researcher's report. Medium for F27 and F28: the researcher's own checks and estimates. Medium for F12, F20, F23 and F29: conclusions drawn from the findings above.

## Recommendation

Ship option C (logistic regression per repository, time-split, with a calibrated budget), with option D (a small dependency-free GBDT) behind the same interface; switch to D only if it beats C by at least 0.03 held-out pooled recall@10 on 4 of the 5 benchmark projects. This is Wave 3 in `docs/plans/factory-core-plan.md`: it needs the gap 1 harness to train and judge it, and the Wave 2 link producers as features.

### Options

| Option | For | Against |
|---|---|---|
| A. Hand-tuned weights plus a folder term | Trivial to build | Overfits two repositories; cannot be calibrated per repository |
| B. ROSE as a separate list | Proven; finds non-code links | Cold start; graph-only links stay unranked |
| **C. Logistic regression per repository, time-split, with a calibrated budget** | Deterministic; about 200 lines; w·x explains each result; trains in seconds | Interactions must be written as features |
| D. Small GBDT without dependencies (depth 3, about 60 trees) | Learns interactions; what Meta and Google use | About 400 lines; noisier on small histories |
| E. Libraries (F27) | Mature | Break zero-dependency; stale or huge |

### Design

- **No dependency.** Full-batch gradient descent with L2, fixed iterations, fixed row order, no randomness; weights rounded to 1e-6.
- **Modules.** `lib/rank/history.js`: one time-ordered pass of `git log --name-only --format=%H%x00%at%x00%ae`, keeping raw pair counts (minimum 2, no ratio filter), churn, last-touch time and author sets; authors SHA-256-hashed locally; replaces the `cochange.js` thresholds (F13, F14). `lib/rank/features.js` (versioned schema hash), `model.js` (`lr`, later `gbdt`), `train.js`, `calibrate.js`.
- **Features.** Graph: best path score and hop count per link type, number of distinct paths, log fan-in of the file the link passes through, a flag when that file is a base class or a changed hub. Path: common prefix depth, folder distance, same package or section, shared path tokens. History: ROSE support and both confidences decayed by a 90-day half-life; candidate churn over 14, 90 and 365 days; days since the candidate last changed; author Jaccard. Kind: test or non-test, the extension pair, and whether the candidate's code is read at all.
- **Pool.** Candidates are graph candidates ∪ **same-folder files** ∪ co-change neighbours; otherwise nothing can beat the folder baseline.
- **`factory rank train [--commits 1000] [--holdout 0.2]`.** (1) Take commits with 2 to 30 code files, ordered by time. (2) Build the map once at a cutoff commit T0; train on commits before T0 and hold out the last 20%, after T0. (3) Use each changed file as the seed in turn; the commit's other files are its labels. (4) History features count only commits before the one being scored. (5) Keep all positives and 200 negatives per seed, picked by path hash, which bounds the work at 30k files.
- **Model file** `factory/map/ranker.json`, for example `{"feature_schema":"sha256:…","trained_at_commit":"<sha>","model":"lr","weights":{…},"calibration":{"bins":[…]},"recall_at":{"10":0.31,"20":0.41,"50":0.55},"baseline_same_folder":{"pooled":0.14,"avg_size":34},"holdout":{"commits":180},"budget":{"k":20,"score_cutoff":0.18}}`.
- **Calibration and budget.** Isotonic binning on the held-out set turns scores into probabilities. The CLI states the measurement, for example "In this repo, on 180 held-out commits, the top 20 contained 41% of the files that changed (same folder: 14% with 34 files)." `must_review` = top k ∪ {p ≥ cutoff}, following Meta (F16): k is the smallest list that reaches the target recall (default 0.5), capped at 50; the cutoff is set to reach a precision of at least 0.3. Card rules, declared links and tested-by links are always pinned into `must_review`, as Microsoft TIA always includes failing and new tests (F24).
- **Output.** `must_review[]` with `p` and `explain` (the top 3 contributions w·x, such as "changed together 7/9 (+1.4), same folder (+0.6)"); `full`: every candidate, grouped by section, **nothing dropped**; `ranking: {model, recall_at, trained_at_commit, status}`.
- **Fail safe.** `status:"uncalibrated"` (today's order, no recall claim) if the model is missing, the schema or map version differs, HEAD is over 2,000 commits past training, the clone is shallow, or there are under 150 eligible commits. Files whose code was not read are marked `coverage:"unknown"` (the gap 2 contract) and are never ranked as safe. For cold starts, an optional prior model trained on public repositories outside the benchmark is labelled `model:"prior"`.

### Proof gates

Projects: Actual and Outline with the replay harness; Rabby, scaffold-eth-2, Mercur, NetBox and Grafana, not used to tune features. Last 20% of commits held out; paired bootstrap, 95% confidence interval.

1. On every project, the top-10 pooled recall beats the **whole** same-folder list (21 to 34 files), with the CI lower bound above 0.
2. The top 10 gains at least +0.08 over v4's top 10, and beats a pure ROSE top 10.
3. The predicted `recall_at[20]` is within ±5 points of the observed value on a second, later window.
4. For Grafana's `index.ts`: `must_review` holds at most 50 files, `full` still lists all 8,169, and the query takes under 1 s.
5. Two training runs produce a byte-identical `ranker.json`.

- **Planted faults** (fixture repository): (a) leakage: truncate history after commit c, and the features of c do not change; (b) planted coupling: `a/x.ts` and `z/y.go` share no import and change together in 10 of 12 commits, and y lands in x's `must_review` with `explain` citing co-change; (c) shuffled labels: held-out recall falls to the baseline, or the evaluation leaks; (d) changed schema: the output says `uncalibrated` and keeps the full set.

## Sources

- `factory-core/eval/reports/2026-12-15-replay-v4.md`, `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- `factory-core/lib/impact.js`, `factory-core/lib/map/cochange.js`
- https://ar5iv.arxiv.org/html/1810.05286
- https://engineering.fb.com/developer-tools/predictive-test-selection/
- https://hackthology.com/speculative-testing-at-google-with-transition-prediction.html
- https://mpapad.github.io/publications/pdfs/ICSE-SEIP2019.pdf
- https://www.st.uni-trier.de/diehl/pubs/icse04.pdf
- https://www.eecs.yorku.ca/course_archive/2009-10/W/6431/Murphy.pdf
- https://learn.microsoft.com/en-us/vsts/build-release/test/test-impact-analysis
- https://help.launchableinc.com/features/predictive-test-selection/requesting-and-running-a-subset-of-tests/choosing-a-subset-optimization-target/how-a-confidence-curve-is-generated/
- https://course.ccs.neu.edu/cs6200s14/ssl/paper/to-lambdamart.pdf
