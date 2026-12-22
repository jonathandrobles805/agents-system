# Eval rules v7: draft for final-test plan v3 and gates.json v6

Status: DRAFT, not yet frozen. A rule counts as enforced only when its conformance test in `factory-core/eval/final/test/rules.test.mjs` passes. `freeze` runs that suite and refuses if it fails. This replaces v6, which was reviewed in /home/claude/rootcause/rules-review.md (23 defects). Each rule lists the defects it closes.

Sources:
- [A1] Anthropic, "Demystifying evals for AI agents"
- [A2] Claude docs, "Define success criteria and build evaluations"
- [A3] Anthropic code-review plugin
- [A4] Anthropic skill-creator: grader.md, comparator.md, analyzer.md

[A1] gives no k, no sample size and no agreement threshold. Every number below carries its own rationale (R1).

## 1. Two tracks (closes D4, D14, D13)

| track | what | items | why |
|---|---|---|---|
| A, component | Steps 2-4 (triage, locate, plan) on fixed gold goals | 40, seeded, stratified by kind and file count before labels | The steps are deterministic scripts, so each item costs almost nothing. n=40 is at least 36, the smallest n that separates 0.6 from 0.8 at alpha ≤ 0.05 and power ≥ 0.8. Same goals for old and new factory, so a paired comparison is possible. [A1] suggests 20-50 tasks. |
| B, end to end | Step 0, Step 1 and the full pipeline | 11, as in run 2 | Owner and runner agents are expensive. Results are reported with intervals and are never claimed above their resolution. |

Gold goals (Track A):
- A goal writer sees only the merged PR's title, description and linked issue, plus the base code. It never sees the diff, so it cannot leak changed files.
- It uses `kit/templates/goal.md`, and the result must pass `intake check`.
- A second agent checks each goal against the PR text and marks it faithful or not. Unfaithful goals are replaced from the seeded reserve list, never edited.

## 2. Verdicts with intervals (closes D4, D19)

- Every ratio is reported as k/n with its Wilson 95% interval.
- **PASS:** the point value is at or above the target, and the interval's lower bound is at or above the floor.
- **FAIL:** the interval's upper bound is below the target.
- **INCONCLUSIVE:** anything else. It is never reported as a pass.
- Every target and floor in gates.json has a `rationale` field: a source, or the run data it came from, plus the smallest step observable at its n. `freeze` refuses a threshold without one.

## 3. Rules

| id | rule | enforced by: exit code | closes |
|---|---|---|---|
| E1 | **Scorer selftest on real data.** The corpus is a hashed snapshot of run-2 data plus a hand-written gold whose faults are phrased the way run-2 reviewers wrote them. Required results: item-10 caught by both reviewers, item-2 by A, item-7 by nobody. Each of these is its own negative fixture and must be rejected: compound control file and field, right file with the wrong field, the right field on another item's view id, a generic token under 9 characters, an ambiguous basename, escaped quotes, `sound:false` with no fault, a false absence claim, and a real line that does not support the answer. | `score.mjs --selftest`, run by `freeze`: exit 4 | D1, D8 |
| E2 | **Evidence schema.** `{path, rev, line, quote, source: base\|commit\|diff\|key\|view}` or `{kind:"absent", path, rev}`. The quote is the trimmed line at `path@rev:line` and must be at least 20 characters or the whole line. Absence is checked with `git grep` or `diff --name-only`. Each answer type has an allowed evidence location: a decision cites goal.md Decisions or AC, builder_can_start cites plan.json tasks, a fault cites the planted file. `run.mjs submit` rejects with the error class only, never the expected text, and allows one resubmit. | `run.mjs submit`: exit 5 | D7, D8 |
| E3 | **Judge per field.** gates.json `judges` maps every graded field to a prompt: map section, map risk, intake decision, builder_can_start, risk_tagged and faults. Faults get two independent judges. `unknown` is allowed and never counts as a pass. The unknown rate is computed per field per judge; above 0.20 the field is barred (rationale: 1 in 5 answers unresolved). | `score.mjs`: field marked barred | D9 |
| E4 | **Agreement per field.** For each field, report raw counts, percent agreement, Cohen's kappa and Gwet AC1. The gate is the minimum over fields of percent agreement ≥ 0.80 (frozen value kept) and AC1 ≥ 0.61. Rationale: Landis-Koch "substantial", and AC1 is robust to the prevalence paradox seen in decisions (pe 0.85). Agreement uses the raw marks. Rule 16 (invalid evidence counts as "no") still applies to every step gate. | `score.mjs`; fixture: one bad field fails the gate | D3 |
| E5 | **Judge calibration on known truth.** At least 36 gold questions per run with truth fixed by construction, stratified half true and half false. These are planted faults plus untouched controls. Each judge must reach accuracy ≥ 27/36 with a Wilson lower bound ≥ 0.60, or its fields are barred. A human spot check of 12 seeded judgments is also done for face validity. That file is sealed: `run.mjs calibrate` writes the sample and its hash, the human's file must carry the hash and be committed by the owner's git identity, and agents are barred from the path by the tripwire. | `run.mjs calibrate`, `score.mjs`: exit 6 | D10, D4 |
| E6 | **Suspicious-score audit.** Any gate at 0% or 100%, or a field where one judge answers "no" to everything, requires `audit-zero.json`: `{metric, transcripts:[path:line], cause: grader\|task\|agent}`, with every cited line checked to exist. `cause: grader` voids that metric into tooling_bugs. There is no rescoring. This is a heuristic adapted from [A1]'s pass@100 signal. | `score.mjs`: exit 3 until valid | D11 |
| E7 | **Determinism and trials.** Track A scripts are rerun into `scratch/` and the output hashes must match. Outputs are never replaced. Rule 13 is amended to allow this. AI steps get no k>1 trials this round, because the budget can't power them. Instead each AI result carries its interval, and its flakiness is listed as unmeasured. | `run.mjs rerun-check`: exit 7 | D12, D2 |
| E8 | **Clean state.** History-free worktrees, the vault, the tripwire, and one fresh agent per item. Known limits: an orchestrator read voided run 1, the filesystem can bypass atime, and GitHub fetch is out of scope. | existing tripwire tests | D23 |
| E9 | **Stratified draw.** `pick.mjs` stratifies on pre-label properties (kind, file count). Lane coverage is reported after labelling, with no re-pick. Name-collision decoys belong in unit fixtures, not in real items. | `pick.mjs` test | D13 |
| E10 | **Regression fixtures.** Ledger rows from barred or grader-void metrics get `source: grader` and are excluded from fixtures and fix citations. Every other factory row becomes a fixture under `factory-core/test/fixtures/run<N>/`. | `npm test`; `check-fix.mjs` | D5 |
| E11 | **Paired baseline.** Old factory (`d167681`) and new run on the same Track A gold goals. Per metric, a paired sign or McNemar test, alpha 0.05, one-sided. Improvement is claimed only when significant. AI comparisons run twice with A and B swapped, and must agree or the result is a tie. | `run.mjs baseline`; `score.mjs` | D14 |
| E12 | **Fix targets the producer.** Each fix commit names its ledger row ids, and its diff must touch one of those rows' producer paths. A tooling commit must not cite factory rows. Separately, a rare-token check (IDF cutoff on items.json, `test/fixtures/**` excluded) runs on `lib/` and `kit/` diffs. Proof of no overfitting is still the held-out fresh run. | `check-fix.mjs`: exit 8 | D5, D15 |
| E13 | **Finding verifier, tested.** Applies to `reviewer finding` rows only. The plugin's 0-100 bands are used. Calibration: 3 planted true and 3 planted false findings; true ones must score ≥80 and false ones <80, or E13's output is barred. Rule 18 (every metric failure goes in the ledger) is unchanged. | `score.mjs` | D16 |
| E14 | **Eval critique closed.** The next `freeze` refuses unless `critiques.json` gives every critique a disposition: accepted, with a rule or fixture id, or rejected, with a reason. | `freeze`: exit 9 | D20 |
| E15 | **Outcomes, not steps.** No gate reads tool calls or transcripts except budget, which is a cost line and not a grade. | conformance test | D21 |
| E16 | **Absolute claims.** `score.mjs` extracts only, every, all, never, none and no-X claims from goal, triage and plan. Each goes to a deterministic check (diff or map) or to the auditor. Unverified absolutes are counted and gated: target 0, floor ≤ 2. | `score.mjs` | D18 |

## 4. Budget (closes D2)

One cap, set from this model and written in both the plan and gates.json:

| line | calls | rationale |
|---|---|---|
| Track B, as in run 2 | 29 | measured |
| Field judges: 6 fields × 2 judges, items batched | 12 | E3 |
| Track A: goal writers (4 × 10) + faithfulness checks (2) | 6 | §1 |
| Track A: AI fields on 40 items (2 fields × 2 judges, batched 20) | 8 | E3 |
| Finding verifier and resubmits | 5 | E2, E13 |
| **Total cap** | **60 calls, 8 agent-hours** | |
| Baseline AI comparator (separate line) | 4 | E11 |

`freeze` refuses if the planned calls exceed the cap.

## 5. Factory fixes: done conditions (closes D17, D22)

**Replay** checks that a fix does what it claims. A **fresh-run** gate is the proof.

| # | fix | replay check, numeric | fresh-run gate |
|---|---|---|---|
| 1 | Grader (tooling) | E1 selftest passes | E4, E5 |
| 2 | Map: init refuses overlaps (producer init.js) | items 3 and 9 bases: `factory sections` shows 0 overlaps | plan_check |
| 3 | Locate: members only in importing files, caller tier, compiler probe per package | run-2 replay: focus ≤ 3.0, strict recall ≥ 0.60 | focus, strict_recall |
| 4 | Locate: whole declaration up to 400 lines, import header, ORM configs | run-2 replay: Must hunks ≥ 0.80 | must_hunks |
| 5 | Triage: Domain sections, contract and migration go to lane 3, secrets tag, negation regex, goal-target check | run-2 replay: items 2, 4, 9 go to lane 3; items 1, 3, 5, 7 don't rise; item-8 gets a security reviewer | agreement, under_triage |
| 6 | Intake: `[assumed]` rows and a question budget | replay of 157 logged questions: ≥ 90% "no preference" become assumptions, and d1-d4-type decisions are still asked | clear-item questions ≤ 1 |
| 7 | Intake: one bounded Consumers list | fixture with 80 siblings passes with ≤ 50 rows; dropping a target fails | goals pass |
| 8 | Map: folder items, conflict items, top 20 by risk | Dokploy run-2 base: first list ≤ 20, unowned 0 | first_review_items |
| 9 | Reviewer prompt: dropped-file checklist (item-7 miss) | E1 corpus: item-7 caught by both | controls caught |
| 10 | Lower priority: lane-0 rule, rpc resolution, symbol-level risk tags, CSS, pages router, permission registries | each has a named unit fixture that goes green | agreement, outside_no_impact |

## 6. Plan v3 changes this draft requires

- Rule 1: Track A gold goals are written after freeze, from items picked under the freeze.
- Rule 6: the split is per track.
- Rule 13: rerun-check is allowed.
- Rule 15: E3 and E4.
- Rule 16: evidence per E2.
- Rule 19: budget per section 4.
- Rule 21: repair rights extend to submit, calibrate and check-fix.
- The pass-mark table changes to 60 calls and 8 hours.
