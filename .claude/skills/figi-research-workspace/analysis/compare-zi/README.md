# Step 1: zi-research vs figi-research, section map

Files: 1a-skill.md (SKILL.md vs SKILL.md, 85 rows), 1b-agent.md (researcher agents + templates, 69 rows),
1c-plumbing.md (zi scripts vs figi.py commands, 13 rows + unmatched zi functions). Mapped by Haiku agents (BRIEF.txt).

Verification by the orchestrator, 2026-12-02:
- 1a: every quoted `zi:N` / `figi:N` line checked by script: 122 exact, 12 differ only by markdown `\|` escaping or a
  quote that wraps onto the next line, 1 off by one line (row 86, fixed to figi:113).
- 1a row 43 resolved: figi's "never write INDEX.md" rule lives in figi-researcher.md:40-41 and hook-pre, not in SKILL.md.
- 1b row 9 checked: correct (zi's Read guard is row 8).
- 1c reply said zi caps unknowns at 3 vs figi at 8: those are different limits (3 = planner budget, lane.js:1825;
  zi-research itself stops above 8 spec unknowns, SKILL.md:51-53). Not in the table; noted here.
- Not yet verified: 1b and 1c quotes line by line (step 4 of the plan).
