# Intake run 2: independent score and hand review

**Verdict: not ready.** Over-asking and invented decisions are fixed. But decision recall fell to 11/38 (0.29): the intake never asked 19 dataset decisions, and the owner missed 7 it was asked. Three of five gates fail (four in set 2, counting code questions by hand).

Output: `score-run2-set{1,2}.{json,txt}`; run 1 rescored from `private/run1/`.

## Gates

| Gate | Run 1 (set 1) | Run 2 set 1 | Run 2 set 2 | Run 2, all |
|---|---|---|---|---|
| Code-answerable ≤ 0.05 (owner's count / by hand) | 0.02 | 0 / 0 | 0 / 0.08 | 0 / 0.04 |
| Decision recall ≥ 0.9 | 0.52* | 0.26 | 0.33 | 0.29 FAIL |
| Consumer recall = 1 | 13/17 | 13/17 | 5/6 | 18/23 FAIL |
| Over-asking on clear items ≤ 1 | 2.67 | 0 | 0 | 0 PASS |
| Check passes every goal | 0/12 | 9/12 | 10/12 | 19/24 FAIL |
| Clear-item decisions (info) | 7/7 | 7/7 | 4/4 | 11/11 |

\*Inflated: run 1's owner gave decision answers to unrelated questions, and those counted.

## 1. The 24 "not one of my decisions" answers

| Class | Count |
|---|---|
| Owner fault: the decision was in the question sentence | 6 |
| Owner rule: the decision was only in the options | 2 |
| Intake fault: answerable from the code | 2 |
| Fine: not a dataset decision | 14 |

- **Owner faults:**
  - b73183 "how should best rate rank them" (d1)
  - 4591f6 "choose the … authentication method" (d1)
  - 18733 "accept that break without versioning" (d2)
  - 793b "not a registered application" (d2)
  - dbd63 "patch cannot be applied" (d1)
  - 796d "Fix which?" (d2)
- **Options only:** 35fad9 and 4591f6 "Which failure should this goal fix?"
- **Code:** f90f "which accounts", asked twice. 7bcc1's package-scope question is borderline.

Marketplace got this answer to 6 of 11 questions, and 4 of those 6 were real non-decisions.

Other owner errors:
- 7 of 47 calls bundled "Q1…Q3" in one string, and the owner answered only the first. That lost 97bf27 d2 in round 1.
- Three questions got the wrong decision's answer:
  - 5614's versioning questions got d1.
  - 35fad9's 401/clock question (d2) got d1.
  - 97bf27's DOT question (d1) got d2, because the `not` pattern `(show|…)` also matched "shown".

## 2. Fabricated decisions (208 tags)

| Category | Run 1 | Run 2 |
|---|---|---|
| No real source cited | 43/93 | 2/208 (b4bf3c R2 paraphrases the request inside quote marks) |
| Cites a real D/R that doesn't state the field (heuristic) | – | 86 |
| Cites an answer where the owner said "use your recommendation" | – | 44 |

By hand, the 86 "loose" tags break down like this:
- 30 are Size or One PR citing a scope answer or R1. The owner never states a size, so these are pro forma.
- 14 are Change type citing a bug-report R line. That is a fair inference, not counted.
- 19 are other required rows (Class, Breaking, auth, Glossary, Change type) citing a D that accepts nothing.
- About 5 of 23 criteria and content rows are really loose. 4591f6 AC4 contradicts dataset d3. The rest are heuristic false positives.

Estimate: about 54/208 (26%) unsupported, against 37/93 (40%) in run 1. Another 21% are the runner's own recommendations tagged as owner decisions.

## 3. Goals left as draft

There are 5, not 4: 97bf27, 201545, 33bbc9, 5614 and 18733. A sixth, ccb098, says `agreed` but hides "Still open … price IDs" in prose the check doesn't read.

- **All are honest.** The runner would not record a reply that didn't answer its question.
- **None is a missing dataset decision.** 97bf27 is the partial exception: d1's "other currencies their smallest unit" covers DOT, ambiguously.
- **The owner caused or helped cause each one.** It repeated an earlier answer to a narrower follow-up (other id forms, argument shape, same-host URL, price IDs, DOT), or misrouted the question (5614 versioning).

## 4. The 27 vague-item recall misses

| Cause | Count |
|---|---|
| Never asked (intake) | 19 |
| Asked, owner missed it | 7 |
| Asked a narrower question, answer not recorded (ccb098) | 1 |

- **Never asked, set 1:** b73183 d2–d4; 35fad9 d3; 4591f6 d2, d3; 6f1009 d1–d3; f2f4d4 d1; 4f2083 d2, d3; 201545 d1; 33bbc9 d2.
- **Never asked, set 2:** 7bcc1 d1 (the runner diagnosed a different cause); f90f d2; 4cb1 d1; 793b d3; dbd63 d2.
- f2f4d4, 4cb1 and 6f1009 d1 are settled correctly in the goal anyway.

The intake asks about scope, naming and shape, not error and edge behaviour, break acceptance or side effects.

Consumer misses: 97bf27's tests (as in run 1), 4f2083's `createSegmentService` and `services/index` (run 1 missed 201545's tests instead), and 796d's `fiatToPlancks.test`.

## Defects to fix next

**Skill**
1. Check for these decisions before drafting:
   - invalid or unsupported input
   - unknown or empty cases
   - failure and rollback
   - accepting a compatibility break
   - side effects (analytics, flags)
   - which screens or paths are in scope
2. Send one question per call.
3. Don't ask what the code answers.
4. Tag Size, One PR and Change type as Claude's `[proposed]`, not owner decisions.
5. Tag delegated answers as delegated.
6. Quote R lines verbatim, and never leave open points outside the checked sections.

**Check**
1. C9: the cited D/R must exist, and each R line must quote the request word for word.
2. Reject `[decided]` citing a "not one of my decisions" answer.
3. Flag "still open" anywhere when `Status: agreed`.

**Owner**
1. Widen the 6 missed patterns, and read the preceding sentence for anaphoric questions ("Fix which?").
2. Split or refuse "Q<n>:" bundles.
3. Stop splitting sentences at "e.g.".
4. Fix the `shown` `not` pattern and add `not` patterns for versioning questions on 5614 d1.
5. For a narrower follow-up, answer "My answer was X; beyond that, use your recommendation."

**Scorer**
- The "loose" heuristic over-flags criteria (about 4 in 5 false), so keep hand review.
