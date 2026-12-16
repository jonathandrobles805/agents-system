# factory-core evaluation

Evidence for every claim made about factory-core's accuracy. Nothing here is written by the authors of the code under test.

## How the reports were produced

- **Independent testers.** Agents that did not write factory-core, were allowed to read only its README, never its source, and could not edit it. The authors could not edit their tests.
- **Frozen acceptance suite.** Written from the README before any real-project run, then hashed. Later runs change only the path of the tool under test.
- **History replay.** For real commits, `factory impact` is asked about one changed file at the commit's parent. Its list is compared with the files the commit really changed (recall, precision, the same-folder baseline).
- **Held-out data.** Each project's newest commits and one project nobody used during development (Outline) are kept for judging, never for tuning.

## Reports

| File | What it measures |
|---|---|
| `reports/2026-12-15-acceptance-v4.md` | README promises, link precision and robustness on RealWorld, ProShop and Actual |
| `reports/2026-12-15-benchmark-v4.md` | Five public projects of different kinds (wallet extension, Solidity + TS, marketplace, Python, a 26,000-file Go + TS repo): coverage, precision, scale |
| `reports/2026-12-15-replay-v4.md` | History replay on Actual (original and held-out commits) and on Outline (unseen) |

Reports are copied verbatim. They cover public repositories only. Private projects are measured the same way, but their reports stay out of this public repository.

What these results mean, and the plan they lead to: `docs/research/factory-core-impact-map-gaps.md`, `docs/decisions/0020-factory-core-impact-map.md`, `docs/plans/factory-core-plan.md`.
