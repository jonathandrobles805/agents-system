# Factory final test: Steps 0–4 on fresh, unseen data

Date: 2026-12-21 · Version 2 · Status: approved by the owner ("set this entire system with these rules … dont miss a single part"). Version 2 adds the owner's five guards, taken from a sibling project's failures: a stuck score, overstated claims, a verifier that is too easy, fixes aimed at the wrong file, and cost. It also folds in the 15 findings of the independent protocol review (`/home/claude/final-protocol-review.md`). · Covers: Step 0 map (`/zi-map`, `factory setup`), Step 1 intake, Step 2 triage, Step 3 locate, Step 4 plan

## Why this test exists

Every earlier eval set was used to tune a fix, so scoring it again mostly measures fit. This test runs once, on data that nobody has seen. The targets, the scorer, the prompts and the code commit are all frozen before any item is known. Every number comes either from git diffs or from blind, checked judgements. The test is built so that it can fail.

## Rules

| # | Rule | Enforced by |
|---|---|---|
| 1 | **Freeze before anything is picked.** Freezing records the code commit, the gates, the scorer and the prompts, and checks that the project URL and head match the ones pinned in `gates.json`. The seed is `sha256` of a public value nobody controls: the current `torvalds/linux` master commit, fetched by `run.mjs freeze` and recorded in `frozen.json` as `beacon`. Editing a prompt can't change it, and nobody can work it out ahead of time. `--beacon` works only under `FACTORY_EVAL_TEST=1`, which the tests set. Every freeze attempt is appended to `<F>-freeze-attempts.jsonl`, a file outside `F` that is never deleted. More than one attempt for the same test shows up as a re-roll, and the published report copies that log in full. The code commit is still pinned and checked. | `run.mjs freeze` writes `frozen.json`; `pick.mjs`, `run.mjs` and `score.mjs` all refuse to run if the checkout commit, any hash or the project head differs |
| 2 | Targets are written before any result. | `gates.json`, hashed in `frozen.json` |
| 3 | The scorer is written by an independent tester who never reads `factory-core/lib`, and is committed before the run. | `score.mjs` |
| 4 | **The scorer is proven before the run.** Perfect input scores 100%. Empty input scores 0%. One test per gate, and one per planted fault. Fixtures use the real output shapes, including an early insertion that shifts later lines, a rename, a delete, a placeholder for a new file, a code-answerable rate over 5%, focus over 3×, a wrong 4/4 split, a commit mismatch and a missed planted control. | `test/score.test.mjs`. `freeze` refuses if it fails. |
| 5 | **A fresh project meeting every criterion.** TypeScript; a database that is not Prisma; an API; auth; billing or entitlements; installable from the package registry only; never used before. | `pick.mjs project` writes `project.json` with the evidence for each criterion. The candidate is **Dokploy**; Infisical and Twenty failed. |
| 6 | **11 real merged changes, each with 2–30 changed code files,** taken in seeded order: 6 vague and 5 clear. Right after the dataset agent, `run.mjs pick-controls` chooses 3 of them by seed as the hidden controls (rule 15): 2 vague and 1 clear. The choice never depends on how well the factory did on an item. All 11 then go through every stage. That leaves 4 vague and 4 clear to score. Commits used in an earlier round (`F/used-commits.json`, kept across rounds) are never picked again. Every skip is logged with its reason. | `pick.mjs items` filters by size and writes `order.json`; `run.mjs pick-controls` writes `F/private/control-sources.json`; the scorer checks the order, the 6/5 split and the 4/4 scored split |
| 7 | **Opaque ids, and no future history.** An item id is `item-1` to `item-8`. Each worktree is a fresh repository fetched only up to the item's base, so no later commit exists in it. | `run.mjs worktrees` (`git init` + `git fetch <setup> <base>`) |
| 8 | **The answers stay private.** The dataset agent writes the key. The labeller gets `labeller-input.json`: ids, requests and commits, but no decisions. **Intake runs one item at a time.** While an item runs, only its own worktree and its owner key copy are unpacked. Every other worktree and key copy sits packed in `F/vault/` and is tripwired. Before each stage, `run.mjs tripwire arm <stage>` sets the access time of every file that stage must not read to the year 2000. Straight after the stage, `run.mjs tripwire check <stage>` runs. During intake, a hit voids the open item; that item counts as failed, as rule 21 says. Any other hit, or a second voided item, writes `F/VOID` at once, so a repair is still possible. Attributing a hit to one item is only valid with one live item: `intake-open` refuses until every earlier item has been `intake-confirm`ed, which the orchestrator runs only after both of that item's agent sessions have reported that they finished. **The orchestrator rule:** while any stage is armed, the orchestrator reads none of `F/private`, `F/owner`, `F/queue`, `F/out`, `F/work`, `F/vault` or `F/review*`, except through `run.mjs` commands. If it does, it records the read and voids the run itself. **Known limits:** an agent could deliberately read with `O_NOATIME`, or reset the access time afterwards, and nothing can stop a runner from fetching the project from GitHub. Both rest on the prompts' rules. | `F/private/`, `F/vault/`, `run.mjs tripwire`, `F/tripwire.json` |
| 9 | **Blind lane labels**, assigned before triage runs. | `private/labels.json` |
| 10 | **Setup is settled at the parent of the oldest item.** Doing it at HEAD would leak the future. Each worktree then runs `factory init`, which applies the settled `decisions.json`, before building its map. | `run.mjs setup`, `finalize-setup`, `worktrees` |
| 11 | **The Step 0 sample is drawn after setup**, so the maintainer can't see it. | `pick.mjs sample` refuses before `setup/summary.json` exists |
| 12 | Intake runners use the cheaper model. A model owner answers from the key. | `prompts/RUNNER.md`, `prompts/OWNER.md` |
| 13 | Triage, locate (with `--probe`) and plan run as scripts, once each. Nothing is rerun. | `run.mjs steps` refuses a second run |
| 14 | **Every number comes from the frozen scorer.** The truth is the real diff, the key and the blind labels. | `score.mjs` writes `results.json` and `REPORT.md` |
| 15 | **AI grading is checked three ways.** (a) Two independent reviewers grade the same things, and their agreement is reported. Below 0.80 agreement, those numbers can't count toward a pass. (b) **Hidden controls.** The 3 extra items (rule 6) go through every stage like the others. Then a separate planter agent adds one natural-looking fault to each: a decision that contradicts the key (the original goal is deleted from every worktree); a file the change needs, removed from both locate and the plan, with locate's counts updated; or a risk tag the change needs, removed from triage's `reviewers.forced_by_risk` and `reasons` and from the plan's `risk_tags` and reviewers. The planter records the exact file and field, and `run.mjs plant` recomputes the item's exit codes. A control counts as caught only when a reviewer names that file and field (`faults[]`). Both reviewers must catch all 3, or the AI-graded parts of the control's step can't pass. A `sound:false` without a named fault catches nothing. (c) **An adversarial auditor** challenges a seeded sample of 30 targets, half reviewer yes answers and half absolute claims. A yes it refutes with valid evidence becomes no. It must answer at least 25 of the 30 with valid evidence; otherwise the AI-graded gates can't pass. A target it doesn't reach keeps the reviewers' answer. (d) **A Step 0 control.** In the review view's copy of the map, one sampled file is given a wrong section. Both reviewers must flag it. | `pick.mjs`, `prompts/PLANTER.md`, `run.mjs plant`, `run.mjs audit-targets`, `prompts/REVIEWER.md` (run twice), `prompts/AUDITOR.md`, `score.mjs` |
| 16 | **Evidence must be real.** Either a quote of at least 8 characters that appears word for word in the cited file, or a `path:line` inside the item's diff or a cited range. A bare line number elsewhere doesn't count. Any answer without valid evidence counts as "no", for reviewers, the auditor (both upheld and refuted) and the owner's `code` answers. | `score.mjs` checks every evidence string |
| 17 | **Overclaims are counted from the factory's own claims, not from path words.** (a) Triage's or a goal's security row says an area is "not touched", but the diff changes a file the settled map tags with that area's risk. (b) A goal's Compatibility says "additive", but the diff removes or renames an export of a file the goal's Contract names. (c) A triage lane is below the blind label, with the reason "no contract changed". Locate's No-impact misses are scored by the locate gate only, never counted twice. | `score.mjs` overclaim table, gated in `gates.json` |
| 18 | **A failure ledger.** Every failure records its step, item, metric, evidence and the producer file responsible (`gates.json` `ledger_producers`). A fix round must cite ledger rows and change those files. Tooling bugs go on a separate list and never count as fixes. | `results.json` `ledger`, `tooling_bugs` |
| 19 | **A budget:** at most 35 agent calls and 5 hours of agent time, both recorded. Agent time is the union of all agent start-to-end intervals, so overlapping agents count once; installs and scripts don't count. The expected run is about 26 calls and 3.3 hours. Going over is a failure of its own. | `run.mjs log` writes `F/runlog.jsonl`; the scorer reads it |
| 20 | **All 8 items are reported**, with raw counts beside every ratio, and per-item medians next to pooled totals. | `score.mjs` fails if an item is missing |
| 21 | **Void rules.** A harness failure voids the run before anyone reads results: an install failure, out-of-memory, a crash or a missing artifact. A tripwire hit voids the reader's items. A voided item counts as **failed** in every metric, not dropped. Two voided items void the run. A void run may be repaired **once**: only `run.mjs` and `plant.mjs` may change, and the void run's outputs are archived to `F/void-1/`. | `run.mjs`, `score.mjs` (checks `refrozen_from` and the changed files) |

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
| `F/private/controls.json` | planter + `run.mjs plant` | `{map: {viewId: realId}, controls: [{id: viewId, from: realId, step, fault, file, field, expect}]}`. Never shown to the reviewers or the auditor. |
| `F/private/review-key.json` | `run.mjs plant` | The key the reviewers and the auditor read: all 11 items under shuffled opaque ids `item-1`…`item-11`. Controls are real items with their own key entries, so no entry repeats. The review copies in `F/review-view/` use the same ids and leave out every exit-code file (`intakecheck.exit`, `plancheck.exit`) for all 11 items. A planted plan or triage fault makes `plan --check` fail, which a real plan never does. The scorer uses the real exit codes, and controls are excluded from every metric. **Known limit:** a reviewer who broke the no-tools rule and reran `factory plan --check` could spot a control. |
| `F/owner/<id>.json` | `run.mjs worktrees` | the owner's per-item key copy |
| `F/review/audit-targets.json` | `run.mjs audit-targets` | 30 seeded targets: 15 reviewer yes answers and 15 absolute claims |
| `F/tripwire.json` | `run.mjs tripwire` | per stage: the files armed and any that were read |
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
3. The dataset agent writes the key. Then `run.mjs pick-controls` chooses the 3 controls by seed.
4. `run.mjs setup` sets up at the parent of the oldest item. The maintainer runs `/zi-map`. Then `run.mjs finalize-setup` writes the summary, and `pick.mjs sample` draws the spot-check files.
4a. `run.mjs labeller-input` writes the labeller's input, then the labeller runs. It reads diffs from `F/setup/source`.
5. `run.mjs worktrees` builds history-free worktrees at each base, then runs `factory init --force`, which re-applies `decisions.json` over the copied config, `map build` and `rank train`.
6. Intake runs one item at a time. For each item: `run.mjs intake-open <id>` unpacks that item's worktree and owner copy, and arms the tripwire on everything else. Then a fresh owner session for that item and its runner run together. Then `run.mjs intake-close <id>` checks the tripwire, packs the item away and removes its `docs/goals`. Every other agent stage is wrapped in `tripwire arm` and `tripwire check` the same way.
7. `run.mjs steps` runs once, for all 11 items. The planter (`prompts/PLANTER.md`) then plants one fault in each control. Next, `run.mjs plant` recomputes their exit codes and builds the shuffled review view. `run.mjs status` must show every artifact present, otherwise the run is void.
8. The two reviewers run separately, with neither seeing the other. Then `run.mjs audit-targets` draws the 30 seeded targets, and the auditor runs.
9. `score.mjs` writes `results.json` and `REPORT.md`. Copy the report to `factory-core/eval/reports/<date>-final-test.md`.

## Stop rules

- There is one run, then a verdict. No fixes and no reruns happen during the run.
- A failed step goes into a fix round. The round lists the ledger rows it targets and changes their producer files; tooling bugs are fixed separately and don't count. The next check uses a fresh set of 8 changes, with a new seed taken from the new freeze.
- At most 2 more fix rounds are allowed. After that, the owner accepts the recorded limits or stops.
- **A void run after its one repair.** It may be replaced once by a fresh run on new items (new beacon, used commits excluded), after harness-only fixes. That replacement is not a fix round, because no verdict existed. A second void ends the test with no verdict. Run 1 (2026-12-21) ended void this way; see `factory-core/eval/reports/2026-12-21-final-test-run1-void.md`.
- A run is void under rule 21. A void run may be repaired once, on the same frozen data, because nobody has read its results. The repair may change only `run.mjs`, `plant.mjs` or the environment. `run.mjs refreeze --void` records `refrozen_from`, keeps the seed and items, archives the void outputs to `F/void-1/`, and refuses a second refreeze. The scorer checks that only those two files changed.

## Time and models

The expected time is about 3.3 hours of agent time. The hard cap is 5 hours of agent time and 35 agent calls. The expected count is about 26: dataset, labeller, maintainer, 11 owner sessions, 11 runners, planter, 2 reviewers and the auditor.

- Runners, the owner, the labeller, the dataset agent, the maintainer and the planter use the cheaper model.
- The two reviewers and the auditor use the strongest model.
