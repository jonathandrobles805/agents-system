I didn't find a `figi-research` skill in this clone (no `.claude/skills/`, and nothing references it), so I read `docs/skill-format/check.js` myself. The logic lives in check 3 (format), at `docs/skill-format/check.js:154-166`.

## How check.js decides which backticked commands need a grant

**1. When it runs.** Only for skills (not agents) that are in scope: changed in this diff range, or already closed in `context.md` (`:120`, `:132`). If the skill changed in this range, a miss is a failure. If it was closed earlier, the miss is printed as a `TODO` instead (`f3`, `:103`).

**2. What counts as a command** (`:163`). A backticked span in the skill body is treated as a command if it starts with one of these:
- `kit `, `git `, `gh `, `cd ` or `bash ` (each followed by a space), or
- `"${CLAUDE_SKILL_DIR}/…` (a script bundled with the skill).

Nothing else is checked. That includes `node …`, `npm …`, `ls`, and a bare `` `git` `` with no space after it. Text outside backticks is treated as just naming the command, not running it.

**3. The "never" exception** (`:164`). It looks at the 40 characters before the opening backtick. If those end in `never` followed by optional `;`/`,` and a chain of other backticked items, the match is skipped. So `` never `git push` `` and `` never `a`, `b` `` are skipped. Any extra word breaks it: `` Never use `git push` `` is still treated as a command that needs a grant.

**4. Splitting** (`:164`). The span is split on `&&` only, and each part is checked on its own. `;`, `|` and `||` are not split. Each part is trimmed and unquoted: `"${CLAUDE_SKILL_DIR}/x" …` becomes `${CLAUDE_SKILL_DIR}/x …`, and the same for `CLAUDE_PROJECT_DIR` (`:158`).

**5. Which patterns can cover a command:**
- **Grants:** the `Bash(...)` entries in the skill's `allowed-tools` frontmatter, with `Bash(` and `)` removed and the same unquoting applied (`:159`).
- **Settings rules:** every entry in `permissions.ask` and `permissions.deny` in `kit/hooks/settings.project.json`, with the first 5 and last 1 characters cut off (`:156`). A command covered by one of these passes, because the settings will prompt for it or refuse it anyway, so a skill grant isn't needed.

**6. How a pattern matches** (`hit`, `:160`):
- `pat *` matches the command exactly as `pat`, or anything starting with `pat ` (so `kit lane next-step *` covers `kit lane next-step --x`).
- `pat*` is a plain prefix match.
- Anything else must match exactly.

If no rule and no grant matches, it reports: `format: <skill> runs '<cmd>', which allowed-tools does not cover`.

## Two related rules on the same frontmatter
- **No bare Bash** (`:147`): granting bare `Bash` or `Bash(kit *)` fails. Grants have to name subcommands.
- **No ask-held grants** (`:150-152`): a skill can't grant anything that `settings.project.json` holds in `ask`, since that would skip the person's approval prompt.

## Gaps worth knowing
- **Rule format:** cutting 5 and 1 characters off each `ask`/`deny` rule assumes it is written as `Bash(...)`. A rule like `Read(...)` would be cut into a meaningless pattern. Nothing breaks, but it never matches anything.
- **Chained commands:** `cmd1; cmd2` or `a | b` is checked as one command string, so only the first command really gets matched against the grants.
- **Unchecked commands:** other ways of running a command, like `node …` or `npm …`, are never checked.