VERDICT: not ready for the measurement harness + learned ranker (replay, select, score and the ranker itself pass; two major defects: `eval plant`/`gate` scores decoys and plants wrongly once a ranker exists, and a ranker trained on future commits is accepted as calibrated)

# Independent tester C: eval harness and learned ranker

Tool: factory-core ed131d7, tested black-box against README.md, eval/README.md and plan gates 1.4 and 3.1; source read only after a failure. Scripts: /home/claude/indep/C/scripts/, outputs: /home/claude/indep/C/out/.

## Setup
| Repo (full clone) | Files | Commits | HEAD |
|---|---|---|---|
| documenso/documenso (B2B e-signing) | 3,281 | 4,280 | 995552ad0 |
| safe-global/safe-wallet-web (web3 wallet) | 9,640 (just over 8k; kept because the brief names it) | 6,437 | d0c52912a |

1. `eval select --count 40 --holdout 1`: the newest 40 eligible commits, all held out.
2. T = parent of the oldest selected commit (documenso 7ce827bae, safe f487e0ecc). Every selected commit's parent descends from T.
3. `rank train` at T, in a fresh repository holding only the history up to T (`scripts/train_at.sh`). Its ranker.json goes into the replay config.
4. `eval replay --jobs 2`, once with that ranker and once with none (today's uncalibrated order).

## Results (95% CIs, bootstrap over commits)
| | documenso | safe-wallet-web |
|---|---|---|
| Queries / commits / true files | 146 / 40 / 832 | 159 / 40 / 1188 |
| **Top 10, learned** | **0.275 [0.170, 0.423]** | **0.262 [0.209, 0.338]** |
| **Top 20, learned** | **0.343 [0.228, 0.500]** | **0.317 [0.257, 0.406]** |
| **Full list** | **0.621 [0.488, 0.756]** | **0.520 [0.433, 0.625]** |
| must_review | 0.413 [0.309, 0.558] | 0.394 [0.326, 0.472] |
| Top 10 / 20 / full, uncalibrated | 0.158 / 0.228 / 0.572 | 0.205 / 0.284 / 0.471 |
| Same folder, nearest 10 / 20 (harness) | 0.160 / 0.197 | 0.185 / 0.268 |
| Whole same folder (my script) | 0.155 [0.058, 0.272], 19.5 files | 0.147 [0.097, 0.225], 12.0 files |
| Top 10 minus whole same folder (paired) | +0.120 [+0.001, +0.300] | +0.114 [+0.055, +0.180] |
| Harness lift @10 / @20 over best baseline | +0.102 [0.038, 0.193] / +0.145 [0.088, 0.234] | +0.077 [0.040, 0.124] / +0.050 [0.004, 0.101] |
| `eval gate` vs uncalibrated, @10 | +0.118 [+0.068, +0.187] | +0.057 [+0.031, +0.093] |
| Full list size, mean / median / max | 383 / 345 / 1,128 | 415 / 247 / 2,180 |
| must_review size | max 50 (104 of 146 at 50) | max 50 (99 of 159 at 50) |
| Answer status | 6 complete, 101 partial, 39 unknown | 0 complete, 123 partial, 36 unknown |

**Calibration (claim at T vs observed on the later 40 commits).**

| k | documenso claim → seen | safe claim → seen |
|---|---|---|
| 10 | 0.311 → 0.275 (−3.6 pts) | 0.260 → 0.262 (+0.2) |
| 20 | 0.380 → 0.343 (−3.7 pts) | 0.332 → 0.317 (−1.5) |
| 50 | 0.460 → 0.413 (−4.7) | 0.410 → 0.394 (−1.6) |

The per-file `p` is overconfident. Over the top 50 candidates the expected calibration error is 0.100 (documenso) and 0.109 (safe). Files with p ≥ 0.5 have a mean p of 0.73 / 0.69, but only 36% / 33% of them changed.

**Plan 3.1 gates on these two repos.**
- Top 10 beats the whole same-folder list with CI lower bound above 0: **pass** on both (documenso only just, +0.001).
- `recall_at[20]` within ±5 points on a later window: **pass**.
- Top 10 ≥ before + 0.08: documenso **passes** (+0.118), safe **fails** (+0.057). "Before" is today's uncalibrated order, not v4.
- Byte-identical ranker.json: **pass**.

**Runtime** (2 cores, nothing else running):

| Step | documenso | safe |
|---|---|---|
| `map build` | 2.8 s | 6.7 s |
| `rank train` | 14.5 s | 24.7 s |
| `impact` | about 0.5 s | 0.7 s (1.1 s on a hub file, 1,756 candidates) |
| `eval replay`, 40 commits | 5 m 38 s | 10 m 34 s |

## Independent recall check (not trusting the harness)
`scripts/indep_replay.py` makes its own worktree at each parent and rebuilds the map and co-change history. It runs `factory impact <seed> --json` and takes the truth from `git diff --name-status --no-renames`. Then it checks each true file against must_review, the top 10, the top 20 and the full list.

I ran it on **all 80 commits (305 queries)**, not just a sample:
- **0 rank mismatches.** Counts equal the harness's: documenso 229/832 top 10, 285 top 20, 517 full, 344 must_review; safe 311 / 377 / 618 / 468.
- My bootstrap CIs agree with the harness's to within 0.01.
- The only difference is the truth set: the harness drops `.snap` and lock files (D3).

Other harness checks, all passed:
- **Determinism:** two replays gave byte-identical scores.json (b20e97d0…); two plant runs were identical; no machine paths in the output.
- **Selection:** 0 rule violations in my own re-check.
- **Tampering:** an edited corpus is refused ("sha256 mismatch", exit 1).
- **Score:** Wilson intervals (3/4 → [0.3006, 0.9544]) and kappa (0.6296) match my own calculation.
- **Gate:** exits 1 on a regression (−0.118 [−0.187, −0.067]), on unlabelled samples, on a baseline from another corpus and on a non-eval file.

## Ranker contract checks
- On all 305 queries, must_review never had more than 50 files and every entry had 1–3 `explain` reasons. must_review ⊆ candidates, `full` = `candidates`, and the text output printed all 1,070 entries.
- All 39 explain file:line reasons I read were real. A card rule (rank 531) was pinned into must_review.
- Each case below fell back to `uncalibrated` with the reason, pins + top 20 and no `p`:
  - shallow clone (`--depth 50`), and a calibrated ranker copied into a shallow clone;
  - only 64 usable commits;
  - 2,164 and 2,024 commits past training;
  - a training sha that does not exist;
  - another feature schema, map version 1, broken JSON;
  - `route:`/`env:` targets.
- No leak through other refs: training at T with all refs present and with only the history up to T gives the same bytes.

## Defects

**D1 (major): a ranker trained on commits after HEAD is accepted as `calibrated`, so a replay can leak answers.**
- Repro: `git worktree add --detach wt HEAD~1`, copy in a factory/ whose ranker was trained at HEAD (995552ad0), rebuild the map, then `factory impact apps/docs/content/docs/concepts/field-types.mdx --json`.
- Expected (README): "…a training commit not in the history … the answer says `\"status\": \"uncalibrated\"`".
- Actual: `calibrated`, although `git merge-base --is-ancestor 995552ad0 HEAD` fails. `eval replay` neither checks the ranker's age nor records the ranking status in scores.json, so a leaked run looks normal.
- Measured effect was small: top 10 0.280 vs 0.275, top 20 0.339 vs 0.343. But the printed claim comes from the same commits being judged.
- Cause: lib/rank/model.js:294–300 counts commits from training to HEAD and never checks ancestry.

**D2 (major): `eval plant` treats "in the ranked list" as "linked", so `eval gate` fails decoys that are fine and passes plants that were missed.**
- Repro: `factory eval plant --config <cfg with ranker.json>` on documenso gives "decoys: 27 of 37 linked" and route "1/1 found". Without a ranker: "12 of 37" and route "0/1, 1 silent miss".
- Expected: decoys in comments must not link, and the gate exits 1 if any does (eval README). The main README says "Comments are ignored".
- Actual: all 14 comment decoys are flagged. I recreated `// import { cn } from './multiselect';` by hand: map.json has no edge from it, and the file is listed only as "same folder as …multiselect.tsx". Plants sit next to their target, so with a ranker they always count as "found".
- Cause: lib/eval/plant.js:152 `list.includes(d.file)` checks candidates, not links.

**D3 (minor): the truth set leaves out ignored files.** The eval README says truth is "every other changed file … in every language", but `.snap` and lock files are dropped. On safe that is 55 of 1,243 true files; with them, top 10 is 0.250, not 0.262.

**D4 (minor): help text.** `factory --help` and every `eval <sub> --help` print the same generic text plus leaked source comments ("Output is never followed by process.exit()…"). The eval flags (and the undocumented `--at`) show only in the unknown-flag error.

**D5 (minor): ranker.json.** README: "held-out recall at k = 1 to 50 with a 95% interval". Actual: k ∈ {1, 2, 3, 5, 10, 20, 30, 50}, with a CI only at 10 and 20.

**D6 (minor): eval select.** `--holdout 1.5` is accepted without error. Single-file commits are omitted from `skipped` without a reason (11 of 58 on documenso), though the README says it "says why".

**D7 (minor): explain for a pinned card rule.** It lists ranking features ("changed 44 times…") but not the rule or its `why`.

**D8 (minor): `p`** is about 2× overconfident (see Calibration). It is not claimed to be calibrated, but it is named like a probability.

## Re-test on 6140974

VERDICT: ready for the measurement harness + learned ranker. All 8 defects (D1–D8) pass. The new findings are minor. One plan gate per repo now fails on these two repos (see Gates).

Same corpora as before: `eval select` picked the same 40 commits and the same T on both repos. The rankers were retrained at T because the format changed. Outputs: /home/claude/indep/C/out2/.

### Defects D1–D8
| # | Before (ed131d7) | After (6140974) | Result |
|---|---|---|---|
| D1 future-trained ranker | `calibrated` in a worktree at HEAD~1 | `uncalibrated`: "trained on commits not in this history (995552ad0…)". A ranker from safe-wallet-web used in documenso is refused the same way. **Forced leak:** `eval replay --factory` with the ed131d7 binary and its HEAD ranker gives "LEAK: 8 queries…", and `eval gate` fails with "ranked by a model trained on the commit or later" (exit 1). | PASS |
| D2 plant/decoys | Ranker 27/37 decoys "linked", route plant "found"; no ranker 12/37, route miss | 6/37 linked, identical with and without the ranker: 0 of 14 comment decoys, 0 import-in-string. The 6 left are all env names inside a string. The route plant is reported as a silent miss both ways. | PASS |
| D3 truth | `.snap` and lock files dropped | In the truth as `generated` (documenso +20, safe +66), shown separately in `by_label` | PASS |
| D4 help | Generic text plus leaked source comments | Each command and eval subcommand prints its own usage and flags; 0 leaked comment lines | PASS |
| D5 ranker.json k values | README said k = 1–50 | README now lists the 8 k values and says the CI is at 10 and 20 only. This matches the file. | PASS |
| D6 select | `--holdout 1.5` accepted; single-file commits not listed | `--holdout 1.5` and `0` exit 1. Single-file commits are listed with their reason (documenso skipped 7 → 18, safe 4 → 13) | PASS |
| D7 pinned explain | Ranking features only | "card rule: packages/ui/primitives/button.tsx - test pin" comes first, calibrated and uncalibrated | PASS |
| D8 `p` | ECE 0.100 / 0.109; p ≥ 0.5 changed about half as often as p said | Platt-scaled: ECE **0.015 / 0.024**. The top bin (p ≈ 0.92–0.94, n = 10 / 18) is still high: observed 0.70 / 0.50. | PASS |

### Independent recall check, re-run on all 305 queries
My script now counts every changed file in the truth: documenso 852, safe 1,254. It matches `eval replay` exactly:
- **0 rank mismatches and 0 truth differences.**
- documenso: must_review 343, top 10 229, top 20 285, full 517 (the same hits as before; only the truth grew).
- safe: 468 / 311 / 377 / 618.
- Replays are byte-identical: two documenso runs gave 21b56bb5…, and `--jobs 1` equals `--jobs 2`. The same `rank train` twice gives the same ranker.json (857a4802…).

### Results (95% CIs)
| | documenso | safe |
|---|---|---|
| Top 10 / 20, learned | 0.269 [0.167, 0.413] / 0.335 [0.224, 0.484] | 0.248 [0.202, 0.315] / 0.301 [0.248, 0.375] |
| Full list / must_review | 0.607 / 0.403 | 0.493 / 0.373 |
| Uncalibrated top 10 / 20 / full | 0.154 / 0.223 / 0.559 | 0.194 / 0.269 / 0.446 |
| Same folder: nearest 10 / whole folder | 0.156 / 0.160 (19.5 files) | 0.185 / 0.140 (12.0 files) |
| Top 10 minus whole folder | +0.109 [−0.006, +0.281] | +0.108 [+0.053, +0.166] |
| Harness lift @10 / @20 | +0.079 [0.004, 0.168] / +0.123 [0.023, 0.232] | +0.063 [0.029, 0.108] / +0.027 [−0.025, 0.079] |
| Gate vs uncalibrated, @10 | +0.115 [+0.066, +0.181] | +0.054 [+0.029, +0.086] |

Unchanged from the first run:
- **List sizes:** full list mean 383 / 415, max 1,128 / 2,180; must_review ≤ 50 on all 305 queries.
- **Ranking status:** 146/146 and 154/159 calibrated. The other 5 are seeds the map doesn't hold, so they are uncalibrated with "file targets only".

**Calibration, claim → observed:**

| k | documenso | safe |
|---|---|---|
| 10 | 0.311 → 0.269 (−4.2 pts) | 0.260 → 0.248 (−1.2) |
| 20 | 0.380 → 0.335 (−4.5) | 0.332 → 0.301 (−3.1) |
| 50 | 0.460 → 0.403 (−5.8) | 0.410 → 0.373 (−3.7) |

Part of documenso's drift comes from the new truth set: its 20 generated files (lock files) are never in any list. On the old truth set top 20 was 0.343.

**Gates.**
- `recall_at[20]` within ±5 points: pass on both (−4.5, −3.1).
- Top 10 beats the whole same-folder list with CI lower bound above 0: documenso now **fails** (−0.006, the stricter truth), safe passes.
- Top 10 ≥ before + 0.08: documenso passes (+0.115), safe fails (+0.054).

**Runtime:**

| Step | documenso | safe |
|---|---|---|
| `map build` | 2.8 s | |
| `rank train` | 14.4 s | 40 s (shared CPU) |
| `impact` (median) | 0.66 s | 0.94 s |
| `eval replay`, 40 commits | 5 m 00 s | 11 m 44 s (shared CPU) |

### Fallbacks, re-checked with new-format rankers
Every case below was `uncalibrated` with its reason, gave pins + top 20 and no `p`:
- shallow clone, and a calibrated ranker in a shallow clone;
- only 64 usable commits;
- 2,164 and 2,024 commits past training;
- a fake sha, a ranker from another repo;
- another schema, map version 1, broken JSON;
- an old-format ranker (refused as "another feature schema");
- an `env:` target.

### New attempts to get a wrong number
1. **Forced answer leak** (old binary + HEAD ranker through `--factory`): caught, LEAK printed, gate exit 1. PASS.
2. **`select --at 7ce827bae`:** all 10 commits are ancestors of the ref. PASS.
3. **Ranker from another repository:** refused. PASS.
4. **N1 (minor): an empty measurement passes the gate.** `eval replay --split tune` on a corpus that is all held out gives "0 queries on 0 commits" and exit 0. `eval gate` on that file says "Gate passed". The text output prints "Ranking: ." A CI job that measures nothing goes green.
5. **N2 (minor): a ranker.json without `platt` crashes impact.** The file is valid JSON with the current schema but no `platt` key. `factory impact <file> --json` exits 1 with "Cannot read properties of undefined (reading 'a')". Expected: the same `uncalibrated` fallback that broken JSON gets.
6. **N3 (minor, not covered by the README):** hand-edited claims are accepted as `calibrated`. `recall_at` set to 0.99 is shown as the claim. A Platt scaling of `{a: 5, b: 3}` makes the top p 0.9999. Inverting the weights is accepted too. There is no integrity check on ranker.json; the README only says it is "generated".

## Re-test 2 on 11497d9

VERDICT: ready for the measurement harness + learned ranker. N1–N3 pass. One new minor gap: the gate compares only the queries two results files have in common.

Rankers retrained at T (7ce827bae). Outputs: out3/.

### N1–N3
| # | Before (6140974) | After (11497d9) | Result |
|---|---|---|---|
| N1 empty measurement | `eval replay --split tune` on an all-held-out corpus: "0 queries", exit 0; `eval gate` "Gate passed"; "Ranking: ." | Replay exits 1: "Nothing measured: 0 queries on split \"tune\"…". Gate exits 1: "0 queries measured, nothing to judge" | PASS |
| N2 ranker.json without `platt` | `impact` crashed, exit 1, "Cannot read properties of undefined (reading 'a')" | `uncalibrated`, must_review 20, no `p`. Same for `platt: null` and a string `a` | PASS |
| N3 hand-edited claims | All accepted as `calibrated`: `recall_at` 0.99; Platt `{5, 3}` gave p 0.9999; inverted weights | `uncalibrated`, "factory/map/ranker.json was edited after training", for all of these plus a changed `trained_at_commit`, a changed `map_version` and a removed `integrity` | PASS |

The check doesn't refuse valid files that are only formatted differently: the same ranker reordered and indented is still `calibrated`. My two attempts to recompute `integrity` after a tamper were both refused.

### Independent recall check (documenso, all 40 commits / 146 queries)
- Same 40 commits; `eval replay` took 6 m 17 s.
- My script (`scripts/indep_replay2.py`) matches it exactly: **0 rank mismatches, 0 truth differences**.
  - must_review 343/852 (0.403), top 10 229 (0.269), top 20 285 (0.335), full 517 (0.607).
- 146/146 queries calibrated.
- must_review ≤ 50, and full = candidates on every query.
- ECE of `p` is 0.022 (by bin midpoint).
- Status moved from 6 complete / 101 partial to 0 / 107 (39 unknown); recall unchanged.

### Fallbacks
Each case is `uncalibrated` with its reason, gives pins + top 20 and no `p`:

| Case | Reason given |
|---|---|
| Shallow clone with a calibrated ranker | shallow clone |
| 64 usable commits | only 64 usable commits, need 150 |
| 2,164 commits past training | HEAD more than 2,000 commits past the model |
| Feature schema changed | another feature schema |
| The 6140974 ranker | another feature schema |
| Broken JSON | not valid JSON |
| `env:` target | ranks file targets only |
| Fake sha | edited after training (the integrity check now fires first) |

### New attempts to get a wrong number
1. **Edit only the `summary` of a regression results file** (copy the better run's recall into it): the gate still fails, with recall@20 −0.112 [−0.165, −0.062]. It recomputes from the per-query ranks. PASS.
2. **Corpus from another repository** (safe's corpus replayed in documenso): error "invalid reference: f487e0ecc…", no numbers. PASS.
4. **N4 (minor): the gate passes on a small subset of the baseline's queries.**
   - Repro: take the uncalibrated replay (`out2/doc-scores-nr.json`), which correctly fails `eval gate --against out2/doc-scores.json` with −0.115 @10. Delete its 106 queries that got worse, keeping 40 of 146.
   - Result: "recall@10 change +0.000 … over 40 paired queries. Gate passed."
   - The gate pairs on shared queries only and never checks coverage of the baseline's corpus; scores.json has no integrity hash.
   - A run that legitimately measured fewer queries (`--seeds 1` against a `--seeds 5` baseline) would pass the same way.
   - Expected: fail or warn when fewer queries are paired than the baseline has.

## Regression check on 011b63a

VERDICT: ready for the measurement harness + learned ranker. No regressions on documenso, and N4 passes. Outputs: out4/.

**Replay** (same 40 commits, 146 queries; the T-trained ranker is still accepted as calibrated):
- Top 10 0.269 [0.167, 0.413], top 20 0.335, full list 0.607. These are the same as on 11497d9.
- "Ranking: calibrated 146."
- results files now carry `integrity`.
- Gate against the uncalibrated run passes (+0.115 [+0.066, +0.181] @10). The reverse direction fails (−0.112 @20).
- Replay took 12 m 57 s. The machine was shared (load average about 5), so this is not comparable with earlier timings.

**Independent recall check** (all 146 queries):
- **0 rank mismatches, 0 truth differences.**
- must_review 343/852, top 10 229, top 20 285, full 517.
- must_review ≤ 50, full = candidates, ECE of `p` 0.022.

**N4: comparing a subset of queries (before → after).** On 11497d9, deleting the 106 worse queries from a regression results file gave "Gate passed" over 40 paired queries. Now the gate fails (exit 1) every way I tried:

| Attempt | Gate message |
|---|---|
| The same subset, `integrity` kept | "edited after \"eval replay\" wrote it … re-run \"eval replay\"" |
| The same subset, `integrity` removed | Same message |
| `--seeds 1` run against a `--seeds 5` baseline (same 3-commit corpus) | "5 of the baseline's 8 queries are missing" |
| 3-commit run against the 40-commit baseline | "138 of the baseline's 146 queries are missing" |

**Old results files:** a 11497d9 `scores.json` is refused with the same "edited after" message, as announced.

**Result: N4 PASS.**
