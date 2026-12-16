# Research: which requirements standards give machine-checkable rules for a clear goal and testable acceptance criteria

- Question: What do requirements standards and requirement-quality tools (ISO/IEC/IEEE 29148, INCOSE GtWR, EARS, Smella, Paska, NASA ARM, Volere, INVEST and Definition of Ready) say makes a requirement clear and testable, which of their rules a script can check, and how well do such checks perform?
- Slug: factory-intake-requirements-standards
- Date: 2026-12-16
- Commit: 31ff133
- Requested by: owner (factory Step 1 Intake, research for `docs/plans/factory-intake-plan.md`)

## Method

A researcher read the standards summaries, papers and tool repositories listed under Sources on 2026-12-16, after reading this repository's `kit/templates/goal.md`, `kit/skills/zi-start/SKILL.md` and `docs/KIT-SPEC.md` §5.2, so the proposals build on the checks the kit already runs. Findings about this repository were re-checked against its files when this record was written.

## Findings

### Starting point in this repository

- F1. validate-docs already rejects hedge words in Findings and Impact. [verified: docs/KIT-SPEC.md:193-193] `Hedge words`
- F2. validate-docs already requires a test name for each spec done-criterion. [verified: docs/KIT-SPEC.md:194-194] `each done-criterion has a test name`
- F3. validate-docs already requires a criterion for unparseable input when a spec declares a route. [verified: docs/KIT-SPEC.md:199-199] `carries a done-criterion covering a request it cannot parse`
- F4. validate-docs already rejects unfilled template placeholders. [verified: docs/KIT-SPEC.md:200-200] `No template placeholder left unfilled`
- F5. A goal file's text has no language check today: the goal validator checks only work type, risk and size. [verified: kit/scripts/validate_docs.js:724-740] `const size = get("size");`

### Standards and tools

- F6. INCOSE GtWR v4 turns the ISO 29148 characteristics into 42 rules, many with word lists. The characteristics are C1–C9: necessary, appropriate, unambiguous, complete, singular, feasible, verifiable, correct, conforming. Rules a script can check: R2 active voice; R6 units; R7 vague terms ("some, several, about, relevant, sufficient, appropriate, efficient, flexible…"); R8 escape clauses ("where possible, if necessary, as required"); R9 open-ended clauses ("including but not limited to, etc."); R10 filler infinitives ("to be able to, to allow"); R16 "not"; R19 combinators ("and, or, unless"); R24 pronouns; R26 absolutes ("100%, all, always, never"); R33 value ranges; R34 measurable performance; R35 temporal words ("eventually, until"); R40 decimal format. [docs: https://www.incose.org/docs/default-source/working-groups/requirements-wg/guidetowritingrequirements/incose_rwg_gtwr_v4_summary_sheet.pdf @ 2026-12-16]
- F7. The clause text of ISO/IEC/IEEE 29148:2018 was not readable; the public sample shows only the contents (§5.2.5–5.2.7). [docs: https://cdn.standards.iteh.ai/samples/72089/62bb2ea1ef8b4f33a80d984f826267c1/ISO-IEC-IEEE-29148-2018.pdf @ 2026-12-16]
- F8. EARS patterns: ubiquitous `The <system> shall <response>`; event `When <trigger>, …`; state `While <state>, …`; optional `Where <feature>, …`; unwanted `If <trigger>, then …`; combined `While …, when …`. Rolls-Royce rewrote 36 CS-E 50 requirements as 47 and average length fell from 36.9 to 25.6 words. Complexity, omission and untestability disappeared, while ambiguity and vagueness were reduced. There was no control group. [docs: https://ccy05327.github.io/SDD/08-PDF/Easy%20Approach%20to%20Requirements%20Syntax%20(EARS).pdf @ 2009]
- F9. EARS limits: more than about 3 preconditions is unwieldy, and it fits NFRs poorly. [docs: https://en.wikipedia.org/wiki/Easy_Approach_to_Requirements_Syntax @ 2026-12-16]
- F10. Smella (Femmer et al.) found word lists noisy. It detected 8 smells by dictionary or POS tagging: subjective language, ambiguous adjectives and adverbs, loopholes, open-ended terms, superlatives, comparatives, negatives and vague pronouns. Precision was 0.48 overall and 0.59 per smell; per smell it ranged from 0.96 for subjective language to 0.26 for vague pronouns. Recall was 0.87. Practitioners rated 65% of findings relevant. Most defects found by manual review were missed. [docs: https://ar5iv.labs.arxiv.org/html/1611.08847 @ 2026-12-16]
- F11. Paska shows that structural checks work better than word lists alone. It parses each requirement into Rimay segments (scope, condition, response with actor, modal and verb). It flags 9 smells: non-atomic, incomplete, condition after response, "or" between conditions, not a requirement, condition missing actor or verb, response missing actor, modal or verb, passive voice, and vague verbs ("process, perform, get"). On 1,321 held-out financial-domain requirements it reached P 0.89 / R 0.89. It suggests a pattern and never rewrites. [docs: https://arxiv.org/html/2305.07097v2 @ v2]
- F12. Paska's code is GPLv3, Java 8 plus Python allennlp. [docs: https://github.com/SNTSVV/Paska @ 2026-12-16]
- F13. NASA ARM (Wilson, 1997) lists weak phrases ("adequate, as applicable, easy, be able to, effective, if practical, normal, provide for, timely, tbd") and option words ("can, may, optionally"). [docs: https://www.csc.kth.se/utbildning/kth/kurser/DD1363/NASARequirements.html @ 1997]
- F14. Volere says every requirement needs a fit criterion: a measure that tests whether a solution meets it. If none can be written, Volere takes that as a sign that the requirement is ambiguous or poorly understood. Example: "<1 second for 90 percent of the interrogations." [docs: https://www.cs.uic.edu/~i440/VolereTemplate.pdf @ 2026-12-16]
- F15. INVEST: Small means "at most a few person-weeks"; Testable means you understand the story well enough to write a test for it. Neither is mechanical. [docs: https://xp123.com/?p=67 @ 2026-12-16]
- F16. A Definition of Ready is not in the Scrum Guide, and Scrum.org warns that a DoR used as a contract becomes a phase gate. [docs: https://www.scrum.org/resources/blog/why-isnt-definition-ready-described-scrum-guide @ 2026-12-16]

### Conclusions

- F17. None of these systems separates facts from decisions (INCOSE has only the R4 glossary; Volere records rationale and originator); the code map makes that separation the factory's addition. [inferred: from F6,F8,F10,F11,F14,F15,F16]
- F18. Word lists alone, at about 0.5 precision, would make about half of blocking flags wrong, while structural checks reach 0.89; so structure rules can block and word-list hits only warn. [inferred: from F10,F11]

## What I could not verify

- U1. The text of ISO 29148 §5.2.5–5.2.7 [unknown] Resolve by: getting the standard and comparing it with the P5 lists.
- U2. Whether Smella's dictionaries are available [unknown] Resolve by: contacting the authors or Qualicen.
- U3. The P5 false-positive rate on short ACs written by developers [unknown] Resolve by: the precision study under Testing intake.
- U4. Whether Paska can be reused under GPLv3 [unknown] Resolve by: reimplementing its 9 checks in Node (decision 0007).

## Confidence

High for F1 to F5: this repository's files. Medium for F6 to F16: standards summaries and papers, with ISO 29148's clause text unread (F7), EARS measured on one set of 36 requirements with no control (F8), and only Smella and Paska measured. Medium for F17 and F18: conclusions drawn from them.

## Recommendation

Use EARS as the acceptance-criteria grammar with the unwanted-behaviour pattern required (F8), Paska-style structure checks as blocking errors (F11, F18), INCOSE R6, R33 and R40 for units and amounts (F6), and the Volere fit criterion for comparatives (F14); make vague-word lists warnings only (F10, F18). Add these as goal-file rules in validate-docs, which today checks no goal text (F5).

### Systems compared

| System | Produces | "Clear enough" | Facts vs decisions | Too big | Evidence |
|---|---|---|---|---|---|
| ISO/INCOSE | Rules for each statement and for the set | Rules met (reviewer) | No (R4 glossary only) | Singular, one thought | No measurements |
| EARS | One pattern per sentence | Pattern matches | No | >3 preconditions | n=36 |
| Smella | Warnings | Human triage | No | No | P 0.48–0.59 |
| Paska | Smell plus suggested pattern | No smell found | No | Non-atomic | P/R 0.89 |
| Volere | Card with fit criterion | Measurable | Rationale and originator recorded | No | No measurements |
| INVEST/DoR | Checklist | Team agreement | No | "Small" | No measurements |

### Copy

- EARS keywords as the AC grammar (F8), mapped to Given/When/Then, with the unwanted-behaviour pattern (`If…then`) required. Wallets fail there: insufficient balance, a reused nonce, a reorg, a duplicate webhook.
- Paska-style segment checks (F11): actor, modal, one action, condition order. They score best and suit short sentences.
- INCOSE R6, R33 and R40 (F6). A token amount without its asset and decimals is ambiguous (ETH vs wei), and so is a marketplace currency without one.
- The Volere fit criterion (F14). "Make login faster" passes only with a baseline, a target, a percentile and a command that measures it.

### Do not copy

- Word lists as blocking errors (F10). At ~0.5 precision, about half the flags would be wrong. Make them warnings that must be fixed or acknowledged.
- All 42 INCOSE rules (F6). Many need a judge (R3, R29, R31), and kit rule 5 already covers hedge words (F1).
- DoR as a contract (F16); `zi-start` Step 2 is the gate.
- R31 "solution-free" on Contract shape. Exact names there are intended design decisions.

Failure mode (Goodhart's law): ACs that pass the regexes but say nothing ("shall return the configured response"). Defence: P3 (names resolve) plus a judge rubric item.

### Proposals

Template additions:
- `## Acceptance criteria`: `AC<n>. While/When/If <condition>, the <named subject> shall <one verb> <object> [<value> <unit>]`
- `## Glossary`: each term mapped to a code-map card or symbol, or marked `new`
- `## Facts looked up`: each tagged as verified, with a path and line
- `## Decisions`: the human's answers

Question order. Facts are looked up first, so the human sees only the decisions that remain:
1. Goal
2. Change type
3. Data source (code map)
4. Contract shape (existing names come from the code map; new names are a decision)
5. Consumers (`factory impact`; consumers outside the repo are a decision)
6. Compatibility
7. Security and privacy
8. ACs
9. Out of scope

"Clear enough" rules in `validate_docs` for goals (E = error, W = warning):
- P1 (E): each AC matches one EARS pattern and has exactly one `shall`.
- P2 (E): no `and`/`or` joins two verbs after `shall`, and no condition comes after the response.
- P3 (E): the subject and each backticked name resolve in the code map or the glossary. A pronoun subject is an error.
- P4 (E): no `TBD`, `?`, `etc.` or unfilled template placeholder (double braces).
- P5 (W): no words from the merged vague list (INCOSE R7–R10, ARM, Paska's verbs). Each hit is fixed or marked `[accepted: reason]`.
- P6 (E): a comparative or superlative needs a baseline, a target with a unit, and a measuring command.
- P7 (E): every number has a unit. Amounts name the asset and the decimals.
- P8 (E): each `When` AC on external input has an `If…then` sibling. This generalises rule 11 (F3).
- P9 (E): a breaking change lists its consumers and has a decision line.
- P10 (E): more than 5 ACs, or `factory impact` above size M, means the request must be split.

Routing: P3 failures are facts, so the agent looks them up. P5, P6 and P9 failures are decisions, so they go to the human with a proposed value.

Deriving the test: AC<n> becomes D<n>. `While/When` is the arrange and act steps, and `shall <verb> <object> <value>` is one `expect`. That gives rule 6 (F2) its `file::name`.

### Testing intake

- Checker: plant one smell per copy into about 50 clean ACs. Measure recall per rule (target ≥0.9 for E rules). Measure precision on about 200 hand-labelled real ACs (target ≥0.9 for E rules).
- Intake: use about 30 vague one-line requests from public wallet and marketplace repos. Each comes from an issue that was closed by a merged PR with tests, and the expected goal is written from that PR. Metrics: share of expected ACs covered; questions the code could have answered (target 0); decisions made without asking (target 0); share of ACs the tester turns into a red test without asking.

## Sources

- `docs/KIT-SPEC.md`, `kit/scripts/validate_docs.js`, `kit/templates/goal.md`, `kit/skills/zi-start/SKILL.md`
- https://www.incose.org/docs/default-source/working-groups/requirements-wg/guidetowritingrequirements/incose_rwg_gtwr_v4_summary_sheet.pdf
- https://cdn.standards.iteh.ai/samples/72089/62bb2ea1ef8b4f33a80d984f826267c1/ISO-IEC-IEEE-29148-2018.pdf
- https://ccy05327.github.io/SDD/08-PDF/Easy%20Approach%20to%20Requirements%20Syntax%20(EARS).pdf
- https://en.wikipedia.org/wiki/Easy_Approach_to_Requirements_Syntax
- https://ar5iv.labs.arxiv.org/html/1611.08847
- https://arxiv.org/html/2305.07097v2
- https://github.com/SNTSVV/Paska
- https://www.csc.kth.se/utbildning/kth/kurser/DD1363/NASARequirements.html
- https://www.cs.uic.edu/~i440/VolereTemplate.pdf
- https://xp123.com/?p=67
- https://www.scrum.org/resources/blog/why-isnt-definition-ready-described-scrum-guide
