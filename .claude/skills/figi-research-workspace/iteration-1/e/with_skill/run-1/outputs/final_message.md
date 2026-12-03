The question already had an answer on disk: `research/docs-skill-format-check-js-decide.md`, researched at commit `ff3d12a` but never added to the index. It passed `check`, so I registered it without sending out a researcher.

How `docs/skill-format/check.js` decides:
- **Scope:** the check runs only on skills (agents are skipped). It covers skills changed in the range or already closed in `context.md` (lines 120 and 132).
- **What counts as a command:** a backticked span that starts with `kit `, `git `, `gh `, `cd ` or `bash `, or with a quoted `"${CLAUDE_SKILL_DIR}/` path (lines 162–163).
- **What is skipped:** a span within 40 characters after the word "never" is not checked, because that text forbids the command rather than running it (line 164).
- **Matching:** each kept span is split on `&&`. Each part must match an ask or deny rule in `kit/hooks/settings.project.json` or a `Bash(...)` grant in allowed-tools (lines 146–166).
  - A pattern ending in ` *` matches the bare command or anything starting with it plus a space.
  - A pattern ending in `*` matches any command starting with what comes before it.
  - Any other pattern must match exactly.
  - Quotes around `${CLAUDE_SKILL_DIR}` and `${CLAUDE_PROJECT_DIR}` script paths are removed on both sides before matching.
- **Result:** a command with no match is reported as "runs '...', which allowed-tools does not cover". That fails the check if the skill changed in this range; otherwise it is only recorded as a TODO (lines 101–103).

```
Research: demo
Reused: none · Re-verified: none · New: none
Recovered: docs-skill-format-check-js-decide
Registered: docs-skill-format-check-js-decide
Failed: none
Unknowns: none
Roadmap: researching
Next: /figi-plan demo
```