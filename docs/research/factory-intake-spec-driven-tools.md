# Research: how spec-driven AI coding tools turn a vague request into an agreed goal

- Question: How do spec-driven AI coding tools (Spec Kit, BMAD, Kiro, Claude Code, Codex, Cursor, Tessl, Devin) turn a vague request into a goal: what they ask and in what order, what they produce, how they decide it is clear enough, how they separate facts from decisions, how they handle a request that is too big, and what evidence shows it works?
- Slug: factory-intake-spec-driven-tools
- Date: 2026-12-16
- Commit: 31ff133
- Requested by: owner (factory Step 1 Intake, research for `docs/plans/factory-intake-plan.md`)

## Method

A researcher read the Spec Kit repository at commit `9592773b` and the BMAD-METHOD repository at commit `466d3822`, the vendor documentation and the Ambig-SWE paper listed under Sources, all on 2026-12-16, after reading this repository's `kit/templates/goal.md`, `kit/templates/spec.md`, `kit/skills/zi-start/SKILL.md`, `docs/KIT-SPEC.md` §5.2 and the factory-core cards and impact command, so the proposals build on them. Findings about this repository were re-checked against its files when this record was written.

## Findings

### Starting point in this repository

- F1. `/zi-start` already asks one question at a time and stops when every section of the goal can be written without inventing anything. [verified: kit/skills/zi-start/SKILL.md:20-20] `Stop asking when you can write every section of the goal template without inventing anything`
- F2. `/zi-start` already splits a goal at more than about 5 done-criteria. [verified: kit/skills/zi-start/SKILL.md:18-18] `more than ~5 done-criteria`
- F3. `/zi-start` runs with `AskUserQuestion` in its allowed tools, in the main session. [verified: kit/skills/zi-start/SKILL.md:5-5] `allowed-tools: Read, Write, Bash, AskUserQuestion`
- F4. A spec's done-criteria need a test name and its Open questions must be empty before approval. [verified: docs/KIT-SPEC.md:194-194] `each done-criterion has a test name; Open questions is empty before approval`

### Spec Kit

- F5. Spec Kit `/specify` writes a draft first. It guesses wherever a "reasonable default" exists and records the guess under Assumptions. It marks `[NEEDS CLARIFICATION: q]` only when three things are true: the point affects scope or UX, it can be read more than one way, and there is no default. At most 3 marks are allowed, ranked scope > security > UX > technical. An LLM-judged checklist follows. [docs: https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/specify.md @ 9592773b]
- F6. Spec Kit `/clarify` rates 11 categories as Clear, Partial or Missing and ranks gaps by Impact × Uncertainty. It asks at most 5 questions, one at a time. Each is multiple choice or answerable in 5 words or fewer, and comes with a Recommended answer and one line on why it matters. Answers are written into the requirement they settle. High-impact gaps left unasked are listed as "Deferred". [docs: https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/clarify.md @ 9592773b]
- F7. Spec Kit added a regression test because agents used a catch-all "defer to planning" to skip NFRs and acceptance criteria (#1717); now only "implementation method, tech-stack comparison, or task breakdown" may be deferred. [docs: https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/tests/test_clarify_stage_gate.py @ 9592773b]
- F8. Spec Kit contradicts itself: its essay says "Mark all ambiguities… Don't guess", but the `/specify` command caps the marks at 3 and says to guess (F5). [docs: https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/spec-driven.md @ 9592773b]
- F9. In Spec Kit, technical unknowns become research-agent tasks in `/plan` Phase 0, and `/plan` fails if any is left unresolved. [docs: https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/plan.md @ 9592773b]
- F10. Spec Kit's "industry default" examples include "Authentication… OAuth2" and "Data retention", which it files as assumptions rather than questions. [docs: https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/specify.md @ 9592773b]

### BMAD

- F11. BMAD `bmad-build` is the cleanest at separating facts from decisions. Before asking: "Do not fill unsupported gaps and do not ask the user… step-02 investigates first." Then: "Do not ask the human during investigation… Keep looking until you know." What remains becomes an Open Question with "the choice, options, and what each means", and is "never" written "as an assumption". Approval happens only when Open Questions is empty; the approved intent is then held in `<frozen-after-approval>`, which only the human may change. [docs: https://github.com/bmad-code-org/BMAD-METHOD/blob/466d3822ba28eeff215d08a52500b2aa4df06cf3/skills/method/bmad-build/step-02-plan.md @ 466d3822]
- F12. BMAD's size rule: a request has more than one goal when it holds ≥2 "independent shippable deliverables… merged as a separate PR"; the rule says to "Never count surface verbs, 'and' conjunctions"; goals split off go to `deferred-work.md`. [docs: https://github.com/bmad-code-org/BMAD-METHOD/blob/466d3822ba28eeff215d08a52500b2aa4df06cf3/skills/method/bmad-build/workflow.md @ 466d3822]
- F13. BMAD acceptance criteria are "atomic EARS clauses" that cite REQ/INV IDs, with an I/O & Edge-Case Matrix. [docs: https://github.com/bmad-code-org/BMAD-METHOD/blob/466d3822ba28eeff215d08a52500b2aa4df06cf3/skills/method/bmad-agent-pm/SKILL.md @ 466d3822]

### Kiro and EARS

- F14. Kiro writes requirements.md as user stories plus EARS ("WHEN… THE SYSTEM SHALL…"); design.md is written only after the human confirms, then tasks.md. Its docs do not describe clarifying questions. An optional "Analyze Requirements" step checks for ambiguity, conflicts and gaps. [docs: https://kiro.dev/docs/specs/feature-specs/requirements-first/ @ 2026-12-16]
- F15. Kiro advises one spec per feature and publishes no metrics. [docs: https://kiro.dev/docs/specs/best-practices/ @ 2026-12-16]
- F16. EARS has five patterns: ubiquitous, WHEN, WHILE, WHERE, and IF/THEN for unwanted behaviour. [docs: https://doi.org/10.1109/RE.2009.9 @ 2009]

### Measured evidence

- F17. Ambig-SWE (ICLR 2026): models "almost never interact" unless prompted. With interaction, Claude Sonnet 4 recovers 89% of the resolve rate it gets on fully specified issues; the paper reports gains of up to 74% over not interacting. Weaker models "ask implementation questions the codebase could answer"; the best explore the code first, then ask about behaviour and failure. [docs: https://arxiv.org/abs/2502.13069v3 @ v3]
- F18. Devin asks until its confidence is green; Cognition says green-confidence tasks merge about twice as often as red ones (a vendor claim, not an independent measurement). [docs: https://cognition.com/blog/devin-2-1 @ 2026-12-16]

### Agent harnesses

- F19. Claude Code advises: "Interview me until you could write the spec, then write it to SPEC.md", then build in a fresh session. [docs: https://code.claude.com/docs/en/best-practices.md @ 2026-12-16]
- F20. Claude Code's `AskUserQuestion` takes 1-4 questions with 2-4 options each and is not available in subagents. [docs: https://code.claude.com/docs/en/agent-sdk/user-input @ 2026-12-16]
- F21. Codex ExecPlans tell the agent to "Resolve ambiguities autonomously" and record each choice in a Decision Log; acceptance is "behavior a human can verify". [docs: https://developers.openai.com/cookbook/articles/codex_exec_plans @ 2026-12-16]
- F22. Cursor Plan Mode researches, asks and saves a markdown plan, with no metrics. [docs: https://cursor.com/blog/plan-mode @ 2026-12-16]
- F23. Tessl's flow is interview, then `.spec.md` with `[@test]` links, then approval; only its index page was read. [docs: https://tessl.io/registry/tessl-labs/spec-driven-development/files/docs/index.md @ 2026-12-16]

### Conclusions

- F24. Only BMAD separates facts from decisions explicitly, and no tool publishes an independent measurement of its intake; the only measured evidence is Ambig-SWE's, which supports investigating before asking. [inferred: from F5,F11,F14,F15,F17,F18,F21,F22]
- F25. Intake has to run in the main session (as `/zi-start` already does) or ask through a file, because the question tool is not available in subagents. [inferred: from F3,F20]

## What I could not verify

- U1. Whether Spec Kit's 3/5 question caps were ever measured [unknown] Resolve by: searching spec-kit issues for clarify evaluations.
- U2. Kiro's questioning behaviour (closed source) [unknown] Resolve by: running 5 dataset requests through Kiro and logging what it asks.
- U3. Tessl's `.spec.md` format and one-question rule [unknown] Resolve by: fetching docs/spec-format.md and rules/ from the registry tile.
- U4. Whether Ambig-SWE's synthetic gaps match real vague requests [unknown] Resolve by: comparing decision recall on the PR dataset with the paper.
- U5. Which Spec Kit file holds the "Authentication… OAuth2" and "Data retention" default examples in F10 (the report quotes them without naming the file; `specify.md` is where defaults are defined) [unknown] Resolve by: grepping the spec-kit repository at `9592773b` for `OAuth2`.
- U6. How many questions people tolerate before rubber-stamping [unknown] Resolve by: logging accept rate and answer time over the first 20 goals.

## Confidence

High for F1 to F4: this repository's files. High for F5 to F13: tool source and prompts pinned to commits. Medium for F14 to F23: vendor documentation and one paper, with F18 a vendor claim. Medium for F24 and F25: conclusions drawn from them.

## Recommendation

Copy BMAD's look-it-up-before-asking order and its Open-questions-block-approval rule (F11), Spec Kit's question shape (F6), the deferrable-items regression test (F7), BMAD's PR-count split test (F12) and EARS IF/THEN criteria (F16); do not copy industry-default guesses (F10), hard question caps, autonomous resolution (F21) or a self-graded LLM checklist (F5). Keep intake in the main session (F25).

### Systems compared

| | Asks | Order | Artifact | Clear enough | Facts vs decisions | Too big | Evidence |
|---|---|---|---|---|---|---|---|
| Spec Kit | ≤3, then ≤5, with a recommendation | draft, mark, ask | spec.md + checklist | 0 markers, LLM checklist | partial: guesses go to Assumptions | P1-P3 stories | none |
| Kiro | not documented | req, design, tasks | 3 md files | human confirms | none | one spec per feature | none |
| BMAD | after investigation | split, investigate, ask | plan with frozen block | Open Questions empty | explicit (F11) | PR test | none |
| Claude Code / Cursor | model picks | explore, ask, plan | SPEC.md | judgement | prompt-dependent | none | none |
| Codex | never | — | PLANS.md | self-contained | all decided by the agent | milestones | none |
| Devin | until green | — | plan | confidence | — | — | 2× merges (vendor) |

### Copy

- BMAD's look-it-up-before-asking order (F11). It is the owner's rule, and Ambig-SWE (F17) shows asking what the code answers is the typical failure.
- Spec Kit's question shape (F6): a recommended answer, one line on why it matters, and the answer written back into the field it settles.
- The F7 regression test, with deferrable items listed explicitly.
- BMAD's PR-count split test (F12), so zi-start's "~5 criteria" rule (F2) does not split one goal across its layers.
- EARS IF/THEN (F16), since unwanted behaviour (wrong chain, non-owner buyer) is where wallets and marketplaces break.

### Do not copy

- Spec Kit's "industry default" guesses (F10): for a wallet or B2B marketplace, authentication and data retention are security decisions, filed quietly as assumptions. Only a verified code fact may fill a field.
- Hard question caps. Spec Kit needs a "Deferred" list because of them. Rank and batch the questions instead, and let the check fail while a decision is open.
- Codex's autonomous resolution (F21). It moves decisions away from the owner.
- An LLM-only checklist (F5), where the author grades itself.

Second-order effects: too many questions lead to rubber-stamping, so track the recommendation-accept rate (U6).

### Proposals

Form (extends `kit/templates/goal.md`). Every field has a value and exactly one tag: verified (a path and line, or a factory command), decided (by a named human, with a date) or open (with the question).

| Field | Content and source |
|---|---|
| Goal | |
| Change type | existing enum |
| Contract shape | names, types, nullability, error shape; from the card's `contracts`/`invariants` |
| Data source | stored / computed / missing, and where |
| Consumers | inside the repo: `factory impact --json`; outside it: `consumers.json` |
| Security & privacy | one decision per card `risk` tag hit |
| Compatibility | additive / breaking |
| Acceptance criteria | |
| Out of scope | |
| Open questions | |

Order:
1. Restate the request and run the split test.
2. Map it to sections and files.
3. Run `factory impact`, which fills Contract shape, Data source, Consumers and Compatibility as verified. Exit 3 or 4 (partial or unknown) becomes an open item for the human to confirm, never a guess.
4. Ask only decisions, ≤4 per call (F20), ranked scope > security > compatibility > UX, each with a recommendation.
5. Play back the filled form; the human approves.

"Clear enough" (a script, like validate-docs):
- No open tag is left, and every field has exactly one tag.
- Every verified citation resolves.
- Consumers equal impact's list plus consumers.json, minus anything named in Out of scope.
- An outside consumer, or a removed or renamed contract field, means Compatibility is `breaking` or decided.
- Every risk tag hit has a decided Security row.
- No unquantified adjective from a blocklist (fast, robust, secure).
- At most 7 ACs, and one PR.

Acceptance criteria:
- Form: `AC<n>: [WHILE s,] WHEN t | IF bad-t, THEN the <contract-id> SHALL <response with exact values>`, plus one Given/When/Then example with literal data.
- At least one IF/THEN per risk tag.
- The subject is a contract or section id, so the map can trace it.
- Each AC becomes one spec done-criterion `file::test` (F4).

### Testing intake

Dataset: merged PRs from public wallets (MetaMask extension, Rabby) and marketplaces (Medusa, Saleor). Reduce each linked issue to a one-line vague request, as Ambig-SWE does; the PR's diff and tests are the expected goal. Label each gap as code fact or human decision; a simulated user holds the answers.

Metrics:
- Questions whose answer was a code fact (target ≈0).
- Decision recall (≥0.9).
- In-repo consumer recall against the PR's callers (1.0).
- Breaking/additive accuracy.
- Share of ACs matched by a test in the real PR.
- Questions per goal and recommendation-accept rate.
- Split-test agreement with labels.

Run this as an intake role in kit/eval, with the first three as hard metrics.

## Sources

- `kit/skills/zi-start/SKILL.md`, `kit/templates/goal.md`, `kit/templates/spec.md`, `docs/KIT-SPEC.md`
- https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/specify.md
- https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/clarify.md
- https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/tests/test_clarify_stage_gate.py
- https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/spec-driven.md
- https://github.com/github/spec-kit/blob/9592773b96e0041d2425665552f8d0fa5fbdc0fe/templates/commands/plan.md
- https://github.com/bmad-code-org/BMAD-METHOD/blob/466d3822ba28eeff215d08a52500b2aa4df06cf3/skills/method/bmad-build/step-02-plan.md
- https://github.com/bmad-code-org/BMAD-METHOD/blob/466d3822ba28eeff215d08a52500b2aa4df06cf3/skills/method/bmad-build/workflow.md
- https://github.com/bmad-code-org/BMAD-METHOD/blob/466d3822ba28eeff215d08a52500b2aa4df06cf3/skills/method/bmad-agent-pm/SKILL.md
- https://kiro.dev/docs/specs/feature-specs/requirements-first/
- https://kiro.dev/docs/specs/best-practices/
- https://doi.org/10.1109/RE.2009.9
- https://arxiv.org/abs/2502.13069v3
- https://cognition.com/blog/devin-2-1
- https://code.claude.com/docs/en/best-practices.md
- https://code.claude.com/docs/en/agent-sdk/user-input
- https://developers.openai.com/cookbook/articles/codex_exec_plans
- https://cursor.com/blog/plan-mode
- https://tessl.io/registry/tessl-labs/spec-driven-development/files/docs/index.md
