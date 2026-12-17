# Triage report, final (run 5, vs labels-v2): verdict FAIL, narrowly (agreement 77%, under-triage 6.7%)

Invariants all pass and lane 3 is 1/30. The spread gate is dropped as not applicable.

| Check | Run 4 | Run 5 as labelled | Run 5, break items relabelled to lane 2 | Gate |
|---|---|---|---|---|
| Agreement, all 30 | 18 | 21 (70%) | 23 (77%) | >= 80%: FAIL |
| Agreement, high-confidence (18) | 14 | 15 (83%) | 16 (89%) | n/a |
| Under-triage | 7 | 4 (13%) | 2 (6.7%) | <= 5%: FAIL |

Script spread 0/8/21/1 (labels 2/8/16/4). Byte-identical reruns, `--prev` never lowering, and risk tags forcing lane >= 2 with a reviewer all pass. The two "breaking-definition" items are unleash `3a0a785f64` and vendure `9bb5750f0f`.

Remaining 9 disagreements:
- **Setup (2):** vendure `5d4206fabe` (DB + API contracts missed) and talisman `c084f33d82` (analytics contract missed). These are the two real under-triages.
- **Risk tags (2):** unleash `8ef40172b2` and talisman `25b948106a` carry false auth and migrations tags.
- **Triage rules (5):**
  - The two breaking-definition items, which are lane 2 under the factory design.
  - Talisman `226d7935c3`, where "breaking" is false on an additive nav change.
  - Talisman `be08c3cfc5` and `0f72a28315`, where partial impact lifts lane 0 to 1; the script is defensible here.
