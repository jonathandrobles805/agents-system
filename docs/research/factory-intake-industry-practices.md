# Research: how established engineering processes turn vague ideas into agreed goals before building

- Question: How do established industry and open-source processes (design docs, Shape Up, Example Mapping, Working Backwards, JTBD, RFC/PEP/KEP/EIP, API compatibility rules) turn a vague idea into an agreed goal: what they ask and in what order, what they produce, how they decide it is clear enough, how they separate facts from decisions, how they handle a proposal that is too big, and what evidence shows it works?
- Slug: factory-intake-industry-practices
- Date: 2026-12-16
- Commit: 31ff133
- Requested by: owner (factory Step 1 Intake, research for `docs/plans/factory-intake-plan.md`)

## Method

A researcher read the process documentation, templates, standards and papers listed under Sources on 2026-12-16, after reading this repository's `kit/templates/goal.md`, `kit/skills/zi-start/SKILL.md` and `docs/KIT-SPEC.md` §5.2, so the proposals build on them. Findings about this repository were re-checked against its files when this record was written.

## Findings

### Starting point in this repository

- F1. The goal template already has a size field with S, M and L. [verified: kit/templates/goal.md:9-9] `- Size: {{S|M|L}}`
- F2. The goal template already has a `## Not in this goal` section. [verified: kit/templates/goal.md:32-32] `## Not in this goal`
- F3. The goal template already asks who benefits and how they will notice. [verified: kit/templates/goal.md:23-23] `user or system that benefits, and how they will notice`
- F4. `/zi-start` already ends with an "exactly?" check of the done and not-done lists. [verified: kit/skills/zi-start/SKILL.md:23-23] `Is this the end goal, exactly?`

### Goals, non-goals and size

- F5. Google design docs: non-goals are things that could reasonably be goals but are deliberately excluded, "not negated goals like 'The system shouldn't crash'". The order is context, goals and non-goals, design, alternatives, then security, privacy and observability; a doc may be skipped when the solution is unambiguous. [docs: https://www.industrialempathy.com/posts/design-docs-at-google/ @ 2026-12-16]
- F6. KEP template: "Listing non-goals helps to focus discussion and make progress"; Goals must say "How will we know that this has succeeded?"; a KEP also carries a test plan and graduation criteria. [docs: https://go-mod-viewer.appspot.com/sigs.k8s.io/kueue@v0.6.2/keps/NNNN-template/README.md @ v0.6.2]
- F7. Shape Up sets size before the solution, as a budget: the pitch is Problem, Appetite ("how much time we want to spend and how that constrains the solution"), Solution, Rabbit holes, No-gos. [docs: https://basecamp.com/shapeup/1.5-chapter-06 @ 2026-12-16]
- F8. PEP 1: "a single PEP contain a single key proposal", and editors may reject ones "too unfocused or too broad". [docs: https://peps.python.org/pep-0001/ @ 2026-12-16]
- F9. Example Mapping gives an explicit, countable readiness signal: yellow story, blue rules, green examples, red questions; ~25 minutes per story; "a table covered in blue (rule) cards tells us that this story is big and complicated"; many red cards means not ready; split slices go on new yellow cards; readiness is a thumb-vote. [docs: https://cucumber.io/blog/example-mapping-introduction @ 2026-12-16]

### Compatibility and security

- F10. Google AIP-180 defines source, wire and semantic compatibility and forbids, within a major version: removing or renaming components, changing a field's type, changing defaults, adding required fields, changing a value's format. [docs: https://google.aip.dev/180 @ 2026-12-16]
- F11. Stripe lists what is backward-compatible (new resources, new optional params, new response properties, property order, opaque ID length/format, new event types) and ships breaking changes only in twice-yearly majors. [docs: https://docs.stripe.com/api-versions @ 2026-12-16]
- F12. Stripe describes a "lightweight API review process" and "almost a hundred backwards-incompatible upgrades" in six years. [docs: https://stripe.com/ae/blog/api-versioning @ 2026-12-16]
- F13. EIP-1: Security Considerations is required, and submissions missing it "will be rejected"; Backwards Compatibility "must be included if backward incompatibilities exist"; the idea is vetted on a forum first; editors do not judge merit. [docs: https://eips.ethereum.org/EIPS/eip-1 @ 2026-12-16]
- F14. MetaMask Snaps SIPs use the stages Draft → Review → Implementation → Final. [docs: https://metamask.github.io/SIPs/SIPS/sip-1 @ 2026-12-16]

### Decide now, decide later

- F15. Rust RFCs' Unresolved questions separate what to resolve before merge, during implementation, or leave out of scope. [docs: https://raw.githubusercontent.com/rust-lang/rfcs/master/0000-template.md @ 2026-12-16]
- F16. PEP 1 keeps Open Issues and Rejected Ideas; final authority is the Steering Council or a PEP-Delegate. [docs: https://peps.python.org/pep-0001/ @ 2026-12-16]

### Other processes

- F17. Working Backwards asks for a press release, then an FAQ, then the customer experience, then the user manual; the FAQ holds the hard questions and leaders decide; the evidence is anecdotal. [docs: https://www.allthingsdistributed.com/2006/11/working_backwards.html @ 2026-12-16]
- F18. Jobs to be done asks for the job and its circumstance and separates observed behaviour from stated wants; its evidence is an anecdote. [docs: https://www.library.hbs.edu/working-knowledge/clay-christensens-milkshake-marketing @ 2026-12-16]

### Measured evidence

- F19. Ambig-SWE: underspecified SWE-bench Verified issues (500 tasks) with a simulated user holding the full issue; interaction raised resolve rates by up to 74% over non-interactive; Claude Sonnet 4 recovered ~89% of full-spec performance and detected underspecification at 0.89 accuracy only with strong prompting. [docs: https://arxiv.org/html/2502.13069v3 @ v3]
- F20. Specification by Example rests on ~50 case studies, anecdotes only. [docs: https://www.infoq.com/articles/specification-by-example-book @ 2026-12-16]
- F21. KEP's Production Readiness Review deferred measuring itself. [docs: https://www.kubernetes.dev/resources/keps/1194/ @ 2026-12-16]

### Conclusions

- F22. Every mature process has a "not doing" list and treats it as a goal-shaping tool, not a footnote. [inferred: from F5,F6,F7,F15,F16]
- F23. Compatibility is decided by a rule list, not by judgement; only accepting a break and how to version it is a decision. [inferred: from F10,F11,F13]
- F24. Measured evidence exists for agents, not for the human processes. [inferred: from F17,F18,F19,F20,F21]

## What I could not verify

- U1. Whether Amazon's PR/FAQ has any measured outcome [unknown] Resolve by: reading Bryar & Carr, *Working Backwards* (2021), the chapter on PR/FAQ.
- U2. MetaMask MIP process and template contents (only SIP stages verified, F14) [unknown] Resolve by: reading PROCESS-GUIDE.md and MIP-Template.md in github.com/MetaMask/metamask-improvement-proposals.
- U3. Current upstream KEP template text (a Kueue copy was read, F6) [unknown] Resolve by: reading kubernetes/enhancements `keps/NNNN-kep-template/README.md`.
- U4. Whether `factory impact` can be queried by area name rather than file path [unknown] Resolve by: `factory impact --help` and the README's Part 3.
- U5. Whether the simulated owner leaks facts [unknown] Resolve by: auditing 20 transcripts.

## Confidence

High for F1 to F4: this repository's files. Medium for F5 to F21: official process documentation and templates, mostly unmeasured (F24), with the KEP text read from a downstream copy (U3). Medium for F22 to F24: conclusions drawn from them.

## Recommendation

Keep `goal.md` and add short, typed fields rather than narrative: non-goals that could reasonably be goals (F5), size as a budget asked first (F1, F7), red-card counting as the stop rule (F9), compatibility from a rule table (F10, F11), a mandatory security section (F13), and a decide-now or decide-later split for open questions (F15). Do not copy long narratives, vote gates or JTBD interviews.

### Systems compared

| System | Asks, in order | Artifact | "Clear enough" | Facts vs decisions | Too big | Evidence |
|---|---|---|---|---|---|---|
| Working Backwards (F17) | press release → FAQ → experience → manual | PR/FAQ | "clear and to the point"; review | FAQ = hard questions; leaders decide | Narrow the release | Anecdotal |
| Google design doc (F5) | context → goals/non-goals → design → alternatives → security/privacy/observability | doc | Review; skip if solution unambiguous | Context = facts; alternatives = decisions | Not specified | None |
| Shape Up (F7) | problem → appetite → solution → rabbit holes → no-gos | pitch | Betting table | Rabbit holes = risks found; appetite = decision | Appetite caps scope | Anecdotal |
| Example Mapping / SbE (F9, F20) | story → rules → examples → questions | cards, later Gherkin | Few red, 25 min, vote | Red = unknown; rule = decision | Many blue → slice | Case studies |
| JTBD (F18) | job, circumstance | job statement | Not defined | Observed behaviour vs stated wants | n/a | Anecdote |
| RFC / PEP / KEP (F6, F8, F15, F16) | summary → motivation → goals/non-goals → design → drawbacks → alternatives → unresolved; KEP: test plan, graduation criteria | doc + status | Status change by approvers | Unresolved split by deadline | One idea per PEP | None |
| AIP-180 / Stripe / EIP (F10 to F13) | change → compatibility class → security → tests | change entry, version | Rule list passes | Compatibility is a fact from rules | Breaking → next major | Stripe: ~100 upgrades |

### Copy

1. Non-goals that could reasonably be goals (F5): add the rule to `## Not in this goal` (F2), not a new section.
2. Size as a budget, asked first (F7), as the existing `Size: S|M|L` (F1); otherwise the agent fills every field of a request that should be split.
3. Red-card counting (F9): the machine form of zi-start's "write without inventing" stop rule.
4. Compatibility as a rule table (F10, F11): breaking vs additive is a fact from the contract diff; only "accept a break, and how to version it" goes to the human.
5. A mandatory security section (F13); "none" carries a reason.
6. Decide-now vs decide-later (F15): spec Open questions stay empty (rule 6), but a question that cannot change the contract may be deferred to implementation.

### Do not copy

- Long narratives (PR/FAQ, full RFCs): an agent fills prose by inventing. Keep fields short and typed.
- Vote gates (F9): one owner; the gate stays the `goal/<slug>` merge.
- JTBD interviews (F18): too slow for a request already made; keep "who notices, and how" (already in `goal.md`, F3).
- Failure mode: rule lists miss semantic breaks (a new enum value, a changed meaning); semantic compatibility stays a human-confirmed line.

### Proposals

Fields (extend `goal.md`, keep its sections): Goal; Change type (= Work type); Size/appetite; Data source per field (`stored: table.column` | `computed: from …` | `missing`); Contract (name, type, format, nullable, example value); Consumers (`in-repo: path` from `factory impact`, `external: name|unknown`); Security & privacy (PII, keys, signing, money, or `none — reason`); Compatibility (`additive|breaking`, AIP/Stripe rule ID); Acceptance criteria; Out of scope; Decisions (question → owner's answer); Unknowns resolved (claim → a verified path and line).

Order: (1) restate, ask appetite; (2) look up facts without asking: `factory impact` on the named area's files, cards' risk tags, schema and routes for data source and consumers; (3) draft Contract and Compatibility from code; (4) ask remaining decisions one at a time; (5) zi-start's "exactly?" check (F4).

Clear-enough check (extend `validate-docs` for `goal`):
- no placeholder; every Contract row has name, type, nullable, example;
- every Data source is `stored`/`computed` with a citation, or `missing` plus a matching Decision;
- every in-repo consumer cites `factory impact` output; external consumers are not `unknown` when Compatibility = breaking;
- Compatibility names a rule; `breaking` requires a Decision line;
- Security is non-empty; `high` risk when tags contain auth, payment, signing, keys, PII;
- 1–5 acceptance criteria (zi-start's split threshold), each matching `Given … when … then …` with a literal value in `then`;
- no hedge words outside unknown items; Out of scope has ≥1 item;
- every human question is under Decisions; one answerable from code is a violation.

Acceptance criteria → tests: one rule per criterion with a concrete example: `Given an order with 2 items, when GET /orders/42/history, then 200 and a list of 2 entries with fields id, at (ISO-8601), status`. Each becomes a spec D-row and test name; routes also get rule 11's malformed-request criterion.

### Testing intake

- Dataset (after Ambig-SWE, F19): merged PRs from public repos (a wallet extension, an open-source marketplace, an API SDK); linked issue + diff = full spec; issue rewritten as a one-line vague request; a simulated owner holds the issue and answers only decisions ("I don't have that information" otherwise). 50–100 items, plus 10 too-big and 10 already-clear.
- Metrics: field accuracy vs the PR (contract names/types, compatibility class, consumer recall vs files touched); questions per goal and share answerable from code (target 0); split rate on too-big, zero-question rate on clear; criteria that become passing tests on the real PR; clear-enough false-pass rate (a judge finds an invented field).

## Sources

- `kit/templates/goal.md`, `kit/skills/zi-start/SKILL.md`, `docs/KIT-SPEC.md`
- https://www.industrialempathy.com/posts/design-docs-at-google/
- https://go-mod-viewer.appspot.com/sigs.k8s.io/kueue@v0.6.2/keps/NNNN-template/README.md
- https://basecamp.com/shapeup/1.5-chapter-06
- https://peps.python.org/pep-0001/
- https://cucumber.io/blog/example-mapping-introduction
- https://google.aip.dev/180
- https://docs.stripe.com/api-versions
- https://stripe.com/ae/blog/api-versioning
- https://eips.ethereum.org/EIPS/eip-1
- https://metamask.github.io/SIPs/SIPS/sip-1
- https://raw.githubusercontent.com/rust-lang/rfcs/master/0000-template.md
- https://www.allthingsdistributed.com/2006/11/working_backwards.html
- https://www.library.hbs.edu/working-knowledge/clay-christensens-milkshake-marketing
- https://arxiv.org/html/2502.13069v3
- https://www.infoq.com/articles/specification-by-example-book
- https://www.kubernetes.dev/resources/keps/1194/
