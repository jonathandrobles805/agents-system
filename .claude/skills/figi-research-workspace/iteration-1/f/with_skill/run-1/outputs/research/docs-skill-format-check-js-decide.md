# How check.js decides which backticked commands need an allowed-tools grant
Question: How does docs/skill-format/check.js decide which backticked commands in a skill must be granted in allowed-tools?
Date: 2026-12-01
Commit: ff3d12a

## Answer
The command check runs only for skills (not agents) that are in scope, meaning changed in the diff range or already closed in context.md (F1, F2). In the skill body it treats as a command any backticked span that starts with kit, git, gh, cd or bash plus a space, or with a quoted ${CLAUDE_SKILL_DIR}/ script path (F3). A span is skipped if the 40 characters before it end in "never" followed by optional backticked items, so forbidden commands are exempt, and plain unbackticked text is never checked (F4, F5). Each remaining span is split on &&, the quotes around a ${CLAUDE_SKILL_DIR} or ${CLAUDE_PROJECT_DIR} path are dropped, and every part must match either a Bash(...) grant in allowed-tools or an ask/deny rule in kit/hooks/settings.project.json (F6, F7, F8, F9). Matching is exact, or a prefix match when the pattern ends in *; a trailing " *" also matches the bare command (F10). An uncovered command is reported as "runs '...', which allowed-tools does not cover", and it is a failure only if the skill changed in this range; otherwise it is a TODO (F11, F12).

## Findings
1. The format checks, including the command check, loop over in-scope pieces: those changed in the range or already closed. [code: docs/skill-format/check.js:120-127]
   > `const inScope = [...SKILLS, ...AGENTS].filter((p) => changedPieces.includes(p) || closed.has(p));`
2. The allowed-tools and command checks sit inside the branch for skills only, not agents. [code: docs/skill-format/check.js:132]
   > `if (SKILLS.includes(p)) {`
3. A command is a backticked span starting with kit, git, gh, cd or bash plus a space, or a quoted ${CLAUDE_SKILL_DIR}/ path. [code: docs/skill-format/check.js:163]
   > `(?:kit|git|gh|cd|bash) [^`
4. The comment states the intent: backticked means run, 'never x' forbids it, plain text only names it. [code: docs/skill-format/check.js:162]
   > `a backticked command is one to run`
5. A span is skipped when the 40 characters before it end with "never" (case-insensitive), optionally followed by ; or , and earlier backticked items. [code: docs/skill-format/check.js:164]
   > `body.slice(Math.max(0, m.index - 40), m.index)`
6. Each matched span is split on && and each part is trimmed and unquoted before checking. [code: docs/skill-format/check.js:164]
   > `for (const c of m[1].split(/\s*&&\s*/).map((x) => unquote(x.trim())))`
7. unquote drops the double quotes around a leading ${CLAUDE_SKILL_DIR}/ or ${CLAUDE_PROJECT_DIR}/ path, on both the command and grant side. [code: docs/skill-format/check.js:157-158]
   > `const unquote = (s) => s.replace(/^"(\$\{CLAUDE_(?:SKILL|PROJECT)_DIR\}\/[^"]*)"/, "$1");`
8. Grants are the allowed-tools entries (comma-split) of the form Bash(...), with the Bash( and ) stripped. [code: docs/skill-format/check.js:146-159]
   > `const grants = tools.filter((t) => /^Bash\(.*\)$/.test(t.trim())).map((t) => unquote(t.trim().slice(5, -1)));`
9. Ask and deny rules from kit/hooks/settings.project.json also count as covering a command, since those prompt or are refused. [code: docs/skill-format/check.js:154-156]
   > `const rules = [...(perm.ask || []), ...(perm.deny || [])].map((r) => r.slice(5, -1));`
10. Pattern matching: ending in ' *' matches the bare command or any longer command with that prefix plus space; ending in '*' is a prefix match; otherwise exact equality. [code: docs/skill-format/check.js:160-161]
   > `const hit = (pat, c) => (pat.endsWith(' *') ? c === pat.slice(0, -2) || c.startsWith(pat.slice(0, -1))`
11. A command matched by neither a rule nor a grant is reported as not covered. [code: docs/skill-format/check.js:165-166]
   > `if (!rules.some((r) => hit(r, c)) && !grants.some((g) => hit(g, c)))`
12. f3 makes it a FAIL 3 only for pieces changed in this range; for others it records a TODO. [code: docs/skill-format/check.js:103]
   > `changedPieces.includes(p) ? fail(3, msg)`
13. The cited lines come from the working tree, where git status shows docs/skill-format/check.js as modified, so they may differ from commit ff3d12a. [unknown] Resolve by: run git diff ff3d12a -- docs/skill-format/check.js and compare lines 146-166.

## What I could not verify
- [unknown] Whether the uncommitted change to docs/skill-format/check.js touches the command-check lines (146-166). Resolve by: run git diff ff3d12a -- docs/skill-format/check.js.
