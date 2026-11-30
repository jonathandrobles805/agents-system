# Skill checklist

Every zi skill we write or edit meets this. Sources: [anthropic-guide.md](anthropic-guide.md)
(Anthropic's Overview, Best practices and Enterprise pages) and [decisions.md](decisions.md).

**(auto)**: `check.sh` fails on it. **(review)**: someone other than the author checks it.
A passing `check.sh` proves the text, not the behaviour; evals and a real run prove that.

## Shape

```markdown
---
name: zi-<name>
description: "<What it does, third person>. Use when <triggers>. Not for <case> (use zi-<other>)."
argument-hint: "<args>"
allowed-tools: <only what it uses; Bash as exact subcommands: Bash(kit lane next-step *)>
---

# <Title>

Requires: <surface, e.g. Claude Code>. Needs: <tools, each with a check command>.

Run: $ARGUMENTS

## Rules
## Steps
## Output
## Example
```

More than 5 steps, or any step that cannot be undone: add `## Workflow` after Rules, a checklist
Claude copies and ticks. Orchestrators give each stage its own `### <stage>` under Steps.

## Frontmatter
- [ ] (auto) `name`: matches the folder; starts `zi-`; lowercase, digits, hyphens; ≤ 64
  characters; no `claude` or `anthropic`.
- [ ] (auto) `description`: ≤ 1,024 characters; no XML tags; has "Use when" and "Not for".
- [ ] (review) `description`: third person, key terms, and no overlap with a sibling skill.
- [ ] (auto) `allowed-tools`: present; no bare `Bash`, no `Bash(kit *)`. It grants without a
  prompt and blocks nothing: bans go in the settings' deny rules. Never list a command the
  settings hold in `ask` (`kit lane merge`, `signoff`, `resolve`, `resume-all`); the docs do
  not say whether a skill grant beats an ask rule, so leave the human's commands out.
  A bundled script is granted the documented way, `Bash("${CLAUDE_SKILL_DIR}/scripts/<name>" *)`, and run as `"${CLAUDE_SKILL_DIR}/scripts/<name>" <args>`.
- [ ] (auto) Every command the body runs is covered by `allowed-tools`, each part of a
  compound command too, except those the settings hold in `ask` or `deny`.
  Backticks mark a command to run; a command another skill runs is named in plain text.

## Content
- [ ] (auto) Body under 500 lines and about 5k tokens; body lines ≤ 100 characters (S8).
  Exempt: frontmatter `description` and `allowed-tools`, which the parser needs on one line
  (`kit/scripts/arch_manifest.js`, `frontmatter()`); never fold them.
- [ ] (review) Only what Claude does not already know (S4).
- [ ] (review) Freedom fits fragility: a fragile step gives the exact command and says
  "do not change it or add flags" (S5); judgement only where no script decides.
- [ ] (review) Numbered steps. One default plus one escape hatch, never a menu.
- [ ] (auto) Banned words: "feature" for a lane (the work type `feature` aside).
- [ ] (review) One word per concept throughout; each term defined or linked.
- [ ] (auto) Nothing time-sensitive: no dates, issue numbers or "not built yet" as rules.
- [ ] (auto) Every path, `S<n>` and `/zi-*` it names exists; `/zi-*` is one of the 14.
- [ ] (auto) Forward slashes in every path.
- [ ] (review) Every value it writes has a source: asked, read or computed.
- [ ] (review) No two steps contradict.
- [ ] (review) Every failure has a stop or a next action. Every loop runs the check, fixes,
  repeats at most N times, goes on only when it passes, else stops and shows what is left.
- [ ] (review) Before a push, merge or delete it shows every value it will write and gets a yes.
- [ ] (review) The example follows the Steps exactly; Claude copies examples over rules.
- [ ] (review) MCP tools named in full: `Server:tool_name`.

## Reference files and scripts
- [ ] (review) Reference files one level deep from SKILL.md; over 100 lines: a table of contents.
- [ ] (review) Says whether to run each script or read it.
- [ ] (review) A script handles its own errors, prints the fix, and justifies each constant.

## Evals
- [ ] (auto) `docs/skill-format/evals/<skill>.json`: 3–5 cases, at least one `trigger`, one
  `no-trigger` (a sibling skill's request) and one `ambiguous`; each with `expected` and a
  no-skill `baseline`.
- [ ] (review) Pass on Haiku, Sonnet and Opus; results recorded with the date.
- [ ] (review) After any change, rerun and compare with the last results.

## Security and release
- [ ] (auto) No secrets; no URL outside `github.com`, `platform.claude.com`, `code.claude.com`.
- [ ] (review) Every command and network call serves the skill's purpose.
- [ ] (review) Reviewed by someone other than the author.
- [ ] (auto) Registry entry: purpose, owner, version, dependencies, last eval date and result.

## Our rules
- [ ] (auto) Every `kit lane` command and flag stays, or is named in future.md (S8). Approval
  and merge rules stay word for word unless the owner approves a change.
- [ ] (auto) Names or invokes only the 14 skills: zi-start, zi-run, zi-research, zi-plan,
  zi-review, zi-retro, zi-status, zi-bootstrap, zi-quick, and the work types zi-fix, zi-migrate,
  zi-security, zi-ui, zi-architecture (S10). A need for another goes to future.md.
- [ ] (auto) Close each skill: `node docs/skill-format/gen_registry.js`, its `· Done:` line in
  context.md, missing items in future.md, then `bash docs/skill-format/check.sh`.
  A failing check means the skill is not done.
