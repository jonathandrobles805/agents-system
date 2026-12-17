---
name: zi-start
description: "Agrees the end goal of a piece of work with the human: looks the facts up in the code, asks the human only the decisions, checks the goal file with factory intake check, then writes the goal and the roadmap row and offers to hand off to /zi-run. Use when there is something to build and no agreed goal yet."
argument-hint: "<what you want, in one sentence>"
allowed-tools: Read, Write, Bash, AskUserQuestion
---

Start a feature. The human said: $ARGUMENTS

Run this in the main session, never in a subagent: it asks the human with AskUserQuestion, which subagents do not have.

**The rule.** Unknowns are facts in the code, so you look them up; decisions are choices only a person can make, so only those go to the human. Asking the human something the code answers is a failure. Never invent a fact and never default a decision.

**The tags.** In the goal template's intake sections (from `## Change type and size` on) every field carries exactly one tag: `[verified: path:line]` followed by the quoted text in backticks, `[verified: factory <command>]` for what a read-only factory command printed, `[decided: <name>, <YYYY-MM-DD>, D<n>]` for a choice the human made in this conversation, `[open: <question>]` for anything not settled. Write a `[verified]` tag only for what you read or ran in this session. A goal with any `[open]` left cannot be agreed.

**A decision points to its answer.** `D<n>` is the human's answer to your question, in `## Decisions` as `- D<n>: <question> → <their answer, word for word> [decided: <name>, <date>]`; `R<n>` is a line of the request that already states the choice, in `## Request` as `- R<n>: "<their words>" [decided: <name>, <date>]`. No answer in this conversation, no `[decided]`: a required row nobody decided stays `[open]`, or is `[verified]` when it is a fact. Never record your own choice, a default, or a value all your drafts agree on as a decision.

**Without factory-core.** If `factory --help` fails or the repository has no `factory/sections.json`, tell the human in one line that the facts cannot be looked up or checked here. Then do steps 1, 2 and 8 with the intent questions below, fill only the sections before `## Change type and size`, delete the intake sections, and record and hand off as usual. Never write a `[verified]` tag or say a fact was checked: `kit validate_docs` prints that the goal was not checked, and that is the truth.

## The order (fixed)

### 1. Read the request and the map
Read `ROADMAP.md`, `ARCHITECTURE.md`, and skim `docs/goals/` so you do not propose something that exists or conflicts. Run `factory intake facts <names...>` on every name the request mentions (a route, table, type, function, file, env var, or a domain word). It prints the matched map ids, the consumers `factory impact` finds, the risk tags of the reached sections, the contract rows found in code, each already tagged. An AMBIGUOUS or UNMATCHED name is an `[open]` item for step 5, not a question yet.

Before you choose the contract, find where the behaviour lives: search for the logic (the computation, the rule, the query: grep its words and follow the calls), not the file where the symptom shows (the component that displays a wrong value usually only calls the code that computes it). Run `factory intake facts` on the candidate names first and take the contract rows from the file that defines them. The check runs impact on those files too, so a goal seeded on the symptom's file fails.

**A clear request.** When the request already states a choice, quote that line under `## Request` as `R<n>`, tag the fields it settles `[decided: <requester>, <date>, R<n>]`, and do not ask about it. Ask only what it leaves open.

Ask the human only the intent the request leaves out, one question at a time: what the end state looks like (observable, not "it works"), who benefits and how they will notice, what is explicitly not part of this. These are decisions; the code cannot answer them.

### 2. Size first
More than one PR means independent deliverables, more than 7 acceptance criteria, or several unrelated sections. Then propose a split (each part its own goal) and let the human choose. Nothing else happens until the goal is one PR. Push back the same way when a stated outcome is not observable; rewrite it together until it is.

Choose a slug (kebab-case, ≤ 40 chars) and write the draft `docs/goals/<slug>.md` from the goal template (`kit lane template goal --slug <slug>`) with `Status: draft`. The kit runs the check after each Write of the file, so its findings come back while you draft; open items are expected until step 7.

### 3. Fill the facts
Paste from step 1 what the code settles, with the tags as printed: existing contract rows, every in-repo consumer `factory impact` links (one line each), the glossary's map ids, and what you read under `## Facts looked up`. An impact answer that is partial or unknown is a fact too: `- Impact is partial: <every item it could not read> [verified: factory impact <the same targets>]`; never claim more than it says. For a proposed change, `factory intake facts <name> --change add:<n>|remove:<n>|rename:<a>:<b>|type:<n>:<type>` gives its compatibility by the rule table; only "do we accept the break and how is it versioned" is a decision, and an additive change has no Breaking line. A risk tag's security row is `[verified]` when the code shows the change does not touch that behaviour (quote the line); otherwise it is a decision.

### 4. Draft the rest 3 times
Draft the remaining fields (change type, new contract rows, data source, acceptance criteria, glossary) three times, each from the request and the facts alone, without reading your other drafts. Compare them field by field: a field where the drafts differ is a candidate unknown; mark it `[open: …]`. A value all three drafts chose, that the human did not state, is still your choice, not theirs: it stays `[open]` until they decide it.

Acceptance criteria: 1 to 7, in EARS form ("When <trigger>, the <subject> shall <response>.", "While …", "Where …", "If <unwanted condition>, then the <subject> shall <response>."), one "shall" each, a literal expected value (a number, `code`, "text", null, true/false), naming a contract row or `section:<id>`. Every When on outside input has an If … then case. Every amount names its asset and its decimals. Each becomes exactly one done-criterion with a test in the spec.

### 5. Look up the candidates
For each `[open]`, ask whether the code can settle it: where a value is stored, who calls a name, what a type is, what happens today. Look it up (`factory intake facts`, `factory impact <targets>`, Read) and tag it `[verified]`. What is left is a decision.

### 6. Ask only decisions
At most 3 per round, ranked scope > security > compatibility > user experience. Each is its own short question, one decision, no paragraph and no sub-questions, asked with AskUserQuestion: two to four short options, your recommended answer first and marked "(recommended)", and one line on why the choice matters. Record each answer word for word as `- D<n>: <question> → <answer> [decided: <their name>, <date>]` in `## Decisions`, and tag the fields it settles `[decided: <their name>, <date>, D<n>]`.

Read each answer against its question. If it does not answer it (it answers another question, or repeats an earlier answer), ask once more in other words. If it still does not fit, do not record it: leave the field `[open]` and tell the human which question is still open. When the human leaves the choice to you ("use your recommendation"), that is an answer: record `- D<n>: <question> → <their words>; so: <the option you recommended> [decided: <their name>, <date>]` and cite D<n>, so the entry shows both the delegation and the value it settled. Never extend it to questions you did not ask.

Always a decision, never a default:
- Crypto wallets: key custody and where keys live; what is signed and what the user sees before signing; amount precision (every amount names its asset and decimals); chain and network; replay and nonce handling.
- B2B marketplaces: tenant isolation (who sees whose data); fees; money movement and refunds; contracts partners depend on (outside consumers); roles and permissions.
- Any project: data retention, personal data, the auth method, breaking an outside consumer.

### 7. Run the check
`factory intake check docs/goals/<slug>.md` (`kit validate_docs docs/goals/<slug>.md` runs the same check). Exit 0 means clear. Fix every error it prints: a fact goes back to step 5, a choice to step 6. Fix each warning (vague or escape words, an adjective with no fit criterion) or, with the human's word, mark the line `[accepted: <reason>]`. Repeat 5 to 7 until it exits 0.

### 8. The human approves
Fill the first sections from the conversation: the header (`Work type`, `Risk`, `Size` as in `## Change type and size`, `Domain`), What we want, Who it is for, Done looks like (one outcome per criterion is fine), Not in this goal, Constraints, Open points settled during discussion. Show the human `## Done looks like`, `## Not in this goal`, `## Acceptance criteria` and `## Decisions` and ask: "Is this the end goal, exactly?" Iterate until they say yes. Do not proceed on "sounds good" to a vague list. On yes, set `Status: agreed` and the agreed-by line. The goal is now locked: only the human changes it, and any change goes back to step 7.

## Record
- Add the feature to `ROADMAP.md` Features table (`| <feature> | <slug> | <milestone> | queued | — | — | — |`) and to the `## Queue` list (ask where in the order if other items are queued). Then confirm the system sees it: `kit lane next-step <slug> --repo .` must answer `research`.
- Commit both on a branch `goal/<slug>`, push, open a PR titled `goal: <feature>`, and merge it with `kit lane merge --pr <url> --repo . --by <name>` (docs only; the human's agreement in this conversation is the approval). It waits for CI and merges only when every required check passed; if it refuses, show its reasons and stop. Never `gh pr merge`.

## Hand off
Ask: "Run it now (`/zi-run <slug>`), queue it for later, or stop here?" On "run", invoke `/zi-run <slug>`. Do not start research or write a spec inside this command.
