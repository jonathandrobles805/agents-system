# Intake run 5 (held-out set 5, model owner): independent score and hand review

**Verdict: the gate fails.** Hand-graded outcome-only decision recall is 20/27 = 0.74 on the vague items, and 25/33 = 0.76 with the clear items, against a target of 0.9. That is the best held-out score so far (run 3 0.73, run 4 0.64). All 7 vague misses are intake misses: 6 decisions were never asked, and 1 was lost to the new default-off flag rule. The model owner misrouted nothing. Every other gate passes.

## Gates (each run's held-out set)

| Gate | Run 3, set 3 | Run 4, set 4 | **Run 5, set 5** |
|---|---|---|---|
| Owner | keyword | keyword | **model, via the queue** |
| Outcome-only recall, hand-graded ≥ 0.9 | 0.73 | 0.64 | **0.74** (0.76 with clear items) |
| Code-answerable ≤ 0.05 | 0 | 0 | **0** |
| Consumer recall: named / named or counted | 7/7 / 7/7 | 26/29* / 29/29 | **11/12 / 12/12** |
| Clear-item over-asking ≤ 1 | 1.33 | 1.0 | **0.33** |
| Check passes every goal | 12/12 | 12/12 | **12/12** |
| Owner misroutes / decision answers | – | 10/21 | **0/18** |

\*Impact targets credited.

## Per item (outcome decisions only)

| Item | Recall | Misses |
|---|---|---|
| 226d | 2/3 | d2 (coachmark for the moved fullscreen button): never asked |
| 6406 | 2/2 | |
| be08 | 4/4 | |
| 7993 | 2/4 | d1 (option order follows the setting array) and d4 (values without ranks keep the order passed): never asked |
| 5d42 | 2/3 | d3 (migration accepted as a breaking change): never asked; the goal says additive |
| 9bb5 | 2/3 | d2 (active order on a channel switch): never asked |
| 3a0a | 2/3 | d2 (Content-Security-Policy hardening): never asked |
| 8c8e | 3/3 | |
| 938f | 1/2 | d1 differs: the event is behind a default-off flag, so SDKs still miss the change by default |
| Clear: bfc3 / 54b8 / ecab | 0/1, 3/3, 2/2 | bfc3 d1 differs: "With the flag on", where the PR shipped the fix on for everyone |

The split is 7 intake misses and 0 owner misses: 6 never asked, 1 lost to the flag rule. The owner's one miss (be08 q5, below) did not cost recall, because the runner's recommendation matched.

## Owner quality

The model owner answered 39 questions:
- **Decisions:** 18 answers, including 3 repeats, all on the decision actually asked.
- **Answered from the request:** 8.
- **"No preference, use your recommendation":** 13.
- **Refusals:** 0.
- **One miss:** be08 q5 ("block Confirm while the fee is loading?") is d1 ("disabled while insufficient or loading"), but the owner said "no preference".
- **The rollout answers were right:** neither 938f q4 nor bfc3 has a flag decision in the dataset, and vendure 9bb5's rollout is in the request ("BREAKING CHANGE").
- **Partly matching the options:** 8c8e q1 and be08 q2/q4 were answered from the request. That is acceptable: the request answers the intent, not the option wording.

## Runner notes judged

**(a) The default-off flag rule on 938f and bfc3: wrong against the dataset.** Both PRs shipped on for everyone, and neither request mentions a flag. The rule turned a fixed outcome into "unchanged by default", which cost 938f d1 and bfc3 d1. The rule was right for 3a39 (CDC) and 8ef4 (request pipeline), whose PRs used flags.

**(b) 64068's mis-scoped first question:** confirmed. It asked which flows (including SEEK) before reading down to the root cause. The owner answered from the request, so it cost one round and no recall.

**(c) be08 D4:** confirmed. The log has `{{symbol}}` and the goal has `{symbol}`. The check rejected the logged text, so the runner edited a quoted question. The record is broken again, this time because of a check rule.

**(d) Consumers at 61–62 lines (226d, 5d42):** below the 100-line failure, and readable. 226d's expected `analytics/settings.ts` is only counted, inside "section ui: 228 more".

## Top defects

**Intake skill**
1. **Checklist gaps:** these are the never-asked misses.
   - telling existing users about a moved control (226d)
   - ordering and defaults when a new input is left out (7993 ×2)
   - in-progress state when the context changes (9bb5)
   - hardening a surface that stays exposed (3a0a)
   - whether a new column or migration is accepted as breaking (5d42)
2. **Flag rule:** require a flag only for cross-cutting or infrastructure changes. For bug fixes and small additive API changes, when the owner has no preference, follow the request; it implies "on".
3. **Diagnosis before scope:** don't ask scope (64068 q1) until the root cause is read.

**Check**
1. Accept `{{…}}` and other template text in a quoted logged question, and never force a logged question to be edited (be08).
2. When a goal adds a database column or a migration, require a Breaking/migration row with an owner decision; 5d42 passed as additive.
3. Keep the 100-line fail. A test that exercises a target, and a file the PR changes in a counted section, should still be named (226d `settings.ts`).

**Owner**
1. The model owner is fit for the headline. Its only error was not recognising a decision phrased as "block while loading". Add one line to `OWNER-AGENT.md`: match a decision by meaning, including its negation ("block" = "disable").
2. Keep the keyword owner for regression replays only.
