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
