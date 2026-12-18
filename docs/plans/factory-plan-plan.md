# Factory Step 4: plan (contract, tickets, order)

Date: 2026-12-17 · Status: approved by the owner ("Close at 3×", then Step 4), 2026-12-17 · Builds on: the agreed goal (Step 1), triage (Step 2), locate (Step 3), section cards (Step 0) · Source: "Software factory: how it works", Step 4

## What it does

`factory plan <goal.md> [--json]` writes the routing manifest. This is the handoff file Step 5 and later read: one ticket per task, in order, with each task's files and lines, skills and done-check. `factory plan --check <manifest.json> <goal.md>` validates a manifest, including one the main agent has edited. Both are scripts. The main agent may split, merge or add tasks and files, but the check refuses any manifest that drops something the script required.

## How the manifest is built (all inputs already exist)

| Field | From |
|---|---|
| `lane`, `risk_tags`, `reviewers.routed`, `reviewers.forced_by_risk` | `factory triage` |
| `contract_version` | sha256 of the goal's Contract section; a contract change means a new version |
| `constraints` | the goal's Security and privacy rows and the touched cards' `invariants` |
| `acceptance` | the goal's acceptance-criteria ids and text |
| `tasks` | `factory locate` entries in Must change, Should change and Regenerate, grouped by section × layer |
| task `skills`, `owner_agent`, `done_check` | the section's card (`skills`, `owner_agent`, `verify`), the repo's e2e runner (`playwright.config.*`, `cypress.config.*`) on API and UI tasks in its package,  one primary task per AC (`done_check.acceptance`; other tasks it reaches list it in `also`), chosen in order from the AC's own `[verified]` paths and `Covers:` (a symbol a file uses, `section:<id>`, the file its name's Contract or Data source row verifies), then any name the AC mentions matched to the files' symbols, then the layer serving the AC's surface ("the <subject> shall <verb>": UI wording to consumers, an API answer to api); among candidates the one in that surface, else one holding a target; a schema-only task declares a name and is primary only when nothing implements it, and its AC gets a unit test where the schema's package keeps them. Each AC's `tests`: the test it names, else a proposed one: `<the e2e runner's spec folder>/<goal>-acN.spec.ts` for a UI or API AC when the package has Playwright or Cypress, else a `.test` file next to the primary's code (none next to a schema); a proposed file that does not exist is a `new: true` file of the tests task, whose done-check runs every AC's test and the e2e runner; never on a script task (revised 2026-12-17 after the Rallly v2 review: ACs sat on the schema task or on 4 tasks at once, and `tests` was empty) |
| task `depends_on` | layer order: every task waits for every task in an earlier layer (revised 2026-12-17 after the Rallly review: waiting only on linked tasks let a backend task start before the schema task it reads by name) |
| folded tasks | a task of only Should change files that are `ranked`, or use no changed symbol and are not named by the goal, with no AC, goes to `verify_only` (revised 2026-12-17 after the v3 review: lib/auth.ts-only security tasks) |
| `risk_tags`, `reviewers` | triage's, exactly; `--check` refuses a manifest that changes them |
| new and unlocated files | a locate entry with `new: true` is a file to create, in its folder's section's task; `located: false` passes through with locate's `why` |
| `verify_only` | locate's Verify-only files, assigned to the quality section's test task |
| `max_review_rounds` | 2 |

**Layers** come from the design, in order: contract/schema → data (migration, backfill) → backend → API handler → regenerate (a script, no agent) → consumers (UI, other services) → tests and docs. A file's layer comes from its section and card. A Regenerate entry is a script task with no agent. Tasks in the same layer run in parallel.

## Done when (independent tester, black box, on the 30 goals already used)

1. **Coverage:** every Must, Should and Regenerate entry from locate appears in exactly one task, with its lines; nothing is dropped.
2. **Order:**
   - no task depends on a task in a later layer;
   - the dependency graph has no cycles;
   - a Regenerate task always runs after the task that changes its source.
3. **Routing:**
   - every task has a section, an owner agent, at least one skill and a done-check;
   - every risk tag's reviewer is listed;
   - lanes 0 and 1 have exactly one specialist task, or no ordering beyond one layer.
4. **Check:** `--check` refuses each of 8 planted faults (a dropped file, a dropped forced reviewer, a reversed dependency, a cycle, a changed contract without a new version, an unknown section, a task with no done-check, a file outside the repo), plus an AC on an owner-less task or only on the tests task when the script gave it to a code task, and accepts a valid agent edit (a split task, an added file).
5. **Determinism:** byte-identical output across runs.
6. **Real-PR fit (reported, not gated):** the share of each merged PR's changed code files that some task already lists. Step 3's recall limits it.

## Not in this step

Research, build, gate, review and release (Steps 5–9).

## Status

2026-12-17: passes the independent black-box test (`factory-core/eval/reports/2026-12-17-plan-black-box.md`). Determinism 30/30; coverage 2757/2757; order and routing 0 gaps; 24/24 planted faults refused; 6/6 valid edits accepted. 13 of 30 plans are refused because the eval repos have files no section owns, which is correct (`factory sections` also fails there). Real-PR fit is 53%, limited by Step 3's recall.
