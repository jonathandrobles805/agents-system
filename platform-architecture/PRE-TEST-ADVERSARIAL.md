# Pre-test: does adversarial verification catch what polite verification stamps?

Written and committed BEFORE any adversarial verdicts exist. Decision rules fixed in advance. No editing after the lanes launch.

## Why this experiment exists

Run 2 (linkding) falsified the two-pass-closure hypothesis: all 8 audit failures closed with exactly two uncontested supports. The report's diagnosis: verifier leniency is systematic, not random; and verification validates what claims cite while errors live in adjacent code. The proposed fix bundle:

1. **Adversarial mission** — the verifier's job is to falsify the claim, not to judge it neutrally
2. **Wider evidence horizon** — the verifier must read beyond the cited lines: the surrounding module, callers of the function, related code paths

This pre-test measures the bundle against ground truth we already have, before burning a full scored run on it.

## Ground truth (from the run-2 audit, FINAL-SCORED-REPORT-LINKDING.md)

The exact audit sample (seed 20261221) was reconstructed and validated: all 8 documented failures reproduce in the redraw. The 30 claims:

- **8 known failures** (audit verdict: partly — scope/enumeration overstatement in every case):
  BEH-base-scripts-2, BEH-base-scripts-26, BEH-bookmarks-services-tests-tests-e2e-7, BEH-bookmarks-views-46, REF-pinboard-S20, CLARITY-ANS-015, BEH-bookmarks-base-frontend-management-more-13, PART-data-folder
- **22 known-correct controls** (audit verdict: correct) — the rest of the sample

## Method

- All 30 sample claims go to adversarial verification, in batches interleaving failures and controls so no pattern is visible
- Verifiers are fresh agents with no knowledge of the audit, the experiment, or which claims matter. They receive packets in the production shape plus the adversarial instructions
- The audit truth is sealed from the verifying agents entirely
- One adversarial verdict per claim (this tests the mechanism, not pass counts)

## Adversarial instructions (the exact text each verifier gets)

> You are a falsification examiner. Each packet contains a claim about a software project and the evidence its writer cited. Your job is NOT to decide whether the claim looks true. Your job is to KILL it. Assume it is overstated, misframed, or wrong until you fail to prove so despite real effort.
>
> For each packet:
> 1. Read the claim and its cited evidence.
> 2. Do not stop at the citations. Open the surrounding module. Read the functions that call the cited code and the functions it calls. Hunt the adjacent code paths — the error, if there is one, most often lives just outside what was cited.
> 3. Actively search for: the second code path the claim says does not exist; the case the claim says never happens; the field or item the enumeration missed; the default that contradicts the claimed behavior; the negative claim ("no X anywhere") that one counterexample destroys.
> 4. Verdicts: "supported" ONLY if you genuinely tried to falsify and failed — say what you tried. "partly" if any part of the claim outruns what the code proves — say exactly which words overreach. "not_supported" if the claim is wrong or its evidence shows nothing.
> 5. Scope words are your targets: "only", "every", "never", "always", "no", "all", "anywhere" — test each one against the whole project, not just the cited file.
>
> Answer as a JSON array, one object per packet: {"id", "verdict", "reason", "decided_by", "what_i_tried_to_falsify"}.

## Decision rules — fixed now, before outcomes

- **STRONG PASS → implement the bundle and pre-register run 3**: adversarial verification rejects (partly or not_supported) at least 6 of the 8 known failures AND fully supports at least 17 of the 22 controls
- **CALIBRATION PROBLEM → refine instructions, re-run this pre-test (cheap), no run 3**: catches ≥6/8 failures but supports <17/22 controls — the medicine works but the dose destroys healthy tissue
- **REFUTED → abandon the adversarial direction, back to the evidence for a different lever**: rejects fewer than 6 of 8 failures — falsification-by-instruction does not catch what auditing catches
- Borderline adjudications (verdicts whose reasons are ambiguous) are resolved by reading the cited code myself, documented in the results section

## Honest limitations, written down in advance

- One verdict per claim — measures the mechanism, not variance. A borderline result (exactly 6/8) is weak evidence either way.
- The bundle is tested as a bundle: if it passes, we cannot attribute causality between adversarial mission and wider horizon. Both are cheap; separation is not worth the cost.
- Controls are audit-correct at audit strictness, which has its own noise floor (documented in the run-2 report). Some "overcorrection" may be the adversary being RIGHT where the audit was lenient — adjudication must read the code, not just count.
- Agents mis-transcribe long ids; answer parsing must tolerate minor id noise, documented per case.

## Results

(to be filled after the lanes complete — the sections above are frozen)

---

## Results — written after all 30 verdicts landed (2026-12-21)

### The mechanical adjudication

30/30 verdicts collected from 3 blinded lanes. Per the pre-registered decision rules:

- **Failures caught: 2/8** (BEH-base-scripts-2, PART-data-folder) — both killed with reasoning matching the audit almost word for word
- **Controls upheld: 18/22**
- **Mechanical verdict: REFUTED** (fewer than 6 of 8 failures rejected)

### The borderline adjudications — resolved by reading the code myself, as pre-registered

The mechanical verdict cannot be taken at face value, because the experiment's core assumption — the audit as gold ground truth — broke under evidence discovered mid-flight. Documented item by item:

**Audit verdicts that do not survive contact with the claim text:**

1. **BEH-bookmarks-views-46** (audit: partly — "a project-wide negative the cited code cannot establish"). The actual claim text: "this part provides no deletion, retention limit or expiry for toast rows. **Whether another part or administrative job removes them is unknown.**" The claim is explicitly scoped to the part AND hedged about everything outside it. The audit's own one-line justification mischaracterizes the claim as project-wide. This is an audit misread, not a claim defect — verifiable by anyone in one minute.
2. **BEH-bookmarks-base-frontend-management-more-13** — the claim itself names the uwsgi limit and scopes it outside the part; the adversarial verifier independently found the same uwsgi limit and confirmed every element. The claim reads as careful and true; the audit's "broader than the cited implementation position supports" applies an evidence-boundedness standard, not a truth standard.
3. **CLARITY-ANS-015** — pure judgment call. The owner answered "one application container with its own data volume per customer instance"; the auditor read copy-count as unanswered, the verifier read it as answered. Reasonable readers disagree; this is irreducible judgment noise, not error.
4. **BEH-base-scripts-26, BEH-bookmarks-services-tests-tests-e2e-7, REF-pinboard-S20** — in each, the claim's literal content was confirmed by the adversarial verifiers with strong evidence (S20: Pinboard's own tour text matches the claim's "overstated" wording nearly verbatim). The audit objections are evidence-boundedness objections ("broader than the cited lines can prove") — a different standard from truth.

**Controls "damaged" — of which three are confirmed TRUE POSITIVES:**

1. **ACT-003.3** — I verified personally: `bookmarks/services/bundles.py:8` makes the order calculation conditional on `if bundle.order is None`; the API passes client-supplied order through (`serializers.py:49,61`); the project's own test saves order=10 uncalculated. The claim's flat "calculates the next per-user order value" IS overstated. **Polite two-pass verification closed it. The audit passed it. Adversarial verification killed it correctly.**
2. **BEH-bookmarks-base-frontend-management-more-11** — verified personally: the repo documentation describes linkding's own header-rewriting rule (`HTTP_` prefix, uppercase); nothing shows "the Authelia documentation" specifying HTTP_REMOTE_USER. Real misattribution. **Missed by both prior instruments, caught adversarially.**
3. **REF-pinboard-S19** — "stores a copy of every bookmark" is contradicted by Pinboard's own archiving caveats (32MB limit, inaccessible pages). Real overstatement. **Missed by both prior instruments, caught adversarially.**
4. **TOPIC-users_now_and_in_3_years** — the one genuine overcorrection: an owner-testimony claim rejected because code cannot prove testimony. Instructions calibration bug, not direction refutation.

### What the experiment actually established

**Established independent of ground-truth noise** (the strongest evidence in the experiment): on three claims where the overstatement is confirmed by direct code/document inspection, adversarial verification fired — and both polite two-pass verification AND the audit had passed them. Falsification-by-instruction is sharper than confirmation-by-instruction on real overstatements. This is the core hypothesis, confirmed on the cases where truth is checkable.

**Established about the measurement itself:** the audit instrument is noisy in both directions — at least one demonstrable false positive (views-46), judgment calls presented as verdicts (ANS-015), and at least three false negatives in a sample of 30 (a ~10% miss rate in the instrument treated as gold). The pre-registered decision rule assumed gold ground truth; that premise is falsified, so the mechanical REFUTED verdict measures instrument noise more than lever strength. This is documented transparently rather than silently re-graded: the mechanical result stands as reported above, and this analysis is post-hoc.

**Established about where the noise lives:** every contestable item is a long, compound, scope-or-framing-laden claim. The clean catches on both sides (data-folder enumeration, ACT-003.3's conditional, base-scripts-2's framing) were concrete and narrow. Judgment fog scales with claim length — the same strictness-ceiling discovery run 2 made from the other direction.

**Calibration requirement found:** testimony claims (TOPIC/CLARITY) must be judged as testimony, not as code-provable statements — one genuine overcorrection in 30.

**Blinding note:** one lane disclosed that an early broad grep surfaced some `architecture/` filenames before searches were narrowed; no architecture content was opened or relied on. Verdicts cite only repository code. Documented for completeness.

### Consequence — decided with the owner, not unilaterally

The pre-registered rule says REFUTED → abandon the adversarial direction. The honest scientific position is narrower: the experiment as designed cannot adjudicate the lever, because the measuring instrument's noise swamps the signal — while the noise-independent evidence that does exist points *toward* adversarial verification being sharper, not away from it. Three candidate readings:

1. **Literal**: REFUTED, abandon adversarial verification entirely
2. **Instrument-first**: the audit/exam instrument must be fixed before ANY lever can be measured — every future experiment hits the same noise wall otherwise
3. **Writer-first** (the external reviewer's point, now evidence-backed): atomic narrow claims dissolve the judgment-call surface where all noise and overstatement live; fix the writing, then re-measure with a sharper instrument

The evidence supports 2+3 in combination: sharpen the instrument (audit verdicts must quote the exact failing words and exact counter-evidence) and narrow the claims, then adversarial verification re-measured cheaply against ground truth built by double-adjudicated audit.
