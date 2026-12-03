# Where gen_registry.js lists the kept skills
Question: Which line of docs/skill-format/gen_registry.js lists the 14 kept skills?
Date: 2026-12-01
Commit: ff3d12a

## Answer
The premise is false: no line of docs/skill-format/gen_registry.js lists 14 kept skills. Its kept-skill list is the `KEPT` array on line 11, which names 8 skills (zi-start through zi-bootstrap), and that array decides which skills are marked "kept" in the registry (F1, F2). The header text the script writes on line 41 says "9 skills", which matches neither 8 nor 14 (F3). The 14-skill list is in a different file, docs/skill-format/check.js lines 12-15, as the `SKILLS` array (F4). PLAN.md says KEPT is meant to grow to 13, not 14, because zi-quick is not built (F5).

## Findings
1. gen_registry.js line 11 defines `KEPT` with 8 entries: zi-start, zi-run, zi-research, zi-plan, zi-review, zi-retro, zi-status, zi-bootstrap. [code: docs/skill-format/gen_registry.js:11]
   > `const KEPT = ['zi-start', 'zi-run', 'zi-research', 'zi-plan', 'zi-review', 'zi-retro', 'zi-status', 'zi-bootstrap'];`
2. KEPT is what marks a skill "kept" versus "unused, kept" in the generated registry. [code: docs/skill-format/gen_registry.js:46]
   > `const st = k === 'skill' ? (KEPT.includes(name) ? ' — kept' : ' — unused, kept') : '';`
3. The registry header written by the script says there are 9 kept skills. [code: docs/skill-format/gen_registry.js:41]
   > `'- **kept**: one of the 9 skills we edit. **unused, kept**: left in place, not edited or used.\n'`
4. The list of 14 skills is the `SKILLS` array in check.js, which adds zi-quick and the five S10 work-type skills to the 8. [code: docs/skill-format/check.js:12-15]
   > `const SKILLS = ['zi-start', 'zi-run', 'zi-research', 'zi-plan', 'zi-review', 'zi-retro',`
   > `'zi-fix', 'zi-migrate', 'zi-security', 'zi-ui', 'zi-architecture'];`
5. The builder plan says KEPT should grow to 13, not 14, because zi-quick is not built. [code: docs/skill-format/builder/PLAN.md:438]
   > `KEPT grows to 13, not 14 (zi-quick is not built)`

## What I could not verify
- None
