# Checker: what PASS means

`check_skill.py` checks the structure. PASS does **not** mean the skill does its job well. The evals and your review show that.

## What it checks

| File | It fails when |
|---|---|
| `SPEC.md` | A section or card line is empty, a vague word is used, a "must never" has nothing to stop it, an unknown has no answer, or 3 or more parts are called easy |
| Hard skills | Research has no sources or no "What do others use" answer, the architecture has no summary table or a phase has no diagram, `PROGRESS.md` has no next step, or another AI hasn't passed the plan |
| Evals | A part has fewer than 3, or one has no time limit or grader |
| `SKILL.md` | A heading is missing, empty or out of order, the name doesn't match the folder, "Use" is missing from the description, it has 500 lines or more, or a file it mentions doesn't exist |
| Scripts | One has no normal, bad or edge test, a test has no note about what it catches, or the tests fail or take over 60 seconds |
| Folder | A file isn't in Allowed files |
| `--final` only | A part or whole-skill eval is missing, or has no 3-run pass since the last change |

## What it can't check

- If the plan is a good idea
- If a test covers the whole promise
- If the evals ask the right questions

The reviewer on page 9 and the user check these.

## How to run it

```bash
python3 .claude/skills/skill-standard/check_skill.py skill-drafts/<skill-name>
python3 .claude/skills/skill-standard/check_skill.py --final skill-drafts/<skill-name>
```

It needs `pytest`. On a Mac, run `brew install pytest`. In Claude Code, the hook starts when you use `/skill-standard`, and also runs the first command when Claude stops.

---

[All pages](../SKILL.md)
