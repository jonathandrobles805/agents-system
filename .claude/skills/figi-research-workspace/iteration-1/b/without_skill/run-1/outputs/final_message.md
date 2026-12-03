**1. Skill description length and what survives compaction**

- **Description length:** at most **1,024 characters**. It also can't be empty and can't contain XML tags. The Agent Skills best-practices page says this twice: "Maximum 1,024 characters" ([platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)).
- **After compaction:** Claude Code re-attaches the most recent invocation of each skill after the summary and keeps **the first 5,000 tokens of each**. All re-attached skills share a **25,000-token budget**. It fills that budget starting with the most recently invoked skill, so older skills "can be dropped entirely" ([code.claude.com/docs/en/skills](https://code.claude.com/docs/en/skills), "Skill content lifecycle"). In practice, put the most important instructions near the top of SKILL.md.
- **A separate limit, not the same thing:** Claude Code's skill listing cuts `description` plus `when_to_use` off at 1,536 characters.

**2. The kept-skills line in `gen_registry.js`**

It's **line 11** (`docs/skill-format/gen_registry.js:11`), but it doesn't list 14 skills:

```js
const KEPT = ['zi-start', 'zi-run', 'zi-research', 'zi-plan', 'zi-review', 'zi-retro', 'zi-status', 'zi-bootstrap'];
```

That's **8 skills**. Three sources in the repo now disagree:
- The array holds 8 names.
- Line 41 of the same file calls them "the 9 skills we edit."
- Commit 41b0bda says "14 in all."

The array also still names `zi-research`, which commit 7367377 removed. So `KEPT` looks out of date and doesn't yet reflect the 14-skill decision.

There's no `figi-research` skill in this session, so I looked these up myself: I read the file directly and fetched the docs pages.