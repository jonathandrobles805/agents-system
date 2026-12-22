# /zi-map task breakdown

`/zi-map` runs `factory setup` once, when the agent system is installed, and walks the person through its review list. It is independent of `/zi-start` and `/zi-run`. These tasks fix every Step 0 problem found in run 2 (see fix-round1/intake-setup.md, causes 6-9, and fix-round1/triage-plan.md, the overlap row).

Each task follows guardrails.md:
- an independent tester writes a fixture test that fails today;
- a builder fixes it in at most 3 attempts;
- a replay on the run-2 Dokploy base shows the numeric result.

| # | task | producer | test (fails today) | done when |
|---|---|---|---|---|
| M1 | Refuse overlapping sections: setup exits 1 and names both sections | lib/init.js | a file matched by two section patterns makes setup exit 1 | items 3 and 9 bases: `factory sections` shows 0 overlaps |
| M2 | Multi-framework packages: one conflict item, with deps weighted by how many files import them | lib/init/evidence.js | a package with react, hono and drizzle gives exactly 1 conflict item | `packages/server/**` is proposed as backend, and the 41 "TRPCError" items are gone |
| M3 | Recognise migration folders by their content (`_journal.json`, `NNNN_*.sql`, alembic, prisma) at any depth, tagged data plus migrations | lib/init/ladder.js, evidence.js | a ui package with a 20-file `.sql` folder gives 1 conflict item for data | `apps/dokploy/drizzle/**` is proposed as data with the migrations tag |
| M4 | Re-check child folders after a parent is moved | lib/init/ladder.js | moving a parent re-proposes its `db/` child | `packages/server/src/db/**` is proposed as data |
| M5 | One review item per folder, with exceptions instead of one item per file; accepted at 80% or more agreement | lib/init/ladder.js | 10 routers and 1 helper give 1 item, not 10 | Dokploy: 15 or fewer placement items |
| M6 | No risk tags from words in generated file names or from fully commented-out files | lib/init.js | `0034_aspiring_secret_warriors.sql` gets no secrets tag | the 3 false risk items are gone |
| M7 | First review list capped at 20, ranked by impact; the rest collapsed into batch items | lib/init.js | 141 items give 20 or fewer shown, plus batches | Dokploy: first list of 20 or fewer, and a planted wrong pick is in the top 20 |
| M8 | Skill text: handle batch items and conflict items in Step 2 | kit/skills/zi-map/SKILL.md | a dry run on the M7 output asks 20 or fewer questions | a full /zi-map run on Dokploy ends with exit 0 |
| M9 | Proof on a second public repo the fixes were not made from, with the output shown to the owner | none | none | unowned 0, overlaps 0, first list 20 or fewer, and the owner says the breakdown makes sense |

Tests (guardrail G9):
- **Unit tests.** Each task adds one general test with synthetic names, so 7 small tests in total.
- **Outcome test.** One shared test, `test/zi-map-outcome.test.mjs`, runs `factory setup` on 3 pinned public repos: Dokploy and two others chosen by different stack.
- **Each repo must reach:** setup exit 0, unowned 0, overlaps 0, a first list of 20 or fewer, and migrations filed as data.
- **Runtime:** under 5 minutes. No AI.

Done and stop:
- **Task done:** its one test passes and the outcome test number it targets improves.
- **Task stop:** after 3 failed attempts. Report it and do not try a 4th.
- **/zi-map done:** the outcome test passes on all 3 repos, M9 shows the output, and the owner approves it. After that, no more /zi-map work unless a new real failure appears.
- **Budget:** at most 2 agent calls per task (tester and builder) and one reviewer at the end, so 25 calls in total for M1-M9. If the budget runs out, stop and report.

Tests already in the suite:
- About 500 test cases exist today. They are pruned, never deleted blind.
- Delete tests that check how the code is written rather than what it does (change-detector tests), and duplicates.
- Keep tests of behaviour.
- After pruning, the suite must still catch 10 bugs planted in Steps 0-4.

One more assertion in the outcome test: running setup twice gives byte-identical output. The repos are SHA-pinned local snapshots, and the test never uses the network.

Order: M1 to M4 fix wrong answers, M5 to M7 cut the review list, M8 updates the skill, and M9 is the proof.

M1 to M7 are code with script checks, so the builder and tester can use cheaper models and CI can run every test on each push at no AI cost.
