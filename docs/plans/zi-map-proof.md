# /zi-map proof log

Every number here comes from a command anyone can rerun. Nothing in this file is graded by AI.

## Test size limits (Google sizes)
| size | limit | enforced by |
|---|---|---|
| each test | 1 minute | `npm test` runs `node --test --test-timeout=60000` |
| outcome test file (large) | 5 minutes | the test asserts it |
| whole CI job | 10 minutes | `timeout-minutes: 10` in factory-core.yml |

Measured on 2026-12-22:
- The full suite runs in 188 s, with 474 tests and 0 over 1 minute.
- The slowest files are intake-check (42 s), eval-replay (39 s) and the outcome test (29 s).

## Each fix: its locked test fails before the fix and passes after
Rerun with `cd factory-core && scripts/proof.sh`. It runs the locked test against the code before the fix and the code with it, each in a clean git worktree.

| task | before fix | with fix |
|---|---|---|
| M1 | f34d07d: pass 0, fail 1 | 179433c: pass 1, fail 0 |
| M2 | 83d39a1: pass 0, fail 1 | e65a5e3: pass 1, fail 0 |

## Planted bugs: each fix's test must catch them
| task | mutant in the changed lines | caught |
|---|---|---|
| M1 | the move no longer copies exclusions | yes |
| M1 | the exclusion prefix is wrong | yes |
| M2 | the multi-layer branch is never taken | yes |
| M2 | the old silent pick also runs (`continue` removed) | yes |

## Outcome test on real repos (first review list, target 20 or fewer)
The locked outcome test was run against each commit in a clean worktree.

| commit | dokploy | documenso | outline | dokploy migrations not data |
|---|---|---|---|---|
| f796b49 (before fixes) | 225 | 101 | 162 | 443 of 443 |
| 179433c (M1) | 225 | 101 | 162 | 443 of 443 |
| e65a5e3 (M2) | 158 | 87 | 162 | 443 of 443 |

M1 fixes a crash on re-runs, so the counts are not expected to move. M2 cuts Dokploy by 67 items and Documenso by 14. M3 targets the migrations column. M5 to M7 target the list size.

Dokploy shows 225 in a worktree and 224 in the main checkout. The difference is one checkout-dependent file. The comparison holds because every row was run the same way.

## Full suite after each fix
| commit | tests | pass | fail |
|---|---|---|---|
| f796b49 | 468 | 468 | 0 |
| 179433c | 473 | 470 | 0 (3 skipped without the outcome cache) |
| e65a5e3 | 474 | 471 | 0 (3 skipped without the outcome cache) |
