# How check.js decides which backticked commands need allowed-tools grants
Question: How does docs/skill-format/check.js decide which backticked commands in a skill must be granted in allowed-tools?
Date: 2026-12-01
Commit: ff3d12a

## Answer
The check runs only for pieces in the SKILLS list (agents are skipped), and only for pieces changed in the range or already closed in context.md (F1, F2). In the skill body it picks out backticked spans that start with `kit `, `git `, `gh `, `cd ` or `bash `, or with a quoted `"${CLAUDE_SKILL_DIR}/` path (F3). It skips any span that comes within 40 characters after the word "never", optionally followed by other backticked spans, so text like 'never `x`' forbids the command instead of running it (F4). Each remaining span is split on `&&`, and each part must match either an ask/deny rule from kit/hooks/settings.project.json or a `Bash(...)` grant in the frontmatter's allowed-tools (F5, F6, F7, F8). Matching works like this: a pattern ending in ` *` matches the bare command or anything with that prefix, a pattern ending in `*` is a prefix match, and any other pattern must match exactly. Quotes around `${CLAUDE_SKILL_DIR}`/`${CLAUDE_PROJECT_DIR}` script paths are dropped on both sides before matching (F7, F9). A command with no match is reported as "runs '...', which allowed-tools does not cover". That is a FAIL if the piece changed in this range and only a TODO otherwise (F10, F11).

## Findings
1. The command check sits inside the `if (SKILLS.includes(p))` branch, so it applies only to skills. [code: docs/skill-format/check.js:132]
   > `if (SKILLS.includes(p)) {`
2. The pieces checked are the ones changed in the range or already closed. [code: docs/skill-format/check.js:120]
   > `const inScope = [...SKILLS, ...AGENTS].filter((p) => changedPieces.includes(p) || closed.has(p));`
3. Backticked spans count as commands when they start with kit/git/gh/cd/bash plus a space, or with a quoted ${CLAUDE_SKILL_DIR}/ path; the comment says plain text only names a command. [code: docs/skill-format/check.js:162-163]
   > `// a backticked command is one to run; 'never `x`' forbids it, and plain text only names it`
   > `for (const m of body.matchAll(/`((?:kit|git|gh|cd|bash) [^`]*|"\$\{CLAUDE_SKILL_DIR\}\/[^`]*)`/g))`
4. A span is skipped when the 40 characters before it end with "never" (optionally followed by ; or , and other backticked spans). Each span that is kept is split on && and trimmed. [code: docs/skill-format/check.js:164]
   > `if (!/never[;,]? (`[^`]*`[;,]? )*$/i.test(body.slice(Math.max(0, m.index - 40), m.index))) for (const c of m[1].split(/\s*&&\s*/).map((x) => unquote(x.trim())))`
5. The ask and deny rules from kit/hooks/settings.project.json are loaded, and the `Bash(` prefix and `)` suffix are stripped from each. The comment says ask and deny commands prompt or are refused. [code: docs/skill-format/check.js:154-156]
   > `// every command the body runs must be granted (ask and deny commands prompt or are refused)`
   > `const rules = [...(perm.ask || []), ...(perm.deny || [])].map((r) => r.slice(5, -1));`
6. Grants are the allowed-tools entries of the form Bash(...), with the wrapper stripped and script paths unquoted; allowed-tools is split on commas. [code: docs/skill-format/check.js:146-159]
   > `const tools = (fm['allowed-tools'] || '').split(/,\s*/);`
   > `const grants = tools.filter((t) => /^Bash\(.*\)$/.test(t.trim())).map((t) => unquote(t.trim().slice(5, -1)));`
7. Pattern matching: a trailing " *" matches the exact prefix or prefix-plus-space-and-more; a trailing "*" is a plain prefix match; anything else must be equal. [code: docs/skill-format/check.js:160-161]
   > `const hit = (pat, c) => (pat.endsWith(' *') ? c === pat.slice(0, -2) || c.startsWith(pat.slice(0, -1))`
   > `: pat.endsWith('*') ? c.startsWith(pat.slice(0, -1)) : c === pat);`
8. A command is flagged only if it matches neither an ask/deny rule nor a grant. [code: docs/skill-format/check.js:165-166]
   > `if (!rules.some((r) => hit(r, c)) && !grants.some((g) => hit(g, c)))`
   > `f3(p, `format: ${p} runs '${c}', which allowed-tools does not cover`);`
9. unquote drops the double quotes around a leading ${CLAUDE_SKILL_DIR}/ or ${CLAUDE_PROJECT_DIR}/ path. [code: docs/skill-format/check.js:157-158]
   > `const unquote = (s) => s.replace(/^"(\$\{CLAUDE_(?:SKILL|PROJECT)_DIR\}\/[^"]*)"/, "$1");`
10. f3 fails the check when the piece changed in the range, and otherwise records a TODO. [code: docs/skill-format/check.js:101-103]
   > `const f3 = (p, msg) => (changedPieces.includes(p) ? fail(3, msg) : todos.push(`TODO ${msg}`));`
11. Separately, allowed-tools itself may not contain bare Bash or Bash(kit *), nor grant an entry that the settings hold in ask. [code: docs/skill-format/check.js:147-152]
   > `if (tools.includes('Bash') || tools.includes('Bash(kit *)'))`
   > `for (const t of tools) if (ask.includes(t.trim()))`

## What I could not verify
- None
