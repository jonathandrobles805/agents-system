# Page 10: Check the whole skill

## When to use it
Always, after the last part passes, **and again after every later change**. Parts can work alone and still fail together.

## Pieces
4 more evals, in the same format as page 4:

| Folder | Question |
|---|---|
| `evals/all-parts/` | Do all parts work together on one real request? |
| `evals/on-direct/` | Does it start on a clear request? |
| `evals/on-reworded/` | Does it start when the user uses other words? |
| `evals/off-unrelated/` | Does it stay off for a different request? |

## Steps
1. Write the 4 evals.
2. Run every eval on each model the user will use.
3. If it does not start, add the user's words to the description. If it starts too often, make the description narrower.
4. Run the final check. When it says FINISHED, ask the user to install the skill with the last command below. Claude never installs it.
5. Try it on 1 real job with the user. If something goes wrong, turn it into a new eval case, fix the skill and run everything again.
6. After the real job, ask: "Where did we wait, repeat work or fix things by hand?" Suggest the 1 change that saves the most time. The user decides.
7. Changing the skill later: work in `skill-drafts/`, update `SPEC.md` first, then the evals, then the skill. Repeat page 9 for each part you touched, then this page, and install it again.

## Blank template
Grader for `on-direct` and `on-reworded`:
```markdown
---
type: tool_used
tool: Skill
input_match: "[skill-name]"
---
```
Grader for `off-unrelated`: add `min: 0` and `max: 0`.

If the skill has a script, always add `--allow-tools Bash` at the end, as on page 9.
```bash
claude plugin eval skill-drafts/<skill-name> --model <model> --runs 3 --ablation none --no-publish
python3 .claude/skills/skill-standard/check_skill.py --final skill-drafts/<skill-name>
```
The user installs it:
```bash
mkdir -p .claude/skills && cp -R skill-drafts/<skill-name> .claude/skills/
```

## Finished example
File: `evals/off-unrelated/prompt.md`
```markdown
---
timeout_seconds: 60
max_turns: 5
allowed_tools: [Skill]
---
Write a short thank-you note to a customer.
```
File: `evals/off-unrelated/graders/result.md`
```markdown
---
type: tool_used
tool: Skill
input_match: "sales-totals"
min: 0
max: 0
---
```

## Wrong example
- Wrong: the prompt says "Use the sales-totals skill." That does not test whether it starts by itself.
- Fix: write what a user would say without knowing the skill's name.

## Can't miss
- [ ] All 4 evals pass, 3 runs each
- [ ] Tested on every model the user will use
- [ ] Tried on 1 real job
- [ ] Wasted time checked

## Proof
The final check says `PASS` and `FINISHED`, and the user approves. The skill is done.

---

[← Back: Page 9: Check the part](09-check-part.md) · [All pages](../SKILL.md)
