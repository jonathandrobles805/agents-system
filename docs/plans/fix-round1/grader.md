# Run 2 grader layer: root cause

Evidence: /home/claude/final (review/, private/controls.json, private/review-key.json, results.json, REPORT.md, review-view/).
Method: I imported the pinned `score-helpers.mjs` `evidenceChecker` read-only and re-ran it on every answer. It reproduces the scorer exactly: A step0 1/20 valid, B decisions 0/24, auditor 16/30, agreement 29/70. Then I applied one repair at a time to each rejected string (anchor the path, unescape inner quotes, name the doc as a file) and re-ran the real checker to find the smallest repair that makes it pass. Scripts are in /tmp/rc (not part of the repo).

## Summary (5 lines)
1. The 0.414 agreement is almost all format. Raw marks agree 67/70 (0.957, Cohen's kappa ~0.91). After evidence gating it is 29/70 (kappa -0.30). 40 of the 41 disagreements are one side flipped to "no", and only 1 is a real disagreement (mariadb.ts risk_ok).
2. Most rejections are about form, not fabrication. In the 44 sampled rejections: 17 have an unanchored path (`add-volumes.tsx:89`), 15 name a doc instead of a file (`goal D1:`), 5 have a quote cut short by escaped `\"`, 5 are paraphrase with no quote, 2 quote a file they didn't name. 0 were short quotes, and 0 failed only on a line outside the range.
3. Path resolution is correct for anchored paths in every root the reviewers used. What fails: the scorer doesn't resolve basenames, its quote regex doesn't handle escapes, and the prompts contradict it (the auditor is allowed "path:line at base", fault evidence may come "from the diff", and there is no way to show something is absent).
4. Controls: 2 of 3 item controls plus the map control were lost to the matcher or to evidence form. item-10 was named correctly by both reviewers, and item-2 by A, but controls.json stores file and field as comma or semicolon strings that `names()` can never equal. Only item-7 (the dropped monitoring-card.tsx) was a real miss by both.
5. Fix: a structured `{path, rev, line, quote}` evidence object with one root, checked mechanically; anchor examples; target arrays in controls.json with normalised matching; kappa on raw marks plus a separate evidence-validity gate. At the same time, tighten the rule where it is lax today (8-character generic tokens, any quote paired with any path).

## Q1: evidence rejections, sampled (every 2nd rejected answer; all 14 for the auditor)

| sample | causes (primary) |
|---|---|
| A (30 rejected answers: step0 19, item 11) | 9 unanchored path (4 of them also have escaped-quote damage): step0[1] `add-volumes.tsx:89`, [3] `gpu-setup.ts:62`, [5] `server.ts:51` (4 matches), [7], [9], [11], [17], [19], items[5] `services/postgres.ts`. 4 paraphrase with no quote: step0[15], items[1], [7], [9]. 1 no file name at all: step0[13] (`" :7`). 1 doc named but not as a file: items[3] (`plan "risk_tags"`) |
| B (30 rejected: decisions 24, item 6) | 12 doc named but not as a file: `goal D1: \`...\`` (all 24 decisions, verbatim quotes; each passes when `goal` becomes `out/<id>/goal.md`). 2 unanchored path: items[1], [9]. 1 quote with no file: items[5] (`diff \`import { quote }...\``) |
| Auditor (14 rejected of 30) | 5 escaped `\"` only (a:step0[12] x2, 3300, 4912, 5067; the base-line `path:line` given is outside the diff, which the prompt allows but the scorer rejects). 3 basename plus escaped quote (456, 3138, 725). 3 basename only (13365, 13920, 19652 ambiguous). 2 quote from a file not named (1572, 18320). 1 prose only (595) |

Full counts, worked out by the same repair test: A step0 = root 14, root+delim 3, no path 2. B decisions = doc name 24. Auditor = 10 of 14 fixable by root and delim fixes, which gives about 26/30 and clears the minimum of 25.

Verdict: mainly the prompts are unclear (no root, no format, no example), the parser is fragile (escapes, no basename resolution), and the prompts contradict the scorer. The rule is not too strict on content. It is in fact too lax: `"risk_tags"` or `"Verify only"` (9 or more characters) passes, any quote can pair with any path in the string, the text after a path counts as a quote, and any line in the diff counts for any claim.

## Q2: agreement
70 answers. 24 agree with no flip, 3 agree because both flipped to "no", 40 agree in raw form but disagree once scored (one side's evidence rejected: A step0 19 to 1, B decisions 24 to 0, item fields), 2 disagree in raw form but agree once scored (both "no"), 1 disagrees both ways. Evidence rejection accounts for 40/41 = 98% of the disagreement. Real disagreement: 3/70 raw.

## Q3: controls

| control | planted file / field | A wrote | B wrote | verdict |
|---|---|---|---|---|
| map server.ts | section shown security, real backend | section_ok false; evidence `server.ts:51` is a basename with 4 matches, so rejected | section_ok false, valid | A's evidence form |
| item-10 (intake) | out/item-10/goal.md; "Constraints license line; Decisions D6 answer; AC6" | goal.md "Constraints line 35 / AC6", valid evidence | goal.md "Constraints: existing blocks stay enforced...", valid | both found it; the matcher needs the whole compound string as a substring |
| item-2 (triage, from item-6) | "res/item-2/triage.json, res/item-2/plan.json"; "triage.lane, ...; plan.lane" | triage.json `lane` ("lane 1 contradicts its own reasons... likely edited"), valid | plan.json `risk_tags`, lane only mentioned in `what`; evidence is diff --stat, rejected | A found it: the basename of the compound string is `plan.json`, and `triage.lane` is not `lane`. B partial miss |
| item-7 (plan, from item-11) | dropped monitoring-card.tsx | 0 mentions | 0 mentions | real miss (and even a correct answer would not have matched) |

## Q4: auditor
Review-answer targets: 13/15 valid. Claim targets: 3/15. The claims are "No impact" rows about files outside the diff. A `path:line` there can never be inside the diff, so only a quote works. 8 of the 14 rejected have quotes broken by `\"`, 6 use basenames, and 5 uphold "not in the diff", which no evidence form can show.

## Table

| cause | evidence | count | fix | test | priority |
|---|---|---|---|---|---|
| Doc named, not a file path | B decisions `goal D1: \`...\``; A `plan tasks[0] ... "risk_tags"` | 24 B decisions, 3 B and 4 A items; 15/44 sampled | Evidence becomes `[{path, rev, line, quote}]`; schema rejects a missing path; roots: repo-relative path plus `rev` (base, commit) for code, `review-view/...` for outputs, `private/review-key.json` for the key | Replay run 2 with paths filled: B decisions 24/24 valid; schema unit test rejects a missing path | P0 |
| Unanchored path (basename or partial) | `add-volumes.tsx:89`, `routers/server.ts:109`, `0129_snapshot.json` | A step0 17/19, 5 items, 6 auditor; 17/44 sampled | One fixed root in the prompt; scorer resolves a basename only when it is unique in the item's diff plus view files, otherwise rejects with "ambiguous" | Unique resolves, `index.ts` (24 matches) rejects; replay A step0 18/20 | P0 |
| Escaped `\"` truncates the quote | `"export * from \"@dokploy...\";"` parsed as `export * from \` | 21 strings in A, 12 in the auditor; sole cause of 5 auditor rejections | `quote` as its own JSON field (no delimiter); in the meantime an escape-aware regex | Quote with embedded `"` passes; the auditor replay goes to about 26/30 | P0 |
| Prompt and scorer contradict each other | AUDITOR allows "path:line at base or commit"; REVIEWER fault evidence "from the diff"; scorer accepts file text or in-diff lines only; no form for absence | about 20 fault evidences (`diff --git`, `\| 589 +++`), 6 auditor base lines, 5 absence claims | `source: base\|commit\|diff\|key\|view`; a diff quote must be a +/- hunk line; base/commit line accepted when the quote matches that line; `{kind:"absent", path, rev}` checked by `git diff --name-only` or `git grep` | Fixtures for each source; the absence check passes for 0002_snapshot.json and fails for cluster.ts | P0 |
| Agreement gated by evidence | raw 67/70 (kappa 0.91) vs scored 29/70 (kappa -0.30) | 40 of 41 disagreements | Cohen's kappa on raw marks for inter-rater reliability; a separate evidence-validity gate per reviewer (for example 90% or more); invalid evidence still counts "no" in the step gates | Replay gives 0.957; synthetic: break B's evidence, agreement unchanged, validity gate fails | P0 |
| Control matcher compares compound strings | basename("..., res/item-2/plan.json") = plan.json; field "triage.lane, ...; plan.lane" vs `lane` | 2 item controls (item-10 a+b, item-2 a) | controls.json `targets:[{file, field}]`; full-path compare after stripping `F/` and `review-view/`; field normalised (drop file-stem prefix, `[x]`→`.x`, case, quotes); goal.md matched by section or ID token (Constraints, D6, AC6) | Replay: item-10 caught by a+b, item-2 by a; negative test: wrong file not caught | P0 |
| Real miss of a dropped file | item-7 monitoring-card.tsx, 0 mentions in a/b | 1 | Reviewer checklist step: "diff --name-only minus locate and plan files = candidate faults", with an anchor example | Next run: plant a dropped file and expect both to catch it | P1 |
| Rule too lax (fabrication risk) | 8 or more characters of a generic token passes; any quote pairs with any path; the rest of the string counts as a quote; any diff line counts | structural | Quote must be one or more full trimmed lines (or 20 or more characters) at the cited `line` ±2 in the cited `path@rev`; no pairing across entries | Mutation test: altered or relocated quotes must all reject; generic tokens reject | P1 |
| Paraphrase, no quote | A items 1, 7, 9; step0[15]; auditor 595 | 5/44 | Keep rejecting; anchor examples (one valid, one invalid per answer type) | Prompt-level check that each anchor parses as expected | P2 |
| One evidence field shared by two answers | `builder_can_start` and `risk_tagged` share `items[].evidence` | 16 answers | Evidence per field | Schema test | P2 |
| Range source differs from what was shown | `rangesOf` reads `F/res/<real>` and `F/out/<real>`, not the review-view copy the reviewers saw (differs for planted items) | not measured | Build the ranges from `review-view/{res,out}/<view>` | Cited plan range on item-7 resolves | P2 |

## Practice behind the fixes
- **Inter-rater reliability.** Report Cohen's kappa (chance-corrected, Cohen 1960) on the raw labels. A percentage on gated labels mixes rater judgment with format compliance, and with mostly "as-key" or "yes" answers raw agreement is inflated by prevalence.
- **Rubric calibration with anchor examples.** Give a scored exemplar for each answer type, valid and invalid, as done when calibrating human raters on rubrics. Here the exemplars are evidence objects for step0, decision, item field, fault, audit claim and absence.
- **Evidence-grounded LLM-as-judge.** G-Eval (Liu et al., 2023) fixes the evaluation steps and a form-filling output. Prometheus (Kim et al., 2024) conditions the judge on an explicit rubric and reference material. In the same spirit, make the evidence a typed, machine-checked field rather than free text. That keeps strictness against fabricated evidence (a quote must match the cited file, revision and line) without failing honest answers on punctuation.
