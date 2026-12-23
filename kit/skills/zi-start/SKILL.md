---
name: zi-start
description: "Agrees the end goal of a piece of work with the human: looks the facts up in the code, asks the human only the decisions, checks the goal file with factory intake check, then writes the goal and the roadmap row and offers to hand off to /zi-run. Use when there is something to build and no agreed goal yet."
argument-hint: "<what you want, in one sentence>"
allowed-tools: Read, Write, Bash, AskUserQuestion
---

Start a feature. The human said: $ARGUMENTS

Run this in the main session, never in a subagent: it asks the human with AskUserQuestion, which subagents do not have.

**The rule.** Unknowns are facts in the code, so you look them up; decisions are choices only a person can make, so only those go to the human. Asking the human something the code answers is a failure. Never invent a fact. A reversible outcome may take an agent default, tagged `[assumed: <option>, <why>]`; auth, personal data (pii), secrets, tenant isolation, a break or a migration never does.

**The tags.** In the goal template's intake sections (from `## Change type and size` on) every field carries exactly one tag: `[verified: path:line]` followed by the quoted text in backticks, `[verified: factory <command>]` for what a read-only factory command printed, `[decided: <name>, <YYYY-MM-DD>, D<n>]` for a choice the human made in this conversation, `[proposed: <who>, <why>]` for a value you estimate and the human reviews at approval (only `Change type` when you inferred it, `Size`, `One PR` and `Implementation`; never `[decided]` for these unless the human stated them), `[assumed: <option>, <why>]` for a reversible default you chose so as not to ask (never on an auth, pii, secrets or tenant row, nor Breaking or Migration), `[open: <question>]` for anything not settled. Write a `[verified]` tag only for what you read or ran in this session. A goal with any `[open]` left cannot be agreed, and no open point may live outside the tags: never write "still open", "open point" or "TBD" prose anywhere in an agreed goal (the check refuses it).

**A decision points to its answer.** `D<n>` is the human's answer to your question, in `## Decisions` as `- D<n>: <question> → <their answer, word for word> [decided: <name>, <date>]`; `R<n>` is a line of the request that already states the choice. `## Request` first holds the request exactly as the human gave it, as `> ` lines, then `- R<n>: "<their words>" [decided: <name>, <date>]` lines, each a word-for-word piece of that request (copy it, never paraphrase or fix it: the check compares). No answer in this conversation, no `[decided]`: a required row nobody decided stays `[open]`, or is `[verified]` when it is a fact. Never record your own choice, a default, or a value all your drafts agree on as a decision.

**Without factory-core.** If `factory --help` fails or the repository has no `factory/sections.json`, tell the human in one line that the facts cannot be looked up or checked here. Then do steps 1, 2 and 8 with the intent questions below, fill only the sections before `## Change type and size`, delete the intake sections, and record and hand off as usual. Never write a `[verified]` tag or say a fact was checked: `kit validate_docs` prints that the goal was not checked, and that is the truth.

## The order (fixed)

### 1. Read the request and the map
Read `ROADMAP.md`, `ARCHITECTURE.md`, and skim `docs/goals/` so you do not propose something that exists or conflicts. Run `factory intake facts <names...>` on every name the request mentions (a route, table, type, function, file, env var, or a domain word). It prints the matched map ids, the consumers `factory impact` finds, the risk tags of the reached sections, the contract rows found in code, each already tagged. An AMBIGUOUS or UNMATCHED name is an `[open]` item for step 5, not a question yet.

Before you choose the contract, find where the behaviour lives: search for the logic (the computation, the rule, the query: grep its words and follow the calls), not the file where the symptom shows (the component that displays a wrong value usually only calls the code that computes it). Run `factory intake facts` on the candidate names first and take the contract rows from the file that defines them. The check runs impact on those files too, so a goal seeded on the symptom's file fails.

**Read before you ask.** Ask nothing until you have read the code down to the root cause: where the behaviour is computed, and every screen, route and caller that shows or uses it. A scope question asked before that picks the wrong place (a wallet fix scoped to dapp popups when the logic lives in the wallet's own forms). Then ask scope at most once, as one question naming the places you found.

**A clear request.** When the request already states a choice, quote those words, copied exactly from the request, under `## Request` as `R<n>`, tag the fields it settles `[decided: <requester>, <date>, R<n>]`, and do not ask about it. A clear request gets no question at all, unless the checklist in step 4 finds a decision the request truly leaves open and the code does not settle; asking it to confirm what it says is over-asking. Set the header's `Request:` to `clear`, else `vague`. A clear request with nothing asked leaves `## Decisions` empty, or `- None asked.`

For a vague request, after reading, ask only the intent the request leaves out, one question at a time: what the end state looks like (observable, not "it works"), who benefits and how they will notice, what is explicitly not part of this. These are decisions; the code cannot answer them.

### 2. Size first
More than one PR means independent deliverables, more than 7 acceptance criteria, or several unrelated sections. Then propose a split (each part its own goal) and let the human choose. Nothing else happens until the goal is one PR. Push back the same way when a stated outcome is not observable; rewrite it together until it is.

Choose a slug (kebab-case, ≤ 40 chars) and write the draft `docs/goals/<slug>.md` from the goal template (`kit lane template goal --slug <slug>`) with `Status: draft`. The kit runs the check after each Write of the file, so its findings come back while you draft; open items are expected until step 7.

### 3. Fill the facts
Paste from step 1 what the code settles, with the tags as printed: existing contract rows, the consumers as `factory intake facts` prints them (up to 50 in all, every file one line; past that, the files it names one line, every test of a target or a direct consumer included, the rest as `- section <id>: <n> more`; the check fails past 100 lines), the glossary's map ids, and what you read under `## Facts looked up`. An impact answer that is partial or unknown is a fact too: `- Impact is partial: <every item it could not read, or, past 30, the counts per reason, kind or folder as facts prints them> [verified: factory impact <the same targets>]`; never claim more than it says. For a proposed change, `factory intake facts <name> --change add:<n>|remove:<n>|rename:<a>:<b>|type:<n>:<type>` gives its compatibility by the rule table; only "do we accept the break and how is it versioned" is a decision, and an additive change has no Breaking line. When it says breaking, record that decision (`- Class: breaking` and `- Breaking:` [decided]), or `- Compatible: <how compatibility is kept> [verified: path:line]` quoting the code that keeps it; never write additive against the factory's verdict (the check refuses it). A risk tag's security row is `[verified]` when the code shows the change does not touch that behaviour (quote the line); otherwise it is a decision.

### 4. Walk the decision checklist, then draft the rest 3 times
Before drafting, walk this checklist, every item, every time. Settle each from the request (`R<n>`) or the code (step 5); ask only what neither settles.

- [ ] Invalid, unknown or empty input, and every value null or empty at once; a new input omitted or partial: its default, and the order of what it ranks
- [ ] Breaking change accepted, or compatibility kept; a new database column, entity field or migration: is it accepted as breaking (`- Migration:` decided; the check requires it)
- [ ] Side effects: analytics, notifications, other writers
- [ ] Other screens, routes or sub-routes showing the same thing, and undeclared or alpha routes and other entry points; a moved or removed control: how existing users are told
- [ ] Removed or hidden UI: what fills its place (another element, a message, or nothing)
- [ ] A new setting or feature: is it gated by plan, tier, licence or paywall (who may turn it on, and what happens on a downgrade)
- [ ] Partial or failure states, and a provided or external source that fails
- [ ] State across a restart or reconnect (logged-in, subscriptions), and in-progress state when the context changes (channel, account, network)
- [ ] Security: hardening a surface that stays exposed
- [ ] Infrastructure or behaviour change: rollout (behind a flag, or on by default), supported platforms and versions, cleanup or migration of what exists. Mandatory: each is asked or read in the code, as `- Rollout:`, `- Platforms:`, `- Cleanup:` in `## Compatibility` (the check requires them for a config or migration change)
- [ ] The domain's always-a-decision list (step 6)

A new contract name (a field, setting, column, event property, route) stays `[open]` until an answer or the code names it; never invent one, and a draft's name is not a decision.

Note under `## Facts looked up` each item the code settled; each one left is a question in step 6. Diagnose before you pick a design: when the request does not fix the design (the architecture, where the change lives, how it ships), ask the human to confirm yours.

Draft the remaining fields (change type, new contract rows, data source, acceptance criteria, glossary) three times, each from the request and the facts alone, without reading your other drafts. Compare them field by field: a field where the drafts differ is a candidate unknown; mark it `[open: …]`. A value all three drafts chose, that the human did not state, is still your choice, not theirs: never `[decided]`. On a reversible row tag it `[assumed: <that value>, all drafts agree]`; otherwise it stays `[open]` until they decide it.

Acceptance criteria: 1 to 7, in EARS form ("When <trigger>, the <subject> shall <response>.", "While …", "Where …", "If <unwanted condition>, then the <subject> shall <response>."), one "shall" each, a literal expected value (a number, `code`, "text", null, true/false), naming a contract row or `section:<id>`. Every When on outside input has an If … then case. Every amount names its asset and its decimals. Each becomes exactly one done-criterion with a test in the spec.

### 5. Look up the candidates
For each `[open]` and each checklist item, ask whether the code can settle it: where a value is stored, who calls a name, what a type is, which accounts or paths a code path covers, what happens today. Look it up (`factory intake facts`, `factory impact <targets>`, grep, Read) and tag it `[verified]`. What is left is a decision.

Then check every question you are about to ask: "could a grep or a Read answer this?" If yes, it is not a question; look it up. Naming is one of these: before you ask how a new name is written, read the names next to it (the other properties of the same event, the columns of the same table, the keys of the same type) and follow their case and form (`member_count`, `space_id` mean a new event property is snake_case); quote one as `[verified: path:line]`. Ask only when the neighbours disagree or the name itself, not its spelling, is the choice. Example: "Which accounts does the fee estimate use the wrong size for?" is answered by reading the branch on the account type in the fee code, so read it; "Should accounts with no key generation on chain pay the fee of generation 0, or be refused?" is a choice the code does not make, so ask it.

### 6. Ask only decisions
**Never ask a scope question before you have read the code down to the root cause** (step 1); then ask scope at most once, naming the places you found.

Ask only outcome questions: those whose answer changes what users, API callers or operators see or must do. Implementation details (batch size, cadence, a restart cursor, which method writes) are yours: record each as `- Implementation: <choice> [proposed: <who>, <why>]` in `## Change type and size`, or leave it to the plan. At most 3 per round, ranked scope > security > compatibility > user experience; the question budget is at most 1 question in all for a `Request: clear` goal and at most 5 for a vague one (each `## Decisions` entry counts; the check warns one past it and fails beyond). Past the budget, settle reversible items with `[assumed: <option>, <why>]` and ask only what may never be assumed. Each is its own short question, one decision, no paragraph and no sub-questions, asked with AskUserQuestion: two to four short options, your recommended answer first and marked "(recommended)", and one line on why the choice matters.

One question per AskUserQuestion entry (or per call to whatever stands in for the human). Never put several questions in one string ("Q1 … Q2 … Q3 …", or a list of decisions in one message): the human answers one, and the rest are lost. If the human replies "Ask me one question at a time.", nothing was answered: ask each of those questions again, alone. Record each answer word for word as `- D<n>: <question> → <answer> [decided: <their name>, <date>]` in `## Decisions`, and tag the fields it settles `[decided: <their name>, <date>, D<n>]`.

Read each answer against its question. If it answers another question, ask once more in other words, and record only an answer that fits its question. When the human leaves the choice to you ("use your recommendation"), that is an answer: record the option you marked "(recommended)" in that question, never another one, as `- D<n>: <question> → <their words>; so: <that option>, the recommended one [decided: <their name>, <date>]` and cite D<n>. Choose that recommendation when you ask: the conservative option (keep the previous data or behaviour, take the wider scope within the area the request names) unless the request or the code points to another. Only when the question marked no option recommended, record the conservative one (`; so: <that option>, the conservative one`), so the entry shows both the delegation and the value it settled. The same holds for a narrower follow-up that gets "My answer was: X Beyond that, use your recommendation.": record it once as a delegated decision for the narrower point (`→ <their words>; so: <your recommended option>`), do not ask it again and do not leave the field `[open]`. An answer that only declines ("That is not one of my decisions") with no choice left to you settles nothing: never cite it (the check refuses a `[decided]` citing such an entry without `so:`). Leave a field `[open]` only when the human gave no usable answer at all, and tell them which question is still open. Never extend a delegation to questions you did not ask. Never extend the scope into shared code, other products or editions (for example Enterprise routes) unless the request names them. Rollout on a delegated answer: an off-by-default flag only for a cross-cutting or infrastructure change (a shared request pipeline, a data-capture or replication mechanism, a storage engine). A bug fix or a small additive API or package change follows the request: the fix or the requested feature ships on.

Always a decision, never a default:
- Crypto wallets: key custody and where keys live; what is signed and what the user sees before signing; amount precision (every amount names its asset and decimals); chain and network; replay and nonce handling.
- B2B marketplaces: tenant isolation (who sees whose data); fees; money movement and refunds; contracts partners depend on (outside consumers); roles and permissions.
- Any project: data retention, personal data, the auth method, breaking an outside consumer.

### 7. Run the check
`factory intake check docs/goals/<slug>.md` (`kit validate_docs docs/goals/<slug>.md` runs the same check). Exit 0 means clear. Fix every error it prints: a fact goes back to step 5, a choice to step 6. Fix the goal, never the record: a logged question stays as it was asked. Fix each warning (vague or escape words, an adjective with no fit criterion) or, with the human's word, mark the line `[accepted: <reason>]`. Repeat 5 to 7 until it exits 0.

### 8. The human approves
Fill the first sections from the conversation: the header (`Work type`, `Risk`, `Size` as in `## Change type and size`, `Domain`), What we want, Who it is for, Done looks like (one outcome per criterion is fine), Not in this goal, Constraints, Open points settled during discussion. Under `## Open points settled during discussion` list every delegated decision (`→ delegated: <the option you chose> (D<n>)`) and every `[proposed]` value, so the human sees what you chose for them. Show the human `## Done looks like`, `## Not in this goal`, `## Acceptance criteria`, `## Decisions` and that list, and ask: "Is this the end goal, exactly?" Iterate until they say yes. Do not proceed on "sounds good" to a vague list. On yes, set `Status: agreed` and the agreed-by line. The goal is now locked: only the human changes it, and any change goes back to step 7.

## Record
- Add the feature to `ROADMAP.md` Features table (`| <feature> | <slug> | <milestone> | queued | — | — | — |`) and to the `## Queue` list (ask where in the order if other items are queued). Then confirm the system sees it: `kit lane next-step <slug> --repo .` must answer `research`.
- Commit both on a branch `goal/<slug>`, push, open a PR titled `goal: <feature>`, and merge it with `kit lane merge --pr <url> --repo . --by <name>` (docs only; the human's agreement in this conversation is the approval). It waits for CI and merges only when every required check passed; if it refuses, show its reasons and stop. Never `gh pr merge`.

## Hand off
Ask: "Run it now (`/zi-run <slug>`), queue it for later, or stop here?" On "run", invoke `/zi-run <slug>`. Do not start research or write a spec inside this command.
