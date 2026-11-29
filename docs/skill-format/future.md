# Future Implementation Registry

Missing agents, skills, scripts and hooks only. One line each:
`- [agent|skill|script|hook] <name>: <what it must do>. Needed by: <file>.`

- [skill] zi-quick: small manual change with a branch, checks, a PR and a lane-overlap warning; designed first. Needed by: docs/skill-format/checklist.md (the 9 skills).
- [hook] settings.project.json: allow `kit lane resume *` and `kit lane stop *` so zi-run can resume and stop lanes itself. Needed by: kit/skills/zi-run/SKILL.md.
- [skill] domain skills: one skill per domain in `kit/skills/domains/<name>/`, selected by a goal's Domain (OPERATING-MODEL §3); then zi-start takes Domain from them instead of free text. Needed by: kit/skills/zi-start/SKILL.md.
