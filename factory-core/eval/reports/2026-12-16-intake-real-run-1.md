**Verdict: FAIL. The real intake (the /zi-start skill followed by an agent) fails 3 of the 5 gates: decision recall, consumer recall and over-asking. `factory intake check` passes all 12 goals, yet 37 of their 93 [decided] fields (40%) have no owner answer behind them.**

12 items, 46 questions. Scored with `score.js` (`score.json`), then every question, every missed decision and every [decided] field read by hand against the owner logs.

## Gates

| Gate | Overall (scorer) | By hand | wallet | marketplace | api |
|---|---|---|---|---|---|
| Code-answerable share ≤ 0.05 | 0.022 (1/46) PASS | PASS (the 1 is borderline) | 0.053 FAIL (1/19) | 0 | 0 |
| Decision recall ≥ 0.9 (vague items) | 0.61 (14/23) FAIL | **0.52 (12/23)** FAIL | 0.56 | 0.43 | 0.57 |
| Decisions on clear items | 4/7 | 7/7 | | | |
| Consumer recall = 1 | 0.71 (12/17) FAIL | 0.76 (13/17) FAIL | 0.50 | 1.0 | 0.67 |
| Over-asking on clear items ≤ 1 | 2.67 FAIL | 2.33 without the owner-caused repeat, FAIL | 3 | 4 | 1 |
| Check passes | 12/12 PASS | passes fabricated tags | 4/4 | 4/4 | 4/4 |

(Per-domain columns are scorer figures except decision recall, which is by hand.)

By hand vs scorer: 2 scorer false positives (b73183 d4, 6f1009 d3), 3 clear-item false negatives, and one "missing" consumer that is a targeted contract file (3d5524 `utils.py`).

Fields: change type 0.67 (two permission fixes called `security`), compatibility 0.67, contract 0.25, acceptance literals 0.125, security labels 0. The literal score uses the dataset's wording and says little.

## Per item

- **wallet b73183:** 5 answers, all d1's sentence. Gas price (d2) and badge (d3) never asked; "Breaking: accepted" self-tagged.
- **wallet 97bf27:** decimals asked well (2/2). Changed `Fiat.tsx`, not the util: 0/3 consumers. Breaking never asked.
- **wallet 35fad9:** 4 of 6 answers repeated. Analytics (d3) never asked; the 30 s back-off and the 403 status are its own.
- **wallet 518377 (clear):** 3 questions, one forced by the check (accept partial impact).
- **market 4591f6:** d3 asked, got d1's answer (owner fault). d2 never asked. 8 of 10 [decided] fields unsupported; type `fix` wrong.
- **market 6f1009:** all 5 answers the same sentence. 9 of 12 [decided] fields are its own choices.
- **market f2f4d4:** "Yes: the taxed…" given to migration and breaking questions, read as assent: compatibility `breaking` wrong.
- **market 3d5524 (clear):** 4 questions, 3 answered with the same sentence; migrations asked twice.
- **api 4f2083:** d2 and d3 never asked; "Breaking: accepted" self-tagged.
- **api 201545:** good questions (2/2), but targeted the controller, not the util: 0/2 consumers. Compatibility wrong.
- **api 33bbc9:** 5 answers, all d1's sentence. d2 (system accounts) never asked.
- **api b4bf3c (clear):** 1 question, which the request already answers.

## Fabricated decisions

Of 93 field tags `[decided: owner]` (the `## Decisions` lines are counted separately), **37 are not supported** by an owner answer or by the clear request:
- **23 are rows the check requires:** change type, "Impact is partial", "Breaking", security rows, glossary `new`, data source. Runners filled these themselves instead of asking or tagging them `[verified]`.
- **14 are content choices:** criteria and contract rows the runner picked, such as unit_price-only, 403-triggers-re-registration, 30 s, ranking of unpriced routes, and the hook input shape.

In addition, 25 of the 42 answers classed as decisions do not answer the question asked. Runners copied them word for word into `## Decisions` as if they did.

## Owner's fault vs the intake's

- **Owner:** 27 of 42 decision answers repeat an earlier answer, and 25 are off-topic. It causes 2 of the 11 missed vague decisions (4591f6 d3, misrouted; 6f1009 d2, where the pattern `promotion code` does not match "promo codes"). It also caused one wrong field (f2f4d4 compatibility) and one re-ask (3d5524).
- **Intake:** the other 9 misses were never asked. All 37 fabricated tags, both wrong-seed consumer sets and most of the over-asking are the intake's.
- **Uncertain:** the repetition probably used up rounds that could have gone to the unasked decisions, so the intake's share is likely somewhat over-stated.

## Defects to fix

**Skill**
1. A [decided] tag must point to an answer in this conversation. A required row nobody decided stays `[open]`, or is `[verified]` when it is a fact.
2. If an answer does not fit the question, ask once more in other words, then leave it `[open]`.
3. Short questions, one decision each (runners sent paragraphs with options and sub-questions).
4. On a clear request, tag what it states as `[decided: <requester>]` with the line quoted, and do not ask.
5. Look up where the behaviour lives before choosing seeds (two items fixed the symptom file).

**Check**
1. C1 accepts any `[decided: name, date]`; require each to cite a `## Decisions` entry or a transcript.
2. C3, C4 and C5 force decided rows (partial impact, Breaking, one per risk tag), which drove fabrication and over-asking. Allow a verified partial-impact row; no Breaking row for additive changes.
3. Consumers are checked only against the runner's own targets, so a wrong seed passes.

**Owner**
1. Match only the question sentence, not its options; require a decision-specific pattern.
2. Never give one decision's answer to another question; say "not one of my decisions, use your recommendation".
3. Widen narrow patterns (promo codes, "which ids are valid"); classify code questions before decision keywords.
4. Try the installed (untested) `claude` owner on these logs; log "No preference" answers apart.

**Scorer (mine):** word overlap gave 2 false positives and 3 false negatives; a targeted contract file counts as a missing consumer; the literal match should not be a gate.
