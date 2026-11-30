# Future Implementation Registry

Missing agents, skills, scripts and hooks only. One line each:
`- [agent|skill|script|hook] <name>: <what it must do>. Needed by: <file>.`

- [skill] zi-quick: small manual change with a branch, checks, a PR and a lane-overlap warning; designed first. Needed by: docs/skill-format/checklist.md (the 9 skills).
- [hook] settings.project.json: allow `kit lane resume *` and `kit lane stop *` so zi-run can resume and stop lanes itself. Needed by: kit/skills/zi-run/SKILL.md.
- [skill] domain skills: one skill per domain in `kit/skills/domains/<name>/`, selected by a goal's Domain (OPERATING-MODEL §3); then zi-start takes Domain from them instead of free text. Needed by: kit/skills/zi-start/SKILL.md.
- [agent] claim-checker: reads each research claim and only its cited lines with fresh context; marks it supported or unsupported, so a matching snippet that does not support the claim is caught. Needed by: kit/skills/zi-research/SKILL.md.
- [script] zi-research quality eval: about 15 questions with known answers, run on recorded inputs before and after a change; scores accuracy and the share of claims the claim-checker supports. Needed by: kit/skills/zi-research/SKILL.md.
- [hook] validate_docs.js --hook: read `stop_hook_active` and let a SubagentStop through when it is true, so a researcher that cannot fix a violation does not loop (the docs cap 8 blocks for Stop, not for SubagentStop). Needed by: kit/agents/researcher.md.
- [script] lane.js index add: escape `|` in the question and keywords, so a question with a pipe cannot break the INDEX table. Needed by: kit/skills/zi-research/SKILL.md.
- [agent] researcher: one rule for INDEX.md (it says edit only its output file, then append an INDEX row); supersede its slug's old rows as index add does. Needed by: kit/skills/zi-research/SKILL.md.
- [skill] zi-plan: more than 8 unknowns: respawn the planner to cut them to 8 or fewer instead of sending them to /zi-research. Needed by: kit/skills/zi-research/SKILL.md.
