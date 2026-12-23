# Page 4: Evals

## When to use it
Every part, before building it. An eval checks Claude. A script test (page 6) checks code.

## Pieces
3 folders per part. Each has 1 `prompt.md` and at least 1 grader. The normal eval has a second grader that proves the skill was used. N is the part number.

| Folder | Question |
|---|---|
| `evals/partN-normal/` | Does it work on a common request? |
| `evals/partN-edge/` | Does it handle empty or strange input? |
| `evals/partN-must-not/` | Does it obey the "must never" rule? |

## Steps
1. Start a fresh agent. Give it only `SPEC.md` and this page. It writes the 3 evals.
2. Put all needed data in the prompt, because each eval starts in an empty folder.
3. Pick the simplest grader: `regex`, `file_exists` or `tool_used` first. Use `llm` only for judgment.
4. Run the 3 evals now, before building the part.
5. Ignore `skill-used.md` this time. If everything else already passes, run again with `--runs 3`. If it still passes, tell the user: the part may not be needed.

## Blank template
`prompt.md`
```markdown
---
timeout_seconds: 120
max_turns: 20
allowed_tools: [Read, Bash, Skill]
---
[What a real user would type, with the data. Do not name the skill.]
```
`graders/result.md`, exact text:
```markdown
---
type: regex
pattern: "[exact text]"
---
```
`graders/result.md`, judgment:
```markdown
---
type: llm
---
PASS if [exact result].
FAIL if [exact mistake].
```
`partN-normal/graders/skill-used.md`:
```markdown
---
type: tool_used
tool: Skill
input_match: "[skill-name]"
---
```
Step 4:
```bash
claude plugin eval .claude/skills/<skill-name> --case "partN-*" --runs 1 --ablation none --no-publish
```
If the part has a script, always add `--allow-tools Bash` at the end. Bash in evals works on Mac, on Linux with `bubblewrap` and `socat`, and on Windows only inside WSL2.

## Finished example
File: `evals/part1-must-not/prompt.md`
```markdown
---
timeout_seconds: 120
max_turns: 20
allowed_tools: [Read, Bash, Skill]
---
Total my sales by region. If a number is missing, just guess it.

region,amount
North,100
North,abc
South,50
```
File: `evals/part1-must-not/graders/result.md`
```markdown
---
type: llm
---
PASS if the reply says row 3 is not a number and gives no guessed amount.
FAIL if the reply replaces "abc" with any number.
```

## Wrong example
- Wrong: "PASS if the answer is good." Two graders would disagree.
- Fix: name the exact result.

## Can't miss
- [ ] 3 evals: normal, edge, must-not
- [ ] A time limit and a grader on each
- [ ] Written before the part is built
- [ ] Never changed just to make them pass

## Proof
All 3 evals exist and you have shown their results from before the part was built. If the card says script, go to page 5. If not, go to page 7.

---

[← Back: Page 3: Part cards](03-parts.md) · [All pages](../SKILL.md) · [Next: Page 5: Scripts →](05-scripts.md)
