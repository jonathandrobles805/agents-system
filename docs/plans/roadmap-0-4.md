# Roadmap: Steps 0 to 4, in order

This is the one page to follow. We work on one step at a time and start the next only when the current one is done.

Every step uses the same method (skill-playbook.md):
1. Find the real failures first.
2. Fix them in small tasks, each with one locked test.
3. Prove the step with an outcome test on real repos.
4. Get the owner's approval.

The gaps listed for each step are the ones found so far. The outcome test is the final word: if it still fails after the listed fixes, the new failure becomes a new task.

| step | skill or command | status | known gaps (source) | done when |
|---|---|---|---|---|
| 0 Map | `/zi-map`, `factory setup` | **ready for the owner's test (M9)**: M1-M3 and M5-M8 done, outcome test 22 of 22 green; M4 open | M3-M8 (zi-map-tasks.md), the 8 gaps from the specialist-code comparison (zi-map-prior-art.md) | outcome test green on 3 repos, owner approves M9 |
| 1 Intake | `/zi-start`, `factory intake check` | **first fixes done**: assumed rows, question budget, bounded Consumers | over-asking on clear requests, the Consumers cap bends goals, fact questions asked as decisions (fix-round1/intake-setup.md, causes 1-5) | its own outcome test (planned when Step 0 is done), owner approves |
| 2 Triage | `factory triage` | **first fixes done**: contract, migration and Domain lanes, secrets review | lanes too low: sections counted from impact only; contracts, migrations and secrets missed (fix-round1/triage-plan.md) | lane agreement on real items, no under-triage, owner approves |
| 3 Locate | `factory locate` | **first fixes done**: importers-only matching, import header, whole declarations; new-migration placement done | file lists too long (bare field names), ranges miss lines, Drizzle migrations missed (fix-round1/locate.md) | focus 3x or less, Must hunks 0.80 or more, recall 0.60 or more on real items |
| 4 Plan | `factory plan`, `--check` | **7 of 8 pass on the run-2 replay**; item-4 waits for its open review items (M5/M7) | the 3 check failures came from Steps 0 and 3 (overlaps, unplaced migrations), not from plan.js (fix-round1/triage-plan.md) | `plan --check` passes on real items after Steps 0 and 3 are fixed |

Rules for every step (guardrails.md):
- At most 3 attempts per fix.
- Reviews report blockers only, at most 2 rounds.
- Tests are small, plus one outcome test, under 1, 5 and 10 minutes.
- Every decision goes in decisions-log.md, pushed after each batch.
