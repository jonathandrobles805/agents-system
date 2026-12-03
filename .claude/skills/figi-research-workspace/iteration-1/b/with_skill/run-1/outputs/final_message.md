Both questions are answered and saved to research/. Both files passed the evidence check and are now in the index.

**Skill description length and compaction** (`research/maximum-length-skill-description.md`)
- **Description length:** Anthropic's skill best-practices page caps a skill's `description` at 1,024 characters. It must also be non-empty and can't contain XML tags.
- **After compaction:** Claude Code re-attaches the latest call of each skill used in the session and keeps the first 5,000 tokens of each one.
  - All re-attached skills share one 25,000-token budget, which goes to the most recently called skills first.
  - Older skills can be dropped completely.
  - The docs therefore say to put the most important instructions near the top of SKILL.md.

**The 14 kept skills** (`research/line-docs-skill-format-gen-registry-js.md`)
- No line in `docs/skill-format/gen_registry.js` lists 14 skills.
- **`gen_registry.js` line 11:** the `KEPT` array holds 8 skills. Line 41 writes "9 skills" into its heading, which matches neither count.
- **The 14 are elsewhere:** they are in the `SKILLS` array of `docs/skill-format/check.js`, lines 12–15.
- **Planned change:** `docs/skill-format/builder/PLAN.md` line 438 says `KEPT` should grow to 13, not 14, because zi-quick hasn't been built yet.

```
Research: skills-docs
Reused: none · Re-verified: none · New: maximum-length-skill-description, line-docs-skill-format-gen-registry-js
Recovered: none
Registered: line-docs-skill-format-gen-registry-js, maximum-length-skill-description
Failed: none
Unknowns: none
Roadmap: skipped: topic
Next: none: a topic
```