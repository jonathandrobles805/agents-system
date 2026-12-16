# Research: what studies of LLMs and agents clarifying ambiguous requests say intake should do

- Question: How well do LLMs and coding agents detect that a request is ambiguous and ask about it, which methods (self-report, sampled disagreement, test-based questions, exploring the code first, question budgets) measurably work, what does asking cost, and what should factory Step 1 Intake take from them?
- Slug: factory-intake-llm-clarification
- Date: 2026-12-16
- Commit: 31ff133
- Requested by: owner (factory Step 1 Intake, research for `docs/plans/factory-intake-plan.md`)

## Method

A researcher read the papers and benchmark documentation listed under Sources on 2026-12-16, after reading this repository's `kit/skills/zi-start/SKILL.md`, `kit/templates/goal.md`, `kit/templates/spec.md` and `docs/KIT-SPEC.md` spec rule 6, so the proposals build on them. Findings about this repository were re-checked against its files when this record was written.

## Findings

### Starting point in this repository

- F1. `/zi-start` asks one question at a time, only what is still unclear. [verified: kit/skills/zi-start/SKILL.md:11-11] `ask, one question at a time, only what is still unclear`
- F2. `/zi-start` splits a goal at more than about 5 done-criteria. [verified: kit/skills/zi-start/SKILL.md:18-18] `more than ~5 done-criteria`
- F3. KIT-SPEC rule 6 requires a test name for each spec done-criterion. [verified: docs/KIT-SPEC.md:194-194] `each done-criterion has a test name`

### Detecting ambiguity

- F4. Self-report misses ambiguity: on CLAMBER (about 12K queries), the best model averaged about 54% accuracy (52.8 F1) at spotting ambiguity, and 82% of its errors on contradictions were missed ambiguities. [docs: https://arxiv.org/html/2405.12063v2 @ v2]
- F5. Sampled disagreement catches more: on AmbigQA, agreement across samples gave AUROC 0.821, against 0.731 for likelihood. [docs: https://ar5iv.labs.arxiv.org/html/2305.14613 @ 2026-12-16]
- F6. ClarifyGPT samples several solutions and runs them on generated inputs. It asks only when the outputs differ, writing questions from why the solutions differ (2.85 per problem). It flagged 33% of MBPP (140 of 427). GPT-4's average pass@1 went from 68.02 to 75.75 with simulated answers, and MBPP went from 70.96 to 80.80 with real humans. No cost was reported. [docs: https://ar5iv.labs.arxiv.org/html/2310.10996 @ 2026-12-16]
- F7. TiCoder asks with tests: each question proposes one test, whether f(x) returns y, answered yes or no. Each answer prunes candidate programs, and the approved tests become the unit tests. Pass@1 rose 45.97 points absolute within 5 interactions, but against an idealized user proxy, not real users. In a study with 15 programmers, users judged code correctly more often and reported lower cognitive load. [docs: https://arxiv.org/abs/2404.10100 @ 2026-12-16]

### Asking too little, asking too much

- F8. Agents rarely ask unprompted, and agents built to ask over-ask. On HumanEvalComm, base models asked in only 4.8% to 37.9% of perturbed problems, and ChatGPT's pass@1 fell from 65.58% to 31.34%. The asking agent Okanagan asks in 73% to 83% of problems, but it falls below plain ChatGPT on clear ones. [docs: https://arxiv.org/html/2406.00215v2 @ v2]
- F9. Ambig-SWE (ICLR 2026) used underspecified SWE-bench Verified issues, with a proxy user holding the full issue and at most 3 user turns. Interaction recovered up to about 89% of fully-specified performance (Sonnet 4; Llama 3.1 70B 54%). Models "almost never" asked unprompted. Detection accuracy depended on the prompt (Sonnet 4: 0.74 neutral, 0.89 strong), and Qwen 3 Coder missed every underspecified issue. The best agents explored the code, then asked about behavior. Questions the codebase could answer added little. [docs: https://arxiv.org/html/2502.13069v3 @ v3]
- F10. Asking has a cost: on AmbigQA with GPT-5.4, always asking cut wrong assumptions from 0.81 to 0.28, but repeated and irrelevant questions dropped the clean-interaction rate from 31.84% to 24.61%; a tuned policy reached 39.49%. [docs: https://arxiv.org/pdf/2611.18905 @ 2026-12-16]
- F11. Intent-Sim simulates 10 user answers and measures their entropy. Asking on 30% of examples captured 49% of the gain from clarifying everything, and under half of the examples benefit at all. [docs: https://ar5iv.labs.arxiv.org/html/2311.09469 @ 2026-12-16]

### How often real requests are underspecified

- F12. In SWE-bench, 38.3% of 1,699 issues were flagged underspecified (labels 0–3, 3 annotators, highest label kept), and only 500 survived as Verified. [docs: https://openai.com/index/introducing-swe-bench-verified/ @ 2026-12-16]
- F13. ClariQ labels how much clarification a request needs on a 1–4 scale. [docs: https://ar5iv.arxiv.org/html/2009.11352 @ 2026-12-16]

### Conclusions

- F14. Prompt-only detection swings with wording, while disagreement between samples is a better detector than self-report. [inferred: from F4,F5,F6,F9]
- F15. Looking facts up in the code before asking is what the owner's rule states and what Ambig-SWE measures; questions the code could answer add little. [inferred: from F9]
- F16. Intake needs a question budget and a measured over-asking rate, because both never asking and always asking lose. [inferred: from F8,F10,F11]

## What I could not verify

- U1. Whether K drafts disagree on substance or only on wording [unknown] Resolve by: precision against gold unknowns on 50 items of set (a).
- U2. Token cost of the disagreement pass compared with the rework a wrong goal causes [unknown] Resolve by: OTel tokens per intake (decision 0010) against rework per lane.
- U3. Whether synthetic summaries behave like real vague requests (the Ambig-SWE authors call theirs more aggressive) [unknown] Resolve by: comparing detection on sets (a) and (b).
- U4. Whether humans rubber-stamp defaults [unknown] Resolve by: planting wrong defaults in 10% of options during the field test.
- U5. Full definitions of SWE-bench labels 1–3 [unknown] Resolve by: reading the rubric PDF linked from the OpenAI post.

## Confidence

High for F1 to F3: this repository's files. Medium for F4 to F13: peer-reviewed or preprint papers with measured results, but on question-answering and single-function benchmarks or proxy users rather than real repository intake (U3). Medium for F14 to F16: conclusions drawn from them.

## Recommendation

Look facts up before asking (F15), find unknowns by comparing several drafts of the goal form rather than asking the model whether it is clear (F14), ask with concrete examples and the alternatives shown (F7), and keep a question budget with over-asking measured (F16).

### Systems compared

- ClarifyGPT (F6). Asks only when outputs disagree; questions explain the disagreement. Produces a refined requirement. Clear enough means every sample gives the same output. Facts and decisions are not separated. No handling of requests that are too big. Gain: +7.7 pass@1.
- TiCoder (F7). Asks yes/no on one test at a time, chosen to split the candidates. Produces approved tests. Stops when the candidates agree or after 5 queries. Tests pin behavior, which is implicitly a decision. Gain: +46 points (proxy), plus a 15-user study.
- Ambig-SWE agents (F9). Explore the repo first, then ask about behavior, at most 3 turns. Produce a patch. Clear enough is the agent's own judgment, which depends on the prompt. The best agents look up facts and ask only about behavior. Result: up to 89% of full-spec performance recovered.
- Intent-Sim (F11). Asks one question when the entropy of simulated answers is high, within a budget for how often to ask.
- zi-start today (F1, F2). Open questions, one at a time, until nothing must be invented. Facts versus decisions is text only. Splits past ~5 criteria (no published system handles size). Nothing measured.

### Copy

1. Disagreement as the detector (F4, F5, F6). Self-report misses ambiguity. Compare goal-form drafts, not code: a repo request has no single function to sample. Cost: about K times the tokens, once per intake.
2. Ask with concrete examples, with the alternatives shown (F7). An accepted Given/When/Then is already a test seed (rule 6, F3). Never offer a lone default: a rushed human approves it.
3. Look up, then ask (F9). Ambig-SWE measures what the owner's rule states. Implementation questions put to humans go unanswered.
4. A question budget, with over-asking measured (F8, F10).

Do not copy: prose questions with no stop rule (Okanagan, F8), or prompt-only detection, which swings with wording (F9).

### Proposals

Fields: Goal, Change type, Data source, Contract shape (names, formats, nullability), Consumers (in and out of the repo), Security & privacy, Compatibility, Acceptance criteria, Out of scope. Each field carries exactly one tag: verified (a path and line, or a command), decided (by a named human, with a transcript line), or unknown.

Order:
1. No human yet. Run `factory impact` on the files the request names or matches, and read callers, schemas and routes. This fills Data source, in-repo Consumers and the current Contract.
2. Disagreement pass. Draft the form K=5 times at temperature above 0 and diff the drafts field by field. Each field where they disagree is a candidate unknown.
3. Classify each candidate. If grep, `factory impact` or reading a file can settle it, look it up and tag it verified. Otherwise it is a decision.
4. Ask the decisions. One at a time, in this order: Security, then Compatibility, then Contract, then the rest. At most 3 per round. Each question offers 2–3 options, each with an example and a stated default.
5. Approval of the whole form (zi-start Step 2).

Always a decision, never assumed:
- Wallets: key custody, signing path, amount precision and rounding, which network, irreversible actions.
- Marketplaces: tenant isolation, which party sees which data, fees, breaking a contract that partners use.

Machine-checkable "clear enough" rules:
- R1. No field is empty, and none is tagged unknown.
- R2. Each verified citation resolves at the intake commit.
- R3. Each decided field names a human and points to a transcript line.
- R4. Each criterion is written `Given … when … then …`, and its then-clause names something observable: a literal, a status code, a Contract field or an error name.
- R5. Re-running the K-draft pass on the finished form shows no disagreement, as in ClarifyGPT.
- R6. More than 5 criteria, or more than one section in the impact output, means propose a split.
- R7. Every new or changed field has a type and says whether it can be null. If Compatibility is `breaking`, external consumers are listed.

Criteria to tests: each criterion maps 1:1 to a `D<n>`, with a test name derived from it (`given_x_when_y_then_z`). R4 guarantees the tester can write the test red.

### Testing intake

Dataset:
- (a) About 200 SWE-bench Verified issues labelled 0, shortened by the Ambig-SWE method. A proxy user holds the issue, without file paths.
- (b) Issues labelled 2–3, for detection only, since they have no gold answer.
- (c) About 30 vague requests per domain on public wallet and marketplace repos, with gold forms written by an engineer.

Metrics:
- Field accuracy against gold.
- Balanced detection accuracy.
- How often intake asks about the 0-labelled issues before they are shortened (asking on a clear issue is over-asking).
- Questions per intake.
- Share of questions the code could answer (target about 0%).
- Wrong-assumption rate.
- Derivability: the share of criteria whose test fails before the gold patch and passes after it.
- Report N=3, mean ± sd.

## Sources

- `kit/skills/zi-start/SKILL.md`, `kit/templates/goal.md`, `kit/templates/spec.md`, `docs/KIT-SPEC.md`
- https://arxiv.org/html/2405.12063v2
- https://ar5iv.labs.arxiv.org/html/2305.14613
- https://ar5iv.labs.arxiv.org/html/2310.10996
- https://arxiv.org/abs/2404.10100
- https://arxiv.org/html/2406.00215v2
- https://arxiv.org/html/2502.13069v3
- https://arxiv.org/pdf/2611.18905
- https://ar5iv.labs.arxiv.org/html/2311.09469
- https://openai.com/index/introducing-swe-bench-verified/
- https://ar5iv.arxiv.org/html/2009.11352
