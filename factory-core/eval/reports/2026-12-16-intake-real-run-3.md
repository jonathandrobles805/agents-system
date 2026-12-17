# Intake run 3: independent score and hand review

**Verdict: not ready, but improving.** On the never-tuned set 3, decision recall is 0.50 (8/16) and consumer recall 7/7. All 36 goals pass the check. Over-asking on clear items has come back (1.33 in sets 1 and 3), and 7 of the 29 recall misses are the keyword owner's fault.

## Gates

| Gate | Run 1 s1 | Run 2 s1 | Run 2 s2 | Run 3 s1 | Run 3 s2 | **Run 3 s3** | Run 3 all |
|---|---|---|---|---|---|---|---|
| Code-answerable ≤ 0.05 | 0.02 | 0 | 0.08† | 0 | 0 | **0** | 0 |
| Decision recall ≥ 0.9 | 0.52* | 0.26 | 0.33 | 0.35 | 0.60 | **0.50** | 25/54 = 0.46 |
| Consumer recall = 1 | 13/17 | 13/17 | 5/6 | 13/17 | 5/6 | **7/7** | 25/30 |
| Clear-item over-asking ≤ 1 | 2.67 | 0 | 0 | 1.33 | 0 | **1.33** | 0.89 |
| Check passes every goal | 0/12 | 9/12 | 10/12 | 12/12 | 12/12 | **12/12** | 36/36 |

\*Inflated by the run-1 owner's misrouted answers. †Hand count.

## 1. The 29 decision-recall misses

| Cause | Count |
|---|---|
| Never asked (intake) | 22 |
| Asked, but the owner said "not mine" (owner) | 7 |
| Answered but recorded wrongly | 0 |

- **Owner misses:** 97bf27 d1, 4591f6 d3, 4f2083 d3, 796d d2, 40f0 d1, 75d56 d1, c831 d1 (options only).
- **Recorded only through a misroute:** 33bbc9 d1 and 7ba3 d1 each count as recorded, but the owner gave them to a migration or repair question.

Of 59 "not mine" answers, 14 were dataset decisions; 5 decision answers went to the wrong question. Causes:
- **Inline options cut the question:** a cut at "(1)" leaves a fragment with no "?" (201545 r1, 793b r3).
- **A word-boundary bug:** `forg(et|otten|etting)\b` misses "forgets" (40f0 ×2).
- **Anaphora longer than 3 words:** "those fields", "all three".
- **Vocabulary gaps:** "ship as a plain fix, no flag" means accepting the break; "URL's flag"; "group listings".
- **Words inside examples:** "answering 404 while it is off", "stale", "mint".

The 22 never asked are mostly edge decisions: system accounts, change requests, analytics, encoding, promo-code changes, time window, paths outside the document, whitespace, form labels, sub-routes, underpaid completion.

Three items have a diagnosis different from the dataset: b73183 (auto-pick on refresh), 7bcc1 (wait for chaindata) and 7ba3 (the refresh workflow). 62c1 asked nothing at all.

## 2. Vague items with 6–7 questions

- **6f1009 (6):** six real design questions, none a dataset decision; r5 is close to d3.
- **793b (6):** r6 repeats r4 because the owner misrouted r4. r3 was d2, which the owner missed.
- **40f0 (7):** two d1 questions hit the "forgets" bug. Scope grew mid-way from Solana-only to all providers (r3, r7).
- **0f72 (7):** this is the scope flip. r1 picked dapp popups before the code was read; r6 moved to the wallet's own forms, where the dataset's d1 is. r2 and r4 were wasted.

None was code-answerable; the causes are early scope questions and owner misses.

## 3. Delegated decisions

75 of 232 `[decided]` tags (32%) rest on "use your recommendation". On the 15 delegated questions that were really dataset decisions, the runner's choice matched the dataset 11 times. The 4 mismatches:
- 793b: 404 for an unknown app; the goal ends up right after a later misroute.
- 4591f6: refuse at login, where the dataset says throw at startup.
- 796d: Send only, where the dataset says Send, Swap and Bond.
- 97bf27: fiat only, where the dataset includes BTC, ETH and TAO.

## 4. Off-topic answers used as design

- **Right vs dataset:** 793b adopted "empty list, not 404"; 7ba3 adopted "hold the cart lock" (d1); 40f0 used a d2 repeat to keep Solana connections (matches d1).
- **Harmless:** 33bbc9 still chose no migration; 99beb ignored a misrouted "sum".

All right, but by luck.

## 5. Tags

- 104 `[proposed]` tags now carry Size, One PR and Change type. No tag lacks a real source.
- The heuristic flags 62 tags as "loose": 20 required rows and 42 criteria or content rows.
- By hand, about 10 of the 42 are really loose: 62c1 cites R1 for every AC, and 35fad9 invents a 30000 ms backoff. The rest refine the decision they cite.
- Estimate: about 30/232 (13%) unsupported, down from 26% in run 2 and 40% in run 1.

## 6. Contamination

None: every path in all 36 goals was checked against the four repos' file lists, and no goal names another repo.

## 7. Consumers and usability

Consumer recall is 25/30. The misses are 97bf27's tests, 4f2083's `createSegmentService` and `services/index`, and 796d's `fiatToPlancks.test`.

Consumers sections run to a median of 44 lines and a maximum of 481. Goal files reach 211 KB (median 19 KB). That is unreadable for the approver and hides the consumers that matter.

## Top defects to fix next

**Intake (skill)**
1. Read the code before any scope question; ask scope only once.
2. Walk the edge-decision checklist before drafting: invalid input, unknown or empty cases, accepting a break, side effects, sub-routes and other screens.
3. Ask nothing on clear items unless the request leaves a decision open.
4. A vague item with zero questions should be flagged.
5. Consumers: list direct consumers and tests, and summarise the rest as counts.

**Owner**
1. Don't cut at inline "(1)"; take the clause up to the options as the question.
2. Fix `forget\w*`.
3. Resolve "those/all three" anaphora with the previous sentence.
4. Add vocabulary for "ship without a flag" meaning accepting a break.
5. Ignore parentheticals and examples when matching.
6. Keyword matching has hit diminishing returns: use `claudeOwner` or hand adjudication for headline recall.

**Check**
1. Warn when a vague goal has zero Decisions lines.
2. Warn when the Consumers section exceeds about 50 lines.
