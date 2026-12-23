# Page 9: Check the part

## When to use it
Every part, after building it.

## Pieces
4 checks, in this order: checker, evals, reviewer, user.

## Steps
1. Run the checker. Fix one cause at a time until it says PASS. [What it checks](checker.md).
2. Tell the user that evals count toward their plan usage. Then run them, 3 times each. This compares the results with and without the skill. While fixing, use `--runs 1`.
3. The first time, open the report. Check that `skill-used` passed and the script ran. If not, stop: the scores don't count yet.
4. Start a fresh agent. Give it only `SPEC.md` and the finished files. Ask: "Which rules are broken or not tested? Quote the line and the rule."
5. Fix what it found. If you changed a file, repeat from step 1.
6. Show the user the report below. Then stop until they say "next". For a hard skill, update `PROGRESS.md` and do the next part in a new chat.

## Blank template
```bash
python3 .claude/skills/skill-standard/check_skill.py .claude/skills/<skill-name>
claude plugin eval .claude/skills/<skill-name> --case "partN-*" --runs 3 --ablation with-without --no-publish
```
If the part has a script, always add `--allow-tools Bash` at the end. Add Write or Edit if a case needs them.

If `skill-used` fails on a clear request, first improve the description. If the skill still doesn't load, add `.claude-plugin/plugin.json` with `{"name": "<skill-name>"}` and run again. Its command may then become `/<skill-name>:<skill-name>`.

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
- [ ] 3 runs for the final proof, not 1
- [ ] The reviewer did not build the part
- [ ] The same failure twice: stop and tell the user

## Proof
The user says "next". If parts are left, go to page 4 for the next one. If not, go to page 10.

---

[← Back: Page 8: Extra files](08-extra-files.md) · [All pages](../SKILL.md) · [Next: Page 10: Check the whole skill →](10-check-skill.md)
