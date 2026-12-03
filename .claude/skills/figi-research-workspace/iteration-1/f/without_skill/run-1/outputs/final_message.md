`check.js` handles this in its format check, at `docs/skill-format/check.js:154-166`. It asks two things: which backticked text in the skill body counts as a command the skill runs, and whether each of those commands is either granted in `allowed-tools` or already covered by an ask or deny rule in the project settings.

**The uncommitted change doesn't affect this.** The only edit in your working tree is a comment added as the last line of the file (`// figi case f: uncommitted edit`). The logic below reads the same in the committed version and in your working tree.

Note that `figi-research` isn't an installed skill in this session, so I answered by reading the file directly.

## 1. Which text counts as a command (line 163)

Only inline code spans in the body that match one of two forms are treated as commands:

- spans starting with `kit `, `git `, `gh `, `cd ` or `bash ` (each followed by a space);
- spans starting with `"${CLAUDE_SKILL_DIR}/…`, which is the documented way to call a script.

Anything else is ignored: unbackticked text, other commands such as `npm` or `node`, and in practice fenced code blocks. In a fenced block the opening backticks are followed by a newline, not `kit `.

The comment on line 162 states the rule: "a backticked command is one to run; 'never `x`' forbids it, and plain text only names it."

## 2. The "never" exemption (line 164)

A matched span is skipped if the 40 characters before it end with "never", an optional `;` or `,`, a space, and then zero or more other backticked spans. The match ignores case. So in "never `git push`, `git reset`", both commands are exempt. Text that forbids a command isn't treated as running it.

## 3. Splitting and normalising

- Each matched span is split on `&&`, and each part is checked separately. For example, `cd x && kit lane next-step` gives two commands. Pipes and `;` are not split.
- `unquote` (line 158) removes the quotes around a leading `"${CLAUDE_SKILL_DIR}/…"` or `"${CLAUDE_PROJECT_DIR}/…"` path. It does this on both the command side and the grant side, so `Bash("${CLAUDE_SKILL_DIR}/x" *)` matches `"${CLAUDE_SKILL_DIR}/x" arg`.

## 4. What counts as covered (lines 155-161, 165)

- **Grants:** every `Bash(...)` entry in the frontmatter's `allowed-tools`, with the `Bash(` and `)` removed and the path unquoted.
- **Rules:** every entry in `permissions.ask` and `permissions.deny` from `kit/hooks/settings.project.json`, again with `Bash(` and `)` removed. These count as covered because those commands already prompt the user or get refused. Separately, lines 150-152 make it a failure for a skill to grant an ask rule itself.
- **Matching** (`hit`, lines 160-161):
  - A pattern ending in ` *` matches the bare command exactly, or anything starting with that command plus a space. `kit lane *` matches `kit lane` and `kit lane next-step 3`.
  - A pattern ending in `*` with no space is a plain prefix match.
  - Any other pattern has to match the command exactly.

If a command matches no rule and no grant, the check reports `format: <skill> runs '<cmd>', which allowed-tools does not cover`.

## 5. When it fails versus warns

This uses `f3` (line 103):

- If the skill changed in the range being checked, the finding is a **FAIL**.
- If the skill was only closed earlier, the finding is printed as a **TODO**.

The check only runs on skills in `SKILLS` that are in scope: changed in this range, or already closed in `context.md`. Agents are not checked for this.

## Gaps worth knowing

- Line 156 removes the first five and last one characters of every ask and deny rule, assuming each one is `Bash(...)`. A rule for another tool, such as `Read(...)`, would turn into a meaningless pattern. It wouldn't cause a failure, but it would never match anything.
- A command reached through `;`, `|`, `$(…)`, or a fenced block isn't detected.
- Commands that start with anything other than the five listed prefixes aren't detected. A body that tells the agent to run `node …` or `npm …` won't be checked.
- The "never" exemption only looks back 40 characters. A long list after "never" can push later items out of that window, and they'd then be checked as commands.