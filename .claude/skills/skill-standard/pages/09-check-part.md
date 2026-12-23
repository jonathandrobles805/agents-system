# Page 9: Check the part

## When to use it
Every part, after building it.

## Pieces
4 checks, in this order: checker, evals, reviewer, user.

## Steps
1. Run the checker. Fix one cause at a time until it says PASS.
2. Tell the user that evals count toward their plan usage. Then run them. This compares the results with and without the skill.
3. Start a fresh agent. Give it only `SPEC.md` and the finished files. Ask: "Which rules are broken? Quote the line and the rule."
4. Fix what it found. If you changed a file, repeat from step 1.
5. Show the user the report below. Then stop until they say "next".

## Blank template
```bash
python3 .claude/skills/skill-standard/check_skill.py .claude/skills/<skill-name>
claude plugin eval .claude/skills/<skill-name> --case "partN-*" --runs 1 --ablation with-without --no-publish
```
If a case needs Bash, Write or Edit, add `--allow-tools Bash` (or the others) at the end.

```markdown
Part N: [name]
- Checker: [paste the output]
- Evals: [paste the table]
- Better than without the skill? [yes or no, with both scores]
- Reviewer: [each problem and its fix, or "none found"]
- Not checked: [anything skipped, and why]
```

## Finished example
The numbers here are only an example. Always paste the real ones.
```markdown
Part 1: Add up sales
- Checker: PASS: sales-totals (part 1 of 2)
- Evals: normal 1.00, edge 1.00, must-not 1.00
- Better than without the skill? Yes: 1.00 with, 0.67 without
- Reviewer: none found
- Not checked: nothing
```

## Wrong example
- Wrong: "All evals pass" with no output.
- Fix: paste the output. If they did not run, write "evals not run" and why.

## Can't miss
- [ ] Real output, not a summary
- [ ] The reviewer did not build the part
- [ ] The same failure twice: stop and tell the user

## Proof
The user says "next". If parts are left, go to page 4 for the next one. If not, go to page 10.

---

[← Back: Page 8: Extra files](08-extra-files.md) · [All pages](../SKILL.md) · [Next: Page 10: Check the whole skill →](10-check-skill.md)
