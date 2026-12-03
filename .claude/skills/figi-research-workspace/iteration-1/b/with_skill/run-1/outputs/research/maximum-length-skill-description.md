# Skill description length limit and post-compaction skill retention
Question: What is the maximum length of a skill description in Anthropic's Agent Skills best practices, and how much of an invoked skill does Claude Code keep after compaction?
Date: 2026-12-01
Commit: ff3d12a

## Answer
Anthropic's skill authoring best practices cap the `description` field at 1,024 characters; it must also be non-empty and contain no XML tags (F1, F2). After auto-compaction, Claude Code re-attaches the most recent invocation of each skill and keeps the first 5,000 tokens of each (F3). All re-attached skills share a combined budget of 25,000 tokens, filled from the most recently invoked skill, so older skills can be dropped entirely (F4). Because only the start of a skill may survive, the docs advise putting the most important instructions near the top of SKILL.md (F5).

## Findings
1. The best practices page limits the skill description to 1,024 characters. [docs: https://docs.claude.com/en/docs/agents-and-tools/agent-skills/best-practices]
   > "Maximum 1,024 characters"
2. The same page summarizes the description requirements as max 1,024 characters, non-empty, no XML tags. [docs: https://docs.claude.com/en/docs/agents-and-tools/agent-skills/best-practices]
   > "description: Maximum 1,024 characters, non-empty, no XML tags"
3. After compaction, Claude Code re-attaches the most recent invocation of each skill, keeping its first 5,000 tokens. [docs: https://code.claude.com/docs/en/skills]
   > "Claude Code re-attaches the most recent invocation of each skill after the summary, keeping the first 5,000 tokens of each."
4. Re-attached skills share a combined 25,000-token budget, filled from the most recent skill, so older skills can be dropped. [docs: https://code.claude.com/docs/en/skills]
   > "Re-attached skills share a combined budget of 25,000 tokens."
5. The Claude Code docs advise putting the most important instructions near the top of SKILL.md because only the start may be kept. [docs: https://code.claude.com/docs/en/skills]
   > "After compaction, Claude Code can keep only the start of an invoked skill, so put the most important instructions near the top of SKILL.md."

## What I could not verify
- None
