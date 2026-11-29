# Skill checklist

Every skill we edit follows this. It is Anthropic's skill guidance plus our rules.

## The rule
Claude checks dependencies before every change, keeps every affected file aligned, records missing agents, skills, scripts and hooks in future.md, and validates everything before closing. This applies to every skill, one at a time.

## Anthropic's guidance
Full notes: [anthropic-guide.md](anthropic-guide.md).
- [ ] Frontmatter: `name` (lowercase, hyphens, matches the folder) and `description`.
- [ ] Description says what the skill does and when to use it, with trigger phrases.
- [ ] Steps in imperative form; one short reason for each rule that isn't obvious.
- [ ] Under 500 lines; detail lives in the files it points to.
- [ ] Nothing undefined: every command, path, agent and decision number is named or linked.
- [ ] Every failure and unexpected result has a stop or a next action.
- [ ] Loops have a limit.
- [ ] Output template and one example.

## Our rules
- [ ] Every `kit lane` command and every approval and merge rule stays word for word unless the human approves a change.
- [ ] Uses only the 9 skills: zi-start, zi-run, zi-research, zi-plan, zi-review, zi-retro, zi-status, zi-bootstrap, zi-quick.
