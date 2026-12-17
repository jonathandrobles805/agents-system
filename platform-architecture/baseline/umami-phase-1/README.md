# Phase 1 on Umami: a real run

Run on 2026-12-17. Umami 3.5.1 (commit 71b7be5, 2,204 files), downloaded fresh from GitHub.

- **The skill:** a fresh agent that had never seen the build conversation followed `SKILL.md` on its own.
- **The owner:** a second agent played Umami's owner. It never saw the code and answered only what it was asked. Its answers are plausible, not Umami's real figures.
- **Stopped at step 1.11**, waiting for approval. Nobody approved it.

`map.json` and `scan.json` (1.7 MB together) are left out; they can be made again with `inspect_project.js`.

## Result

| What | Result |
|---|---|
| Steps 1.1 to 1.10 | All passed. Stopped at 1.11 for the owner |
| Read only | All 2,204 project files unchanged (checked by fingerprint) |
| Evidence | 357 pieces, every one confirmed by `check_proof.js` |
| Secrets | None in `architecture/` |
| Questions | 13, in 5 rounds of at most 3. Nothing asked that the code answered |
| What exists | 27 parts, 41 tables, one key action followed in 7 steps (a page view, tracker to database) |
| Facts, questions, wishes | 19 facts, 6 open questions (5 resolved, 1 marked unknown by the owner), 4 wishes |
| Problems | 14, each with where, effect and how sure. No fixes proposed |
| Technology or code recommended | None |

## What it found that matters

- **It caught the owner contradicting the code.** The owner said "we don't store personal data", but the code stores city, customer-supplied user IDs, session recordings and full page addresses. The owner corrected the promise.
- **Its most serious problem is real.** On Cloud, a Kafka error is only logged and the events are discarded, while collection still reports success (`src/lib/kafka.ts:140`). Confirmed by reading the code. This is the owner's top concern: lost events.
- It kept the owner's wishes (queue and catch up, one place for blocking, strip query strings, a clear MySQL error) as wishes, not decisions.

## Defects found in the skill

| # | Defect | Where | Effect |
|---|---|---|---|
| 1 | Readable files are not rendered again after step 1.8, so later answers never reach them | `runner.js` | **The owner would approve out-of-date files.** `render.js check` fails on 3 of them |
| 2 | Going back to ask more questions counts as a failed try | `runner.js` | Step 1.7 passed only on its last try; a longer interview would stop for no real reason |
| 3 | TypeScript imports written with `.js` that point to `.ts` files are reported as broken | `inspect_project.js` | 33 false "imports that point to no file" |
| 4 | `@prisma/client` reported as never imported, though it is used through a generated client | `inspect_project.js` | A used package looks unused |
| 5 | Every file without a test is listed one by one | `inspect_project.js` | About 1,090 items and 200 KB of output; too much to read |
| 6 | The skill does not say when to ask for products the owner likes | `phase-1-discover.md` | Needed an extra round at the end |
| 7 | Unclear whether "private data" can be answered from the code | `phase-1-discover.md` | The code shows what is stored; only the owner can say what counts as private |
| 8 | A test-coverage gap cannot be listed as a problem, because evidence cannot cite `architecture/` files | `phase-1-discover.md`, `check_proof.js` | A real gap was left out |
| 9 | Without an agent tool, the Reader's work was done by the main agent | `SKILL.md` | Worked, but loses the separate context rule R25 relies on |
