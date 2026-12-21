# Factory final test: Steps 0–4 on fresh, unseen data

Date: 2026-12-21 · Status: approved by the owner ("set this entire system with these rules … dont miss a single part"), 2026-12-21 · Covers: Step 0 map (`/zi-map`, `factory setup`), Step 1 intake, Step 2 triage, Step 3 locate, Step 4 plan

## Why this test exists

Every earlier eval set was used to tune a fix, so scoring it again mostly measures fit. This test runs once on data that nobody has looked at, with targets, scorer and checklist frozen before any result exists. It is built to be able to fail.

## The fourteen rules

| # | Rule | Where it is enforced |
|---|---|---|
| 1 | One code commit, recorded before the run; no code change until the verdict | `run.mjs` writes `frozen.json` (code commit, gates hash, scorer hash); `score.mjs` refuses a run whose `frozen.json` does not match |
| 2 | Targets written before any result | `factory-core/eval/final/gates.json`, committed; its sha256 is in `frozen.json` |
| 3 | Scorer written by an independent tester (not a builder), committed before results | `factory-core/eval/final/score.mjs`; the author never reads `factory-core/lib` |
| 4 | Scorer proven on fake outputs first: perfect → 100%, empty → 0%, each planted fault caught | `factory-core/eval/final/test/score.test.mjs`; `run.mjs` stops if it fails |
| 5 | Fresh project, never used before, with TypeScript, a database (no Prisma, so the compiler probe can install), an API, auth and billing or entitlements | `pick.mjs project` checks the criteria and records the evidence in `project.json` |
| 6 | 8 real merged changes, 4 vague and 4 clear, picked by script with a fixed seed | `pick.mjs items --seed <seed>`: seeded order of qualifying commits; the dataset agent takes them in order and logs every skip with a reason |
| 7 | Real decisions written by a separate agent and kept private | `/home/claude/final/private/items.json`, outside the repo; builders, runners and the labeller never read it |
| 8 | Lane labels assigned blind, before triage runs, by a separate labeller | `/home/claude/final/private/labels.json`, written from the lane definitions, the diff and the request only |
| 9 | Step 0 runs once with a simulated maintainer through `/zi-map` | `MAINTAINER.md`; `factory setup` must exit 0 at the end |
| 10 | Intake runners use the cheaper model; a model owner answers from the private key | `RUNNER.md`, `OWNER.md`; file queue in `/home/claude/final/queue/` |
| 11 | Triage, locate and plan run as scripts on the agreed goals | `run.mjs steps` |
| 12 | Every number comes from the frozen scorer, with the real git diff and the private key as truth | `score.mjs` → `results.json` and `REPORT.md` |
| 13 | The reviewer only judges what a script cannot, on a fixed yes/no checklist, with a cited file and line per answer, in one pass capped at 30 minutes; it cannot fix or rerun anything | `REVIEWER.md`; `score.mjs` rejects an answer without evidence and counts it as "no" |
| 14 | All 8 changes are reported, with raw counts; none is dropped | `score.mjs` fails if any item is missing from any step |

## Pass marks

The marks are frozen in `gates.json`. A step **passes** when it meets the target, is **ready with limits** when it meets the baseline the owner already accepted, and **fails** otherwise.

| Step | Target | Baseline |
|---|---|---|
| 0 Map | 0 unowned files; `factory setup` exits 0 after `/zi-map`; review list ≤ 20 items; reviewer spot check of 20 seeded files ≥ 90% correct placement and risk tags | as target, spot check ≥ 80% |
| 1 Intake | outcome-decision recall ≥ 0.90 (hand-graded by the reviewer against the key); code-answerable questions ≤ 5%; every goal passes `factory intake check` | recall ≥ 0.74 |
| 2 Triage | agreement with blind labels ≥ 80%; under-triage ≤ 5% | agreement ≥ 77% |
| 3 Locate | existing changed code files outside No impact ≥ 95%; strict recall (Must, Should, Regenerate) ≥ 0.60 with Must+Should ≤ 3× the real count (median); Must hunks overlapped ≥ 80% (base side) | outside No impact ≥ 92%; strict recall ≥ 0.45 (the Rallly level); hunks ≥ 65% |
| 4 Plan | `factory plan --check` passes on all; every AC has an owner task and a test; risk tags equal triage's; reviewer "a builder can start" ≥ 7 of 8 | reviewer ≥ 6 of 8 |

## How each number is measured

- **Changed code files.** These come from `git diff --name-status <base> <commit>`, excluding tests, docs, lockfiles, snapshots, images and locale data. The exclusion rules are listed at the top of `score.mjs`. Added files count separately as new files: they enter strict recall, and the outside-No-impact rate covers existing files only.
- **Hunks.** These come from `git diff -U0 <base> <commit>`, using the old-side range, because locate runs on the base commit. A pure insertion counts at its anchor line. A hunk is hit when any listed range of that file overlaps it.
- **Focus.** For each item, (Must + Should entries) ÷ (real changed code files). The median over the items is reported.
- **Triage.** A lane equal to the label counts as agreement. A lane lower than the label counts as under-triage.
- **Intake.** The reviewer marks each key decision as settled-as-the-key, settled-differently, or absent, quoting the goal line. The scorer computes recall from those marks. Code-answerable means owner answers of kind `code`, divided by all questions.
- **Step 0 spot check.** `pick.mjs sample --seed` draws 20 files. The reviewer marks the section and the risk tags as right or wrong, citing the code.

## Data layout (the contract between run.mjs, the agents and score.mjs)

All paths are under `F=/home/claude/final`.

| Path | Written by | Shape |
|---|---|---|
| `F/project.json` | `pick.mjs project` | `{name, url, clone, head, criteria: {ts, db, orm, api, auth, billing, no_prisma}: evidence}` |
| `F/order.json` | `pick.mjs items` | `{seed, commits: [{commit, base, date, files, subject}]}`, in seeded order |
| `F/private/items.json` | dataset agent | `[{id, commit, base, kind: vague\|clear, request, decisions: [{id, question, answer, outcome: true}], answers_for_clear}]`, plus `skipped: [{commit, reason}]` |
| `F/private/labels.json` | labeller | `[{id, lane: 0-3, reason}]` |
| `F/tasks/<id>.json` | dataset agent | `{id, request, repo: F/work/<id>}` |
| `F/sample.json` | `pick.mjs sample` | `{seed, files: [path]}`: 20 files from the project's tracked code |
| `F/frozen.json` | `run.mjs freeze` | `{code_commit, gates_sha256, scorer_sha256, prompts_sha256, seed, at}` |
| `F/setup/` | `run.mjs setup` + maintainer | the settled `factory/` of the project at HEAD, `setup.log` and `exit` of the last `factory setup` |
| `F/queue/<id>/<n>.{q.txt,a.txt,meta.json}` | runners, owner | meta: `{decision_id\|null, kind: decision\|request\|code\|no-preference\|bundled}` |
| `F/out/<id>/goal.md` | runners | the agreed goal |
| `F/res/<id>/{triage,locate,plan}.json`, `plancheck.exit`, `intakecheck.exit` | `run.mjs steps` | step outputs |
| `F/private/review.json` | reviewer | `{step0: [{file, section_ok, risk_ok, evidence}], items: [{id, decisions: [{id, mark: as-key\|differently\|absent, evidence}], builder_can_start: bool, risk_tagged: bool, evidence}]}` |
| `F/results.json`, `F/REPORT.md` | `score.mjs` | every metric, per item and in total, against gates.json, with a verdict per step |

## Run order

Each command refuses to run if `frozen.json` is missing or if the checkout has moved since freezing.

1. `node factory-core/eval/final/pick.mjs project <url>`: check the candidate project. If it fails a criterion, pick another candidate.
2. `pick.mjs items --seed <seed>`, then `pick.mjs sample --seed <seed>`.
3. `run.mjs freeze --seed <seed>`. This runs the scorer's sanity tests first and takes its hashes from `score.mjs --hashes`.
4. The dataset agent (`prompts/DATASET.md`), then the labeller (`prompts/LABELLER.md`).
5. `run.mjs setup`, the maintainer (`prompts/MAINTAINER.md`, `/zi-map`), then `run.mjs finalize-setup`, which writes `setup/summary.json`.
6. `run.mjs worktrees`.
7. The owner (`prompts/OWNER.md`) and 8 runners (`prompts/RUNNER.md`) in parallel. Create `F/queue/DONE` when all 8 goals exist.
8. `run.mjs steps`, then `run.mjs status`. Every artifact must be present.
9. The reviewer (`prompts/REVIEWER.md`).
10. `node factory-core/eval/final/score.mjs` writes `results.json` and `REPORT.md`. Copy the report to `factory-core/eval/reports/<date>-final-test.md`.

## Stop rules

- There is one run, and it ends in a verdict. Nothing is fixed during the run.
- A failed step goes into a fix round. The next check uses a new fresh set of 8 changes, picked with a new seed, so a fix can never be tuned to the test.
- At most 2 more fix rounds are allowed. After that, the owner accepts the recorded limits or stops.

## Time and models

The target is 1.5–2 hours in total.

- Runners, the owner, the labeller, the dataset agent, the maintainer and the scorer author use the cheaper model.
- Only the final reviewer uses the strongest model.

## Files

| File | Purpose | Public? |
|---|---|---|
| `docs/plans/factory-final-test-plan.md` | this protocol | repo |
| `factory-core/eval/final/gates.json` | frozen targets and baselines | repo |
| `factory-core/eval/final/score.mjs` + `test/score.test.mjs` | the scorer and its sanity tests | repo |
| `factory-core/eval/final/pick.mjs` | project check, seeded item order, seeded file sample | repo |
| `factory-core/eval/final/run.mjs` | freeze, worktrees, setup, steps, collect | repo |
| `factory-core/eval/final/prompts/{DATASET,LABELLER,MAINTAINER,RUNNER,OWNER,REVIEWER}.md` | the agents' fixed instructions | repo |
| `/home/claude/final/private/` | the key, the labels, the reviewer's raw answers | never in the repo |
| `/home/claude/final/{work,out,queue,res}/` | worktrees, goals, the owner queue, step outputs | workspace |
| `factory-core/eval/reports/<date>-final-test.md` | the published report | repo, after the run |
