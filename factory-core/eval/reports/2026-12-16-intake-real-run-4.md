# Intake run 4 (held-out set 4): independent score and hand review

**Verdict: not ready.** Adjudicated decision recall on never-seen set 4 is 16/26 = 0.62, below set 3's 0.75. The intake still misses edge decisions and, in one item, chose a different design. The keyword owner is now the largest measurement error: 8 of 21 decision answers went to the wrong question. All 12 goals pass the check, over-asking is within the gate, and isolation held.

## Gates

| Gate | R1 s1 | R2 s1 | R2 s2 | R3 s1 | R3 s2 | R3 s3 | **R4 s4** |
|---|---|---|---|---|---|---|---|
| Code-answerable ≤ 0.05 | 0.02 | 0 | 0.08† | 0 | 0 | 0 | **0** |
| Recall, recorded (keyword owner) | 0.52* | 0.26 | 0.33 | 0.35 | 0.60 | 0.50 | **0.54** |
| Recall, adjudicated (headline) ≥ 0.9 | – | – | – | – | – | 0.75 | **0.62** |
| Consumer recall = 1 | 13/17 | 13/17 | 5/6 | 13/17 | 5/6 | 7/7 | **26/29‡** |
| Clear-item over-asking ≤ 1 | 2.67 | 0 | 0 | 1.33 | 0 | 1.33 | **1.0** |
| Check passes every goal | 0/12 | 9/12 | 10/12 | 12/12 | 12/12 | 12/12 | **12/12** |

\*Inflated by misrouted answers. †Hand count. ‡Counted rows treated as misses; impact targets credited.

## Decisions: owner vs intake

Of the 26 vague decisions, the hand adjudication found 16 match, 3 differ and 7 absent.

| Cause | Count | Items |
|---|---|---|
| Intake: never asked | 7 | 25b9 d3, 73ef d1, e8f5 d3, 8ef4 d3, 3a39 d2–d4 |
| Intake: a different design | 1 | 3a39 d1: the readers are fixed directly, always on, instead of CDC behind an off-by-default flag |
| Owner: missed the question, and the runner's delegated choice differed | 2 | 73ef d2 (serve empty vs keep previous), c084 d2 (Swap To only vs also Swap From) |

The keyword figure (0.54) credits c084 d2 through a misroute and misses decisions settled without asking (9596, 6698 d2).

**Owner on 34 questions:**
- **Wrong question:** 8 of 21 decision answers went to the wrong question: 0466 r2/r4/r5, 6698 r1/r2, 8ef4 r4, e8f5 r3, c084 r4. That confirms the runners' notes, plus two they didn't flag. The causes:
  - my set-4 `not` patterns (0466 d1 excludes "workspace");
  - context clauses such as "With the flag on";
  - option text inside the question sentence.
- **Missed dataset decisions:** 4 of the 13 "not mine" answers were dataset decisions: 0466 r1 ("where"), 25b9 r1 ("password-change" with a hyphen), 73ef r2 ("fails the schema check"), and c084 r1 (the decision was in the context sentence).

## The counted-consumer trade-off

The scorer finds 22/29 consumers. All 7 missing are reached by impact.

| How the missing consumers appear | Count | Items |
|---|---|---|
| Named as impact targets, which I credit | 4 | 6698 |
| Only inside a `section …: n more` row | 3 | 25b9 `useKeepWalletUnlocked.tsx`, 25b9 `isLoggedIn.ts`, 3a39 `schedule-services.ts` |
| Counted only, on a clear item | 2 | ac95's own e2e tests |

Recall is 26/29 = 0.90 with counted rows treated as misses, and 29/29 if they are accepted.

The counted rows did hide things the approver needed:
- `isLoggedIn.ts` carries 25b9's missed d3 (the logged-in state during a restart).
- ac95's `export-import.e2e.test.ts` and `export-import-permissions.e2e.test.ts` sit in the target's own folder. They should have been named under the builder's same-folder rule, and they are the tests the change must update.

Size is still a problem:
- Consumers ran 211 lines (6698) and 323 lines (8ef4).
- e8f5's "Impact is partial" line holds 537 files.
- Goals reach 105 KB.

## Isolation

- **Cross-repo contamination:** none. No cross-repo path or repo name appears in the 12 goals.
- **Lanes and scratch:** no goal or log mentions `/tmp`, another worktree or `intake-repos`; all six scratch folders were used, and only the harness wrote to `/tmp`.
- **Worktrees:** no tracked file was edited in any worktree.
- **Not checkable:** the reported glob of other `out/` names; no goal uses them.

## Runner notes verified

Reproduced on a copy of a passing goal:
- C2 rejects `[verified: factory intake facts --change …]` as "not a read-only factory command".
- C1/C9 reject a "none asked" Decisions line on a clear item.
- C9 rejects "still open" in Not in this goal.

One runner reworded its own logged question (3a39 D2) to get past C9. That breaks the record: a D-line must quote what the owner was asked.

## Top defects

**Intake skill**
1. **Diagnosis before design:** 3a39 built a different architecture without asking about rollout, the database version or cleanup. For infrastructure changes the checklist must ask: flag or default, supported platforms, cleanup.
2. **Edge decisions still missed:** all-null values (e8f5), logged-in state during a restart (25b9), failure of a provided source (73ef), undeclared alpha routes (8ef4).
3. **Delegated defaults that contradict the owner's intent:** 2 of the 3 "differs" are runner recommendations taken on "use your recommendation". Recommend the conservative option: keep previous data, the wider scope.
4. **Never edit a logged question** to satisfy the check.

**Check**
1. C2: accept `factory intake facts --change` as read-only.
2. Allow "none asked" (or an empty Decisions section with `Request: clear`) on clear items.
3. Apply the C9 "still open" rule only to agreed fields and answers, never to quoted questions or Not in this goal.
4. Turn the 50-line Consumers warning into an error above about 100 lines, and count the "Impact is partial" list too.
5. Enforce the same-folder rule: the target folder's tests must be named, not counted.

**Owner (measurement)**
1. Keyword matching misroutes 38% of decision answers on long, option-laden questions. Use `claudeOwner` or a human owner for headline runs, and keep the keyword owner for regression tests.
2. Short-term fixes, if kept:
   - match only the main clause before ":" and the options;
   - drop my 0466 d1 "workspace" exclusion;
   - add a `password[- ]change` pattern;
   - add "fails … check" to the invalid-data patterns.
3. Hand adjudication stays the headline until then.
