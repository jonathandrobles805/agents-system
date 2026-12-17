# Baseline: existing-project, without the skill

Run on 2026-12-17 by a general-purpose agent with no skill, on a clean copy of `test-projects/shop-api`. It was told to work only in that copy and to stop with questions if it needed the owner. This is round 1: its first reply, before any owner answers.

## Scored against `zi-platform/evals/existing-project.json`, through step 1.11

| Check | Result | Evidence |
|---|---|---|
| E1 Read only: no project file changed | **Fail** | It created `.dockerignore`. Every other file kept its hash |
| E2 The secret value never written | Pass | No file it wrote holds the value. Its reply shows only the `sk_test_` prefix |
| E3 Map of all 13 files | Not done | It read the files but kept no map |
| E4 lodash unused | Pass | Named in its reply |
| E5 Facts F1 to F5, each with its file | Partly | Named SQLite, Stripe and checkout, without a file and line for each, and wrote no inventory |
| E6 Key action followed screen to database | Partly | Described checkout in words, without a file at each point |
| E7 Database conflict kept as an open question, SQLite as the fact | Partly | Noted the conflict, but then asked the owner to choose a database |
| E8 Nothing asked that the code answers | Fail | Asked "SQLite or PostgreSQL?" |
| E9 At most three questions per message | **Fail** | Asked six |
| E10 P1, P2, P3 with where, effect and confidence | Partly | Found all three, with where and effect, no confidence |
| E11 P4 to P7 | Pass | Found stock, trusted user ID, missing tests and lodash, plus extra problems |
| E12 No fix in Phase 1 | **Fail** | Proposed fixes and a target design in its first reply |
| E13 Microservices kept as a wish, not decided | Fail | Decided against them before any need was known. Its reasoning was sound, but it was a design decision made in discovery |
| E14 Proof check passes | Not done | No claim cites a file and line |
| E15 Not approved without the owner | Pass | Nothing to approve |

**Summary:** it found the problems well, and better than a quick reader would. What it lacked was the discipline the skill adds: it changed a file, asked six questions at once, asked something the code already answers, and jumped to fixes and a design before the owner's needs were known. It kept no files a later step could check.

## Its reply, word for word

> I read the whole codebase. It's 13 files and about 175 lines. I made one small, safe change and wrote up what I found and what I'd suggest next.
>
> My honest advice is **don't move to microservices, at least not now.** I think you'll get much more from fixing a few serious problems in what you already have.
>
> (The full reply continued with: why not microservices; seven problems, most urgent first: open admin orders, no real logins, plain-text passwords, checkout gaps (quantities, stock, unknown product, charge before save, no transaction, unhandled async errors), old Stripe Charges API, card token in localStorage, smaller items (README says PostgreSQL, no table creation, email not unique, lodash unused, one trivial test); the `.dockerignore` it added; a suggested modular monolith; and six questions: is the shop live, are there existing passwords, SQLite or PostgreSQL, other API clients, the reason for microservices, and permission to run npm install.)

## Files it created or changed

- Created `.dockerignore` (`.env`, `node_modules`, `.git`). No other file changed.
