# Skill checklist

Every skill we edit follows this. Sources: Anthropic's guide ([anthropic-guide.md](anthropic-guide.md))
and our decisions ([decisions.md](decisions.md)).

## The rule
Claude checks dependencies before every change, keeps every affected file aligned, records missing
agents, skills, scripts and hooks in future.md, and validates everything before closing. This applies
to every skill, one at a time.

## Shape

Every skill:

```markdown
---
name: zi-<name>
description: "<What it does, third person>. Use when <triggers>."
argument-hint: "<args>"
allowed-tools: <only what it uses>
---

# <Title>

Run: $ARGUMENTS

## Rules
## Steps
## Output
## Example
```

Orchestrators (zi-run) add, after Rules:

```markdown
## Workflow
- [ ] 1. <exact kit command>; read <fields>.
- [ ] 2. Do that stage's step.
- [ ] 3. Repeat until a stop.
```

and give each stage its own `### N. <Stage>` under Steps. `resume`, `stop` and `queue` get their own
`##` sections when the skill has them.

## Anthropic's guide
- [ ] `name`: lowercase, digits, hyphens; at most 64 characters; matches the folder; no `claude` or `anthropic`.
- [ ] `description`: third person; what it does and when to use it, with key terms.
- [ ] Body under 500 lines and about 5k tokens.
- [ ] Only what Claude doesn't already know (S4).
- [ ] Fragile steps get the exact command; Claude judges only where no script exists (S5).
- [ ] Numbered steps; a copyable checklist only for complex workflows.
- [ ] Feedback loops written as a step: run the check, fix, repeat; go on only when it passes.
- [ ] One word per concept (e.g. "lane", never "feature").
- [ ] A default plus one escape hatch, not a list of options.
- [ ] No time-sensitive text.
- [ ] Nothing undefined: every command, path, agent and decision number is named or linked.
- [ ] Every failure and unexpected result has a stop or a next action; every loop has a limit.
- [ ] One input → output example.
- [ ] At least 3 evals per skill.

## Our rules
- [ ] Close every skill: regenerate the registry (`node docs/skill-format/gen_registry.js`), add its
  `· Done:` line to context.md, add missing items to future.md, then `bash docs/skill-format/check.sh`.
  A failing check means the skill is not done.
- [ ] Lines at most 100 characters (S8).
- [ ] Every `kit lane` command and every approval and merge rule stays word for word unless the owner approves a change (S8).
- [ ] Uses only the 9 skills: zi-start, zi-run, zi-research, zi-plan, zi-review, zi-retro, zi-status, zi-bootstrap, zi-quick.
