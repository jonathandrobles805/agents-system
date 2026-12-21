# Factory final test: Steps 0–4 on fresh, unseen data

Date: 2026-12-21 · Version 2 · Status: approved by the owner ("set this entire system with these rules … dont miss a single part"). Version 2 adds the owner's five guards, taken from a sibling project's failures: a stuck score, overstated claims, a verifier that is too easy, fixes aimed at the wrong file, and cost. It also folds in the 15 findings of the independent protocol review (`/home/claude/final-protocol-review.md`). · Covers: Step 0 map (`/zi-map`, `factory setup`), Step 1 intake, Step 2 triage, Step 3 locate, Step 4 plan

## Why this test exists

Every earlier eval set was used to tune a fix, so scoring it again mostly measures fit. This test runs once, on data that nobody has seen. The targets, the scorer, the prompts and the code commit are all frozen before any item is known. Every number comes either from git diffs or from blind, checked judgements. The test is built so that it can fail.

## Rules

| # | Rule | Enforced by |
|---|---|---|
| 1 | **Freeze before anything is picked.** Freezing records the code commit, the gates, the scorer and the prompts. The seed is `sha256(frozen.json without seed)`, so nobody chooses it. | `run.mjs freeze` writes `frozen.json`. `pick.mjs`, `run.mjs` and `score.mjs` all refuse to run if the checkout commit or any hash differs. |
| 2 | Targets are written before any result. | `gates.json`, hashed in `frozen.json` |
| 3 | The scorer is written by an independent tester who never reads `factory-core/lib`, and is committed before the run. | `score.mjs` |
| 4 | **The scorer is proven before the run.** Perfect input scores 100%. Empty input scores 0%. One test per gate, and one per planted fault. Fixtures use the real output shapes, including an early insertion that shifts later lines, a rename, a delete, a placeholder for a new file, a code-answerable rate over 5%, focus over 3×, a wrong 4/4 split, a commit mismatch and a missed planted control. | `test/score.test.mjs`. `freeze` refuses if it fails. |
| 5 | **A fresh project meeting every criterion.** TypeScript; a database that is not Prisma; an API; auth; billing or entitlements; installable from the package registry only; never used before. | `pick.mjs project` writes `project.json` with the evidence for each criterion. The candidate is **Dokploy**; Infisical and Twenty failed. |
| 6 | **8 real merged changes, 4 vague and 4 clear, each with 2–30 changed code files,** taken in seeded order. Every skip is logged with its reason. | `pick.mjs items` filters by size and writes `order.json`. The scorer checks that the kept items follow that order and the 4/4 split. |
| 7 | **Opaque ids, and no future history.** An item id is `item-1` to `item-8`. Each worktree is a fresh repository fetched only up to the item's base, so no later commit exists in it. | `run.mjs worktrees` (`git init` + `git fetch <setup> <base>`) |
| 8 | **The answers stay private.** The dataset agent writes the key. The labeller gets `labeller-input.json` (id, request and diff only, no decisions). The owner gets the key plus read-only access to the item's base worktree, so it can judge whether a question was code-answerable. | `F/private/`, plus the read paths each prompt allows |
| 9 | **Blind lane labels**, assigned before triage runs. | `private/labels.json` |
| 10 | **Setup is settled at the parent of the oldest item.** Doing it at HEAD would leak the future. Each worktree then runs `factory init`, which applies the settled `decisions.json`, before building its map. | `run.mjs setup`, `finalize-setup`, `worktrees` |
| 11 | **The Step 0 sample is drawn after setup**, so the maintainer can't see it. | `pick.mjs sample` refuses before `setup/summary.json` exists |
| 12 | Intake runners use the cheaper model. A model owner answers from the key. | `prompts/RUNNER.md`, `prompts/OWNER.md` |
| 13 | Triage, locate (with `--probe`) and plan run as scripts, once each. Nothing is rerun. | `run.mjs steps` refuses a second run |
| 14 | **Every number comes from the frozen scorer.** The truth is the real diff, the key and the blind labels. | `score.mjs` writes `results.json` and `REPORT.md` |
| 15 | **AI grading is checked three ways.** (a) Two independent reviewers grade the same things, and their agreement is reported. Below 0.80 agreement, those numbers can't count toward a pass. (b) Three planted controls are mixed in unmarked: broken copies of real outputs. Both reviewers must fail all three, or the AI-graded parts of that step can't pass. (c) An adversarial auditor challenges every "yes" and every absolute claim. A "yes" stands only if the auditor finds no counterexample. | `run.mjs plant`, `prompts/REVIEWER.md` (run twice), `prompts/AUDITOR.md`, `score.mjs` |
| 16 | **Evidence must be real.** A `path:line` must exist at the item's base or commit, or a quoted line must appear word for word in the file it cites. Anything else counts as "no". | `score.mjs` checks every evidence string |
| 17 | **Overclaims are counted.** The scorer tests every absolute claim the factory made against the diff: a file marked "No impact" that the change edited; a security row saying "not touched" when the diff touches that area; "additive" when an export was removed or renamed; a lane below the blind label with the reason "no contract changed". | `score.mjs` overclaim table, gated in `gates.json` |
| 18 | **A failure ledger.** Every failure records its step, item, metric, evidence and the producer file responsible (`gates.json` `ledger_producers`). A fix round must cite ledger rows and change those files. Tooling bugs go on a separate list and never count as fixes. | `results.json` `ledger`, `tooling_bugs` |
| 19 | **A budget:** at most 25 agent calls and 3 hours of wall time, both recorded. Going over is a failure of its own. | `run.mjs` logs each agent start and end in `F/runlog.jsonl`. The scorer reads it. |
| 20 | **All 8 items are reported**, with raw counts beside every ratio, and per-item medians next to pooled totals. | `score.mjs` fails if an item is missing |
| 21 | **Void rules.** A harness failure voids the run before anyone reads results: an install failure, out-of-memory, a crash, or a missing artifact. An agent that breaks its read rules voids its item, as shown by its transcript. Two voided items void the run. | `run.mjs`, `score.mjs`, kept transcripts in `F/transcripts/` |

## Pass marks

The marks are frozen in `gates.json`. A step **passes** at its target. It is **ready with limits** at its baseline, where an owner-accepted baseline exists. It **fails** otherwise, and is **void** under rule 21.

| Step | Target | Baseline |
|---|---|---|
| 0 Map | 0 unowned files; setup exits 0 after `/zi-map`; first review list ≤ 20 items; spot check of 20 sampled files ≥ 90% right | spot check ≥ 80% |
| 1 Intake | outcome-decision recall ≥ 0.90; code-answerable questions ≤ 5%; ≤ 1 question per clear item; every goal passes the check | recall ≥ 0.74 |
| 2 Triage | agreement with blind labels ≥ 80%; under-triage ≤ 5% | agreement ≥ 77% |
| 3 Locate | outside No impact ≥ 95% (existing files); strict recall ≥ 0.60; focus median ≤ 3×; Must hunks hit ≥ 80% (base side) | none. Pass or fail only; the Rallly numbers are shown for context |
| 4 Plan | `--check` passes on all; every AC has an owner task and a test; "a builder can start" ≥ 7 of 8; every risky part tagged ≥ 7 of 8 | 6 of 8 for both |
| Overclaims | 0 | ≤ 1 |
| Grader | agreement ≥ 0.80; 3 of 3 controls caught by both reviewers | — |
| Budget | ≤ 25 agent calls, ≤ 3 hours | — |

"Tags equal triage's" is true by construction, because plan copies triage. It is reported, not gated.

## How each number is measured

- **Changed code files.** From `git diff --no-color --name-status <base> <commit>`. Excluded: tests (`test`, `spec`, `integration-spec`, `e2e`, `__tests__`, `testing/`), stories, docs, lockfiles, snapshots, images, locale data (including generated locale files), CI (`.github/`), Dockerfiles and compose files. This matches locate's own non-code list. Renames count under the new path. Deleted files count as existing files. Added files are new files: they enter strict recall, and a locate `new` entry whose folder matches the added file's folder counts as a hit.
- **Hunks.** From `git diff --no-color -U0 <base> <commit>`, using the old-side range, because locate runs on base. A pure insertion counts at its anchor line. A hunk is hit if any listed range of that file overlaps it.
- **Focus.** (Must + Should) ÷ real changed code files, per item. The median is reported.
- **Triage.** Agreement is a lane equal to the label. Under-triage is a lane below the label.
- **Intake.** Each reviewer marks every key decision as `as-key`, `differently` or `absent`, citing the goal line. After the auditor's challenges, recall is the share marked `as-key` by both reviewers. Code-answerable is the share of owner answers marked `code` out of all questions. Clear-item questions is the count of questions per clear item.
- **Step 0.** The first `factory setup` gives the review-list size. `factory sections` gives unowned files. The 20-file spot check is graded by both reviewers.
- **Agreement.** The share of identical yes/no and mark answers between the two reviewers, over every AI-graded answer.

## Data layout

All paths are under `F=/home/claude/final`.

| Path | Written by | Shape |
|---|---|---|
| `F/frozen.json` | `run.mjs freeze` | `{code_commit, gates_sha256, scorer_sha256, prompts_sha256, seed, at}` |
| `F/project.json` | `pick.mjs project` | `{name, url, clone, head, install, criteria: {criterion: evidence}}` |
| `F/order.json` | `pick.mjs items` | `{seed, commits: [{commit, base, date, files, subject}]}`, in seeded order |
| `F/private/items.json` | dataset agent | `{items: [{id, commit, base, kind, request, decisions: [{id, question, answer, outcome}], answers_for_clear}], skipped: [{commit, reason}]}` |
| `F/private/labeller-input.json` | `run.mjs` | `[{id, request, base, commit}]`. No decisions. The labeller reads the diff from `F/setup/source`. |
| `F/private/labels.json` | labeller | `[{id, lane, reason, confidence}]` |
| `F/private/controls.json` | `run.mjs plant` | `{map: {viewId: realId or "control"}, controls: [{id: viewId, from: realId, fault, expect}]}`. Never shown to reviewers or the auditor. |
| `F/private/review-key.json` | `run.mjs plant` | The key the reviewers and the auditor read: the 8 real items plus the 3 controls (each a copy of its source item's key entry), under shuffled opaque ids `item-1`…`item-11`. Real ids are renamed in `res/`, `out/` and `queue/` copies under `F/review-view/`, so no id or file name marks a control. |
| `F/tasks/<id>.json` | dataset agent | `{id, request, repo: F/work/<id>}` |
| `F/setup/source` | `run.mjs setup` | the project clone at the parent of the oldest item |
| `F/setup/summary.json` | `run.mjs finalize-setup` | `{first_review_items, unowned_files, review_items, exit}` |
| `F/sample.json` | `pick.mjs sample` | `{seed, files: [path]}` |
| `F/queue/<id>/<n>.{q.txt,a.txt,meta.json}` | runners, owner | meta is `{decision_id or null, kind: decision, request, code, no-preference or bundled}` |
| `F/out/<id>/goal.md` | runners | the agreed goal |
| `F/res/<id>/{triage,locate,plan}.json`, `intakecheck.exit`, `plancheck.exit` | `run.mjs steps` | step outputs. Control items are copies of real outputs with one planted fault. |
| `F/review/{a,b}.json` | the two reviewers | the shape in `prompts/REVIEWER.md` |
| `F/review/audit.json` | auditor | `[{target: reviewer and answer path or claim, upheld: bool, counterexample, evidence}]` |
| `F/runlog.jsonl` | `run.mjs` | one line per agent start and end: `{agent, prompt, at, event}` |
| `F/transcripts/` | the orchestrator | each agent's final report |
| `F/results.json`, `F/REPORT.md` | `score.mjs` | every metric, the overclaims, agreement, controls, the ledger, tooling bugs, budget and a verdict per step |

## Run order

Every command refuses if `frozen.json` is missing or the checkout has moved since freezing.

1. `run.mjs freeze` runs the scorer's tests, pins the commit and the hashes, and derives the seed.
2. `pick.mjs project <url>` checks the criteria. `pick.mjs items` writes the seeded order, filtered to 2–30 code files.
3. The dataset agent writes the key. Then `run.mjs labeller-input` runs, followed by the labeller.
4. `run.mjs setup` sets up at the parent of the oldest item. The maintainer runs `/zi-map`. Then `run.mjs finalize-setup` writes the summary, and `pick.mjs sample` draws the spot-check files.
5. `run.mjs worktrees` builds history-free worktrees at each base, then runs `factory init --force`, which re-applies `decisions.json` over the copied config, `map build` and `rank train`.
6. The owner and the 8 runners run in parallel. Create `F/queue/DONE` once all 8 goals exist.
7. `run.mjs steps` runs once. `run.mjs plant` writes the 3 controls. `run.mjs status` must show every artifact present, otherwise the run is void.
8. The two reviewers run separately, with neither seeing the other. Then the auditor runs.
9. `score.mjs` writes `results.json` and `REPORT.md`. Copy the report to `factory-core/eval/reports/<date>-final-test.md`.

## Stop rules

- There is one run, then a verdict. No fixes and no reruns happen during the run.
- A failed step goes into a fix round. The round lists the ledger rows it targets and changes their producer files; tooling bugs are fixed separately and don't count. The next check uses a fresh set of 8 changes, with a new seed taken from the new freeze.
- At most 2 more fix rounds are allowed. After that, the owner accepts the recorded limits or stops.
- A run is void under rule 21. A void run is repaired and run again on the same frozen data, because nobody has read its results. A repair may change only the harness (`factory-core/eval/final/*.mjs` except `score.mjs`) or the environment, never the factory code, the gates, the scorer or the prompts. `run.mjs refreeze --void` records the new harness commit and keeps the seed and the items. The scorer checks that only harness files changed between the two commits.

## Time and models

The target is 1.5–2 hours. The hard cap is 3 hours and 25 agent calls.

- Runners, the owner, the labeller, the dataset agent and the maintainer use the cheaper model.
- The two reviewers and the auditor use the strongest model.
