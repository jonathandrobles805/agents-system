# Locate run 4: FAIL (focus passes; recall and lines fail)

Byte-identical on 30 items; 0 errors; 0 invariant violations.

| Metric | Gate | R1 | R2 | R3 | R4 |
|---|---|---|---|---|---|
| Strict recall | >= 0.9 | 0.466 | 0.776 | 0.845 | 0.638 |
| Any-class recall | = 1 | 0.560 | 0.862 | 0.862 | 0.862 |
| Line overlap | >= 0.8 | 0.27 | 0.39 | 0.51 | 0.51 |
| Focus median | <= 3 | invalid | 10.0 | 19.9 | 2.37 |

Recall at fixed list size (first 3x truth-count Must/Should entries): 0.621, against 0.638 uncapped.

Focus: max 24.3; 9 of 30 over 3x. Named-by-goal: median 0.5, max 6.0, 2 over. Rest: median 1.2, max 24.0, 4 over.

Top misses (42 strict; 16 No impact or absent):
1. 20 Verify only, over the Should budget (many named in the goal).
2. 9 absent.
3. 7 No impact, blast radius.
4. 6 Verify only, linked to a target, none of its symbols used.
