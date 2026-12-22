# Phase 1: Discover

Turn a project or an idea into facts the owner approves: what exists today, what the owner wants, what is still unknown, and what is wrong. **No design and no fixes in this phase.**

## Contents

- How every step works
- Writing phase-1.json
- Step 1.1: Is anything built?
- Step 1.2: Make the map
- Step 1.3: Inspect the project
- Step 1.4: Split the code into parts
- Step 1.4b: Read each part
- Step 1.4c: Follow the workflows across parts
- Step 1.5: What is still missing?
- Step 1.6: Ask you
- Step 1.6b: Study the products you like
- Step 1.7: Sort every answer
- Step 1.8: List the problems
- Step 1.8b: What is still missing from the picture?
- Step 1.9: Is every claim proven?
- Step 1.10: One-page summary
- Step 1.11: Do you approve?
- When the owner wants to skip ahead

## How every step works

`RUNNER` below means `node SKILL_FOLDER/scripts/runner.js`, run from the project folder.

1. `RUNNER next` says the current step and what to do.
2. Do it, using the section of this file for that step.
3. `RUNNER check`. On PASS it moves on. On FAIL it lists every problem and, where the diagram says so, sends you back to an earlier step.
4. After three failed tries at one step the runner stops. Tell the owner what failed and wait; only the owner can run `resume`.

Never edit `architecture/.state/` or any `.md` file in `architecture/`. The `.md` files are made by `render.js` from the data; fix the data instead.

## Writing phase-1.json

`architecture/data/phase-1.json` follows `schemas/phase-1.json`. Write it with the file tools; keep the JSON valid.

**Owner answers** are recorded word for word, each with the question and the round (one round is one message of questions):

```json
{ "id": "ANS-004", "round": 2, "question": "What does fast mean for search?", "answer": "Results in under one second." }
```

**Evidence** is either code or an owner answer, and the quote is copied exactly:

```json
{ "type": "code", "file": "src/db/index.js", "line": 1, "quote": "require('better-sqlite3')" }
{ "type": "owner", "answer": "ANS-004", "quote": "under one second" }
```

## Step 1.1: Is anything built?

Ask the owner whether any code exists, unless their message already says so. Then run `RUNNER init --path existing` or `RUNNER init --path idea`. The idea path skips steps 1.2 to 1.4, because there is nothing to read.

## Step 1.2: Make the map

Run `node SKILL_FOLDER/scripts/inspect_project.js map`, then `RUNNER check`. The map lists every file, import, export and package, and withholds every line gitleaks flags as a secret (the map step fails if gitleaks is not installed). Minified, binary and very large files are listed but not read or citable. A package the map marks "not found in imports" may still be used by config, scripts or generated code; an import it cannot resolve is "unknown", not broken.

## Step 1.3: Inspect the project

Run `node SKILL_FOLDER/scripts/inspect_project.js scan`, then `RUNNER check`. The five scans cover files and packages, the database, screens and APIs, login and roles, and hosting and tests. An empty scan means it searched and found nothing; the Reader looks further.

## Step 1.4: Split the code into parts

Run `node SKILL_FOLDER/scripts/parts.js propose`. It writes `architecture/data/reading-plan.json`: every code, schema and build file in exactly one part, split by folder so that no part has more than about 120 files, and at most 30 parts. Read the plan. If a part cuts across how the system works (for example, the collect API split from the code it calls), rename, merge or split parts by editing the file, then run `RUNNER check`.

## Step 1.4b: Read each part

Start one fresh Reader per part. Give each the instructions in `agents/reader.md`, the words **part mode**, its part id, the full path of the project folder and the full path of the skill folder. Readers of different parts do not depend on each other, so start them together. Each writes `architecture/data/areas/<PART-ID>.json`. `node SKILL_FOLDER/scripts/parts.js status` shows which are done.

**Verify each part as soon as its Reader finishes**, while the others still read: `node SKILL_FOLDER/scripts/verify_claims.js prepare --area <PART-ID>`, then the Verifier as in step 1.9. By step 1.9 most claims are already judged.

Do not trust the replies. Run `RUNNER check`: it passes only when every part's file exists, matches `schemas/area.json`, accounts for every file of its part, and answers all four questions (what happens when each outside call fails, what a caller can fake, what state survives a request, what is never deleted). It also refuses a claim that says more than its searches show: `scope.js` runs each search again. If a part fails, send its Reader the problems.

## Step 1.4c: Follow the workflows across parts

Start one more fresh Reader with `agents/reader.md` and the words **workflow mode**. It reads every part's file, traces at least three kinds of workflow across the parts into `architecture/data/areas/WORKFLOWS.json`, fills in the catalog and the coverage in `architecture/data/phase-1.json`, and runs `parts.js merge`, which builds `architecture/today.json` and `architecture/data/reader-notes.json`.

Run `RUNNER check`: it passes only if `today.json` was built by the merge, matches the schema, and every claim in it is proven.

Then read `architecture/data/reader-notes.json`. Its guesses and conflicts become open questions at step 1.7; its problems become candidates for step 1.8; its `ask_owner` questions are asked at step 1.6.

## Step 1.5: What is still missing?

Run `RUNNER missing`, then `RUNNER check`. It lists the seven required topics with no answer and every open question.

On an existing project, first see whether the code already answers a topic. If it does, record it with `"status": "from_code"` and code evidence, and do not ask. **Never ask the owner what the code already shows**, such as which database or payment provider is used. Where the code and the owner disagree, that is a conflict to raise at step 1.7, not a question.

## Step 1.6: Ask you

The twelve topics the owner must cover (`topics` in phase-1.json):

| Key | Ask about |
|---|---|
| `main_jobs` | The main jobs people do with the platform |
| `users_now_and_in_3_years` | How many users or orders now, and in 3 years |
| `must_feel_instant` | What must feel instant, as a number of seconds |
| `if_it_is_down` | What happens if it is down, and for how long that is acceptable |
| `private_data` | What data is private |
| `changes_most_often` | What changes most often |
| `budget_laws_and_what_must_stay` | Budget, laws, and what must stay as it is |
| `problem_it_solves` | What problem the platform solves, and for whom |
| `users_and_organizations` | Who uses it: kinds of users, organizations or teams, and how they relate (one person, a family, a company with roles) |
| `business_capabilities` | What the business must be able to do, beyond single screens (sell plans, onboard teams, export data, run on its own servers) |
| `what_it_should_become` | What the platform should become in the next years |
| `decisions_that_must_stay` | Which decisions must stay as they are, and why each must stay. List each in `items` with `decision`, `why` and evidence |

How to ask:

- **At most three questions per message.** The runner counts them per round.
- Plain words, one idea per question. A question that asks two things gets half an answer, and nobody can say whether it is clear. Ask the most important topics first.
- **Judge every answer** and record it in `clarity`: `clear` (each thing the question asked has an answer in the owner's words), `unclear` (vague, no number where one was asked, or does not answer the question) or `contradictory` (disagrees with another answer or with the code). Give `clarity_reason` for the last two.
- **Every unclear or contradictory answer gets a follow-up question** in a later round, recorded with `follow_up_of` set to the answer it follows. When the owner says "fast", ask how many seconds; when two answers disagree, say both back and ask which holds. The check fails until each one has a follow-up, or the owner says they do not know.
- Each clarity judgment is a claim for the Verifier, so a vague answer called clear is caught.
- Also ask for up to three products the owner likes, with links and what they like about each (`reference_platforms`). Optional: the owner may name none.
- Record each answer word for word in `owner_answers`, then fill the topic:

```json
"must_feel_instant": { "status": "answered", "answer": "Search results in under one second.", "evidence": [{ "type": "owner", "answer": "ANS-004", "quote": "under one second" }] }
```

If the owner does not know, record their words and use `"status": "unknown"`. Only the owner can mark a topic unknown. **Every unknown needs an owner and a plan**: `who_resolves` (the person or role who can answer, such as "the co-maintainer") and `plan` (how and by when it will be answered). Ask the owner for both.

When the owner asks for a design choice, such as microservices or a particular database, record it in `wishes` with their words. A wish is not a decision. Do not agree or disagree in this phase; say it will be weighed in Phase 3 against their needs.

## Step 1.6b: Study the products you like

For each product in `reference_platforms`, start one fresh Researcher with `agents/researcher.md`, all at the same time. Give each the product's name and link, what the owner likes about it with the answer id, and the project and skill folders. Each writes `architecture/data/research/<slug>.json`: the product's workflows the owner likes, step by step from its official and API docs; how it differs from this owner's needs; what its pages show; and, kept apart, guesses about how it is built. Every claim cites a page with an exact quote, and each one goes through the Verifier, which opens the page.

Run `RUNNER check`. It passes when every product has a file with at least one official page, API docs or a reason there are none, owner words behind each liked workflow and each difference, and every guess worded as a guess. With no products named, it passes.

## Step 1.7: Sort every answer

Sort everything learned so far:

- **Facts** (`facts`): proven by code or stated by the owner. Each needs evidence.
- **Guesses** (`open_questions`, kind `guess`): likely but not proven, including the Reader's guesses.
- **Conflicts** (`open_questions`, kind `conflict`): two sources disagree. Write both sides, each with where it comes from.

Code beats belief: when the README or the owner says one thing and the code proves another, the code's version is the fact, and the disagreement is still a conflict for the owner to see.

An answer can also conflict with another answer, such as "addresses are private" and "show the address to everyone". Raise it with the owner in plain words.

Every open question ends one of two ways: the owner answers it (`"status": "resolved"`, with `resolution` citing that answer) or the owner says it is not known (`"status": "unknown"`, with `resolution` citing those words). While any question is still `open`, the check sends you back to step 1.5 to ask again.

**An unknown is not the end.** Each unknown question says whether it is `critical` (true when a Phase 3 design cannot be chosen safely without the answer), `who_resolves` it and the `plan` to answer it. Ask the owner who can answer it and when.

## Step 1.8: List the problems

Start from the behaviour answers in `today.json` marked high: each one is a problem, or you can say why it is not. Keep its condition and what it names. Effects of different parts can add up to a bigger problem that no single part shows.

List what is wrong today in `problems`. Each needs:

| Field | What to write |
|---|---|
| `title` | The problem in a few words |
| `where` | `file` and `line`, or `area` for an idea or a whole part |
| `effect` | What it causes for the business or the users |
| `confidence` | `high` (the code proves it), `medium` (very likely), or `low` (possible) |
| `evidence` | The line that shows it, or the owner's words |

**The catalog must be complete here.** Every one of the 16 categories in `references/discovery-catalog.md` is present, absent or unknown, with evidence. On an existing project the Reader filled most of it; finish the `unknown` ones from the owner's answers. On an idea, fill it from the interview: what the owner plans is `present` (owner evidence), what they rule out is `absent` (owner evidence), and what they have not decided is `unknown` (owner evidence).

**The sixteen coverage checks must be complete here too**: data lifecycle, trust boundaries, failure and observability, deployment reality, the six STRIDE threats (`stride_spoofing` and so on), and six design concerns: `coupling`, `duplicated_responsibilities`, `data_ownership`, `scalability`, `performance` and `maintenance`. A concern must name a harm this project has or risks; "a different technology exists" is not a reason, and the Verifier rejects a problem whose only reason is that. Each is `covered` (linking the facts, problems or questions that cover it), `not_applicable` (with evidence it cannot happen here) or `unknown` (with the owner's answer). On an idea, cover them from the interview.

**No fixes.** The format has no field for one, and the effect describes the harm, not the cure. Fixes are designed in Phase 3, once the needs are known; a fix chosen now would skip that.

## Step 1.8b: What is still missing from the picture?

Existing projects only. Fresh Gap Hunters look for important things that every claim so far has missed.

1. Run `node SKILL_FOLDER/scripts/gaps.js list`. It writes `architecture/data/gaps/claims-list.md`.
2. **Round 1:** start two fresh Gap Hunters at the same time with `agents/gap-hunter.md`, the project and skill folders, round 1, and letters A and B. They must not see each other's file. Each writes `architecture/data/gaps/round-1-<letter>.json`.
3. Run `verify_claims.js prepare`: every finding is now a claim. Have fresh Verifiers judge them, as at step 1.9, and record the answers.
4. Write `architecture/data/gaps/decisions.json`:
   - `rejected`: each finding the Verifier said is not supported (`"by": "verifier"`), or that an existing claim already says (`"by": "already_covered"`, with `covered_by`). A finding judged "partly" is corrected in its Hunter's file and verified again, not rejected.
   - `matches`: each pair of findings from Hunters A and B in round 1 that describe the same problem, with why. Only real matches: the same cause, not just the same area.
5. Add each accepted high or medium finding that is a problem to `problems` (step 1.8 format), so it appears with the others.
6. Run `RUNNER check`. If the latest round has an accepted high finding, it asks for another round: run `gaps.js list` again, start **one new** Gap Hunter with the next round number and letter A, then repeat from step 3. There are at most three rounds.

When it passes, `gaps.js estimate` gives the overlap estimate of important problems still unfound. It assumes each problem was equally easy to find, so the true number is likely higher; say so to the owner if they ask.

## Step 1.9: Is every claim proven?

A claim counts as proven only when **two independent Verifier passes** both judge it "supported" for its exact current wording. `verify_claims.js prepare` writes batch-A files (unjudged claims) and batch-B files (claims already supported once, needing confirmation): each batch goes to a fresh Verifier, and no Verifier ever judges two batches that share a claim. Record each answer with `--agent` and that agent's real id; one agent counts once. Two passes do not prove a claim: on linkding, claims with two passes still failed their audit. That is why the Reader limits what a claim says, and why a verdict must list its searches.

Run `RUNNER check`. It runs `check_proof.js`, which opens every cited line and every quoted owner answer, and makes sure no secret value was copied into `architecture/`. If anything fails, the runner sends you back: to step 1.4c for an existing project, to step 1.5 for an idea.

## Step 1.10: One-page summary

Write a summary in plain words into the `summary` field: 40 to 450 words. Cover what exists (or that it is an idea), what the owner wants, the open questions that stayed unknown, and the most serious problems. On an existing project, include the sentence `gaps.js estimate` prints, word for word: the check refuses a summary without it, because the owner approves knowing how much is likely still hidden. The summary is a claim too: run `verify_claims.js prepare` and have a fresh Verifier check it exactly as in step 1.9, record the answer, then run `RUNNER check`. Only then show the summary to the owner in the chat and ask whether they approve Phase 1.

## Step 1.11: Do you approve?

Ask the owner whether they approve Phase 1. Never say it is approved until `RUNNER status` shows it.

- If the owner types yes, run `RUNNER approve 1 --by THEIR-NAME --said "their exact words"`. It renders the readable files once more, so the approval covers exactly what the owner reads.
- If the owner says no, run `RUNNER reject --note "what the owner said"`. Fix it in the data; the files are rendered again, and the proof and the summary are checked again before you ask once more.

The approval covers the exact files. If any of them changes later, the approval no longer holds and the owner must approve again.

## When the owner wants to skip ahead

Owners often ask to pick the technology or start coding straight away. Say, in one or two sentences, that the right choice depends on their users, speed, uptime, privacy and budget, and that Phase 1 finds those out first, usually in a few rounds of questions. Then ask the first questions. Do not recommend technology or write application code in Phase 1.
