# Does the pipeline already do the six research stages?

Checked by hand on 2026-12-02 (lab/skill-test 271bfa4; deleted files read at 7367377^).
Reader notes: 1-zi-research.md, 2-skills-agents.md, 3-scripts.md, 4-prior-analyses.md (Haiku). Only lines quoted below were re-read by hand.
S = a script enforces it, I = an instruction only.

| Stage | Pipeline now (lab) | Pipeline before the lab deletion (zi-research@7367377^) | figi-research |
|---|---|---|---|
| S1 Scan | NOT FOUND as research. The planner reads INDEX, ARCHITECTURE, DESIGN, LESSONS before writing (planner.md:24-28) [I] | PARTLY: one WebSearch, top 5, only when it must derive questions (zi-research SKILL.md:55) [I]; index lookup after the questions exist (:64) [S] | Same as before: one WebSearch in derive mode (SKILL.md:52-53) [I]; lookup [S] |
| S2 Plan | PARTLY: the planner writes [unknown] + Resolve by (planner.md:42) [I]; `kit lane unknowns` counts them, 0 / 1-3 / >3 (lane.js:1851) [S]; zi-run's research step "Write no questions" (zi-run SKILL.md:67) | PARTLY: writes 2 to 4 questions from the goal (:55); more than 4 stops (:60) [I]; never splits a question into sub-questions | PARTLY: questions parsed and capped [S]; derived questions [I]; no sub-questions |
| S3 Gather | NOT FOUND: zi-plan step 2b spawns a `researcher` per unknown (zi-plan SKILL.md:27), but kit/agents/researcher.md is deleted; notBuilt() refuses any work type that names a missing agent (lane.js:1897-1910) [S] | PARTLY: researchers spawned "all in one turn, in parallel" (:79) [I]; a page fetched in the last 30 days is reused (fetch.js:7-8, SOURCE_FRESH_DAYS = 30 at :78) [S]; the researcher also has WebFetch, which bypasses that cache (researcher.md:4) | PARTLY: parallel spawn [I]; saved copies per slug only, no shared cache |
| S4 Rank / filter | NOT FOUND (MAX_UNKNOWNS = 3 is a count cap, not ranking) | PARTLY: fetch.js size and time limits (LIMITS at :40, 30 s per request :45) [S]; no relevance ranking or filtering | NOT FOUND: no size limit, no ranking |
| S5 Deeper | PARTLY, at pipeline level: planner → unknowns → one researcher per item → planner again (zi-plan:27) [I], with no cap on rounds; >3 unknowns sends the lane back to research (lane.js:1858) [S] | NOT FOUND: "Do not widen the question. If answering needs a second question, write it under 'What I could not verify'" (researcher.md:39) | NOT FOUND: unknowns are reported, never followed |
| S6 Write / synthesize | PARTLY: the planner folds every research file into the spec (planner.md:26, "every research file for this topic") [I] | PARTLY: one file per question plus an INDEX row; no merge | PARTLY: same as before |

## Other facts found on the way (verified)
- research_width (feature.json, architecture.json, investigation.json, refactor.json) is read by no script, now or at 7367377^ (grep of kit/scripts and kit/bin, and git grep at 7367377^, both empty).
- In this lab, /zi-research and researcher are still named by zi-run (SKILL.md:67) and zi-plan (SKILL.md:27), but both were deleted; lanes whose profile names `researcher` are refused by notBuilt() (lane.js:1897-1910).

## What this means for the split
- Already in the pipeline, around the researcher: Plan (the planner raises the unknowns, a script counts them), Deeper (the planner-researcher loop in zi-plan 2b) and Synthesize (the planner writes the spec from the research).
- Done by no part, before or now: Scan before planning, sub-question splitting, a shared cache across workers, relevance ranking or filtering, and follow-up from inside one answer.
