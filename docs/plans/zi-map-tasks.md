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

## Execution plan (exact)

### Step 1. Outcome test (large, 1 file)
- **Repos:** three JavaScript/TypeScript repos on different stacks, because the map extractor reads JS/TS. Each is pinned by SHA.
  - Dokploy at `4f69559`: pnpm monorepo, Next.js, tRPC, Drizzle. The fixes come from this repo.
  - Documenso: turbo monorepo, Prisma migrations. Held out.
  - Outline: single package, Koa, React, Sequelize migrations. Held out.
  - Checked in Step 1 before pinning: public licence, size, and setup runs in under 2 minutes.
- **Hermetic:** `scripts/fetch-outcome-repos.sh` clones by SHA into a cache once. CI caches that folder. The test only reads the cache and never uses the network.
- **File:** `factory-core/test/zi-map-outcome.test.js`, with expectations per repo in `test/outcome-repos.json` (data, not code). It checks, per repo:
  1. `factory setup --json` exits 0 or 3. 3 means review items are open. It never exits 1 or 2.
  2. No file is silently unowned: every file without a section is listed in a review item. (First runs show unowned folders as "needs a section" items.)
  3. Overlapping sections are 0, from `factory sections`.
  4. The first review list has 20 or fewer items.
  5. The migration folder named in the json is filed as data, with the migrations tag.
  6. Running it twice gives byte-identical `factory/` output.
  7. Total runtime is under 5 minutes.
- **Must fail today.** Dokploy fails checks 3, 4 and 5.

### Step 2. Fixes M1 to M7, one at a time
For each task:
1. **Tester (cheaper model).** Writes one small test in `factory-core/test/`. The test builds a tiny synthetic repo in a temp folder, with made-up names, no network, and runs in under 1 second. The tester runs it, confirms it fails, commits it, and records its sha256 in `test/LOCKED`.
2. **Builder (strong model).** Changes only the producer file, at most 3 attempts in one call. The whole suite must stay green.
3. **Check.** `scripts/check-locked-tests.sh` confirms the test is unchanged. Then I plant 2 bugs in the changed lines and confirm the new test catches both.
4. **Commit.** One commit of 200 lines or fewer. Update the decisions log, then push.
5. **If it fails after 3 attempts:** stop, report, and do not start the next task.

The small tests:

| task | synthetic input | expected |
|---|---|---|
| M1 | two section patterns that both match one file | setup exits 1, naming both sections |
| M2 | a package with react, hono and drizzle, where react is imported only under `emails/` | 1 conflict item, proposed backend |
| M3 | a ui package with `db/0001..0020_*.sql` and `meta/_journal.json` | 1 conflict item: data, migrations tag |
| M4 | the parent moved to backend; its child `db/` holds schema files | the child is re-proposed as data |
| M5 | a folder of 10 router files and 1 helper | 1 item with 1 exception |
| M6 | `0034_aspiring_secret_warriors.sql` and a fully commented auth file | no secrets or auth risk item |
| M7 | 150 open items plus 1 planted wrong pick | 20 or fewer shown, the rest batched, the planted pick in the top 20 |

### Step 3. Review (once)
One reviewer reads M1 to M7 together and reports blockers only: a wrong result, a security problem, over-engineering, or a test that checks how the code is written. At most 2 rounds.

### Step 4. M8 skill text and M9 proof
- **M8:** update Step 2 of SKILL.md for batch and conflict items.
- **M9:** a full /zi-map run on Outline, which is held out. The owner answers the questions and judges the breakdown. This checks M8 too.

### Budget and stop
- **Agent calls:** 7 testers, 7 builders, 1 for M8 and up to 2 reviews: 17 calls. The cap is 25.
- **Done:** the outcome test passes on all 3 repos and the owner approves M9.
- **After that:** stop.
- **Not in this plan:** pruning the existing 500 tests is a separate task with its own budget, after M9.
