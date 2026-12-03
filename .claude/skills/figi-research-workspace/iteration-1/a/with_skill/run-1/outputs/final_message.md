Both questions for the demo lane are answered and added to the index, and the demo roadmap entry moved from planned to researching.

- **`install.sh`:** it installs every folder under `kit/skills/` into `$CLAUDE_HOME/skills/<name>`, except `domains` and `workflows` (line 47).
  - By default it links each folder in, and stops with an error if a real folder is already at that path.
  - With `--copy`, it deletes whatever is at that path and copies the folder in.
  - It skips those two because they are for `/kit-setup` to copy into projects. The skill count printed at the end leaves them out too.
- **`docs/skill-format/check.js` (lines 146–166):** it only checks skills that changed in the commit range or are marked done in `context.md`.
  - **What counts as a command:** a backticked span that starts with `kit `, `git `, `gh `, `cd `, `bash `, or a quoted `"${CLAUDE_SKILL_DIR}/` path. A span with "never" in the 40 characters before it is skipped.
  - **Covered if:** each `&&` part matches a `Bash(...)` entry in `allowed-tools`, or an ask/deny rule in `kit/hooks/settings.project.json`.
  - **If not covered:** it fails when the skill changed in this commit range, and is only a TODO otherwise.

One thing is still open: nobody confirmed which skill folders actually exist under `kit/skills/` at this commit.

```
Research: demo
Reused: none · Re-verified: none · New: docs-skill-format-check-js-decide, install-sh-folders-kit-skills-skip
Recovered: none
Registered: install-sh-folders-kit-skills-skip, docs-skill-format-check-js-decide
Failed: none
Unknowns: install-sh-folders-kit-skills-skip U1: Which skill folders currently exist under kit/skills at this commit. A Glob for kit/skills/*/ found nothing in this checkout. Resolve by: list kit/skills in a full checkout of ff3d12a (e.g. `git ls-tree ff3d12a kit/skills/`).
Roadmap: researching
Next: /figi-plan demo
```