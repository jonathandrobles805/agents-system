# Factory Step 1, Intake: plan

Date: 2026-12-16 · Status: approved by the owner, 2026-12-16 · Builds on: `kit/templates/goal.md`, `kit/skills/zi-start/SKILL.md`, `docs/KIT-SPEC.md` §5.2 spec rules, factory-core (Step 0) · Research: `docs/research/factory-intake-spec-driven-tools.md`, `docs/research/factory-intake-requirements-standards.md`, `docs/research/factory-intake-industry-practices.md`, `docs/research/factory-intake-llm-clarification.md`

## The goal of this step (fixed)

Turn a vague request ("add history to the API", "make login faster") into an agreed goal that later steps can trace without guessing. Done means: every field of the goal is either a fact with a source, a decision a named person made, or an open question; nothing is invented; and a script, not an agent, says whether it is clear enough.

The rule from the owner's design stays the centre: **unknowns are facts in the code, so the agent looks them up; decisions are choices only a person can make, so only those go to a person.**

## What the research says (and so what we do)

| Finding | Source | So |
|---|---|---|
| Asking a model "is this ambiguous?" is right about half the time (CLAMBER, best model 54%) | LLM clarification report | Do not ask the model to judge clarity; a script checks fixed rules, and disagreement between drafts finds unknowns |
| Drafting several times and comparing finds ambiguity better (AUROC 0.82 vs 0.73); ClarifyGPT asks only where sampled answers differ | LLM clarification report | Draft the form 3 times; a field where drafts differ becomes a candidate unknown |
| The best agents explore the code before asking; questions the code could answer add little (Ambig-SWE, ICLR 2026) | LLM clarification, spec-tools reports | Facts are looked up first (factory impact, sections, cards, consumers); asking a person a fact is a failure we measure |
| Agents built to ask over-ask (73–83%) and do worse on clear requests; always asking lowers good-interaction rates | LLM clarification report | At most 3 questions per round, only decisions, each as options with a recommended default and why it matters |
| BMAD: investigate without asking ("keep looking until you know"); what remains becomes an Open Question with options, never an assumption; approval waits until none are left; approved intent is locked | spec-tools report | The same: open questions block approval; after approval only a person changes the goal |
| Spec Kit guesses "industry defaults" (auth method, data retention) | spec-tools report | Never default a decision; for wallets and marketplaces those defaults are security decisions |
| Non-goals and a size budget come first (Google design docs, Shape Up appetite, PEP "one proposal") | industry report | Keep `Not in this goal` and `Size`; a request that is more than one PR is split before anything else |
| Breaking vs additive comes from a fixed rule table (Google AIP-180, Stripe) | industry report | Compatibility is computed from the contract change; only "do we accept a breaking change and how is it versioned" is a decision |
| Ethereum EIPs reject a proposal without Security Considerations | industry report | Every risk tag on a reached section needs a decided security row |
| INCOSE's 42 rules give checkable word lists; word lists alone are noisy (Smella: 48–59% of flags real); structure checks reach 89% (Paska) | requirements report | Structure rules block; vague-word hits only warn, fixed or marked `[accepted: reason]` |
| EARS sentence patterns (When / While / If…then / Where) give criteria a grammar; Volere fit criteria turn "faster" into baseline, target, percentile, measuring command | requirements report | Acceptance criteria are EARS sentences with a literal expected value; "fast", "secure", "easy" need a fit criterion |
| Claude Code's question tool is not available inside subagents | spec-tools report | Intake runs in the main session, as `/zi-start` already does |

## The goal file (extends `kit/templates/goal.md`; nothing removed)

Every field carries exactly one tag:

- `[verified: path:line]` or `[verified: factory <command>]`: a fact, with where it was read.
- `[decided: <name>, <date>, D<n>]`: a choice a named person made in this conversation, citing their answer in `## Decisions` (`- D<n>: <question> → <answer>`), or `R<n>`, the line of `## Request` that already states it. A required row nobody decided stays `[open]`, or `[verified]` when it is a fact (tightened 2026-12-16 after the first real run, `factory-core/eval/reports/2026-12-16-intake-real-run-1.md`: 37 of 93 decided tags had no answer behind them).
- `[open: <question>]`: not settled yet. A goal with any `[open]` cannot be approved.

New sections, after the existing ones:

1. **Change type and size.** feature, fix, refactor, config, security, migration; S / M / L as the kit defines; "one PR?" (yes, or the proposed split).
2. **Contract.** One row per name that changes: `name | type | nullable | example | change (add / change / remove)`. Taken from the code where it exists (`[verified]`), decided where it is new.
3. **Data source.** For each new value: stored (table and column), computed (from what), or missing (a decision).
4. **Consumers.** In the repo: the files `factory impact` lists for the contract (verified). Outside the repo: from `factory/map/consumers.json`, and anything impact reports as unknown becomes an `[open]` item to confirm, never a guess.
5. **Compatibility.** Computed by rule: removed or renamed field, type change, new required input, changed meaning of a value = breaking; added optional field = additive. Breaking needs a decided row: accepted or not, and how it is versioned.
6. **Security and privacy.** One row per risk tag on a reached section (from the cards: auth, payments, secrets, migrations, plus wallet and marketplace tags). Each is decided, or verified when the code shows the change does not touch that behaviour.
7. **Acceptance criteria.** `AC1..ACn`, n from 1 to 7, in EARS form, each ending in something a test can observe, with a literal expected value. Each names a contract or section id. Each `When` that takes outside input has an `If … then` failure case. Each later becomes exactly one done-criterion with a test name, as the spec rules already require.
8. **Glossary.** Each domain term mapped to a code map id (`route:/api/history`, `table:transactions`, a file) or marked `new`.
9. **Facts looked up** and **Decisions**: the two lists the tags point to, so a reviewer sees what was read and what was chosen.

Grammar the check parses (full spec: `factory-core/README.md`, "The goal file"): each new section is a `##` heading with these names; a field is a `- ` line or a table row and carries exactly one of the three tags (`[accepted: reason]` may be added to accept a line's warnings). Contract rows are `Name | Type | Nullable | Example | Change | Tag`, a rename or type change written `old → new`, Nullable `required` for an input the caller must send. Consumers are `- <path> [verified: factory impact <targets>]`, plus `- Impact is partial: …` when impact's answer is not complete. Compatibility is `- Class: additive|breaking` and, for a break, `- Breaking: …`. Criteria are `- AC<n>. <EARS sentence>`, optionally followed by `Expect: <literal>.` and `Covers: <contract names or section:<id>>.`. Change type and size holds `- Change type:`, `- Size:` and `- One PR:`.

Always a decision, never a default (per domain):

- Crypto wallets: key custody and where keys live, what is signed and what the user sees before signing, amount precision (every amount names its asset and decimals), chain and network, replay and nonce handling.
- B2B marketplaces: tenant isolation (who sees whose data), fees, money movement and refunds, contracts partners depend on (outside consumers), roles and permissions.
- Any project: data retention, personal data, auth method, breaking an outside consumer.

## The order (fixed)

1. **Read the request and the map.** Sections, cards, `factory impact` on the names the request mentions (resolved through the glossary), consumers, risk tags.
2. **Size first.** If it is more than one PR (independent deliverables, more than 7 criteria, several unrelated sections), propose a split and let the person choose. Nothing else happens until it is one PR.
3. **Fill the facts** from the code, tagged `[verified]`.
4. **Draft the rest 3 times** independently; any field where drafts disagree becomes a candidate unknown.
5. **Look up** every candidate the code can settle.
6. **Ask only decisions**, at most 3 per round, ranked scope > security > compatibility > user experience, each with options, a recommended answer and one line on why it matters. Record the answer as `[decided]`.
7. **Run the check** (`factory intake check`, below). Fix what it reports; repeat 5–7.
8. **The person approves** the goal (the existing `/zi-start` step: "Is this the end goal, exactly?"). After approval the goal is locked: only a person changes it, and a change goes back to step 7.

## The "clear enough" check (a script, not an agent)

`factory intake check <goal.md>`, exit 0 clear, 1 not clear, with every reason. Blocking rules:

- C1. Every field has exactly one tag; no `[open]` is left.
- C2. Every `[verified: path:line]` resolves (the file and line exist and the quoted text is on that line); every `[verified: factory …]` re-runs and gives the same answer.
- C3. Consumers include every in-repo file `factory impact` lists for the contract, which includes the files `factory intake facts` finds defining its existing names; an impact answer that is partial or unknown appears as a decided row, or as a verified row of that impact naming every item it could not read.
- C4. Compatibility matches the rule table; a breaking change has a decided row.
- C5. Every risk tag on a reached section has a security row: decided, or verified when the code shows the change does not touch that behaviour.
- C6. 1 to 7 acceptance criteria; each matches an EARS pattern, names a contract or section id, and ends in a literal observable value; every `When` on outside input has an `If … then` case; every amount names an asset and decimals.
- C7. Every glossary term resolves to a map id or is marked `new`.
- C8. One PR (size rule).
- C9. Every `[decided]` tag cites an entry that exists, given by the person it names; each Decisions entry has an answer.

Warnings (never block): vague and escape words from INCOSE's lists ("fast", "user-friendly", "where possible", "etc.", "and/or", "as needed"), fixed or marked `[accepted: reason]`; an adjective with no fit criterion.

## Where it lives

- **factory-core** (Step 0 code): `factory intake facts <names...>` prints, from the map, the facts intake needs (matched map ids, consumers, risk tags, contract rows found in code, compatibility of a proposed change); `factory intake check <goal.md>` runs C1–C8. Deterministic, no network, no agent.
- **The kit**: `kit/templates/goal.md` gains the new sections; `kit/skills/zi-start/SKILL.md` follows the order above and calls the two commands; `validate_docs --type goal` runs the check when factory-core is installed.
- Nothing is copied from other repositories; patterns are reimplemented (Paska is GPLv3).

## How we prove it works (measured before it is trusted)

Built first, before the intake code, and judged by independent testers who did not write it:

- **Dataset.** About 30 requests per domain (crypto wallet, B2B marketplace, plain API), taken from merged pull requests with tests in public repositories never used in development (for example MetaMask extension, Rabby, Medusa, Saleor, cal.com). Each issue is cut down to a one-line vague request; a simulated owner holds the full issue and the PR and answers only decisions.
- **Measures and gates:**
  - questions to the person that the code could answer: 0 (target), at most 5% of questions;
  - decisions found: ≥ 90% of the real decisions in the PR discussion;
  - in-repo consumers: 100% of the files the PR changed that impact reaches;
  - over-asking on already clear requests: at most 1 question on average;
  - check catches planted faults: 100% of goals with an invented field, a missing consumer, an unhandled breaking change or an untestable criterion;
  - criterion to test: for a sample, each acceptance criterion's test fails before the PR and passes after;
  - field accuracy against the PR: reported per field.
- **Precision of the check:** planted smells into clean criteria (catch rate) and hand-labelled real criteria (false flags); word-list warnings may be noisy, blocking rules may not.

## Build order

1. Dataset and the intake eval (the measuring tool), on public repos.
2. `factory intake check` with C1–C8, tests first, planted faults.
3. `factory intake facts`, tests first.
4. Goal template and `/zi-start` skill updated to the order above.
5. Run the eval; independent testers check every gate and try to break the check.

Out of scope here: Steps 2–4 (triage, impact classification, plan). Intake hands them a goal; they are planned separately.

## Status

2026-12-16, after run 3 (`factory-core/eval/reports/2026-12-16-intake-real-run-3.md`): builds 1–4 done; the run-3 intake and check fixes landed (read to the root cause before one scope question, no questions on clear requests, edge-decision checklist, consumers listed directly and counted per section, warnings for a long Consumers list and a vague goal with no Decisions). Not ready: decision recall 0.46 against 0.9; run 4 measures these fixes.

2026-12-16, after run 4 (`factory-core/eval/reports/2026-12-16-intake-real-run-4.md`): check fixes landed (C2 re-runs `intake facts --change`, "None asked" on clear goals, C9 open-text only in answers and agreed fields, targets'-folder tests named, past 30 direct consumers must_review plus the 30 top-ranked are named and the rest counted, unread files counted per reason, Consumers past 100 lines fails) and the skill's checklist, conservative delegation and no-edit rules. Not ready: decision recall 0.62 against 0.9; run 5 measures these fixes.

2026-12-16, gate decision by the owner: Step 1 closes at hand-graded decision recall ≥ 0.9 on **outcome decisions only** (those that change what users, API callers or operators see or must do: behaviour, contract, compatibility, rollout, data kept or lost); implementation choices the PR author made while coding are not counted. Rounds now run fast: unit tests and goal replay for check and code fixes, re-runs of only the failed items for skill fixes, and one final full run on held-out set 5.

2026-12-17, closed by the owner with a recorded gap: the final held-out run (`factory-core/eval/reports/2026-12-17-intake-real-run-5.md`, model owner) scored outcome-only recall 0.74 against 0.9; every other gate passed. Accepted because the misses are request-specific edge decisions that a checklist does not generalise to, and the approver sees every decision at "Is this the end goal, exactly?" before anything is built. Open: re-measure on a fresh held-out set whenever the skill's questioning step changes.
