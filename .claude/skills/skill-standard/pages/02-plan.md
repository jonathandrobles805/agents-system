# Page 2: Plan

## When to use it
Always, once per skill, after page 1.

## Pieces
- `SPEC.md` in the skill folder: 5 sections here, plus the part cards from page 3
- `plans/<skill-name>/NOTES.md`: problems and suggestions, kept out of the plan

## Steps
1. Start a fresh agent. Give it only `GOAL.md`, this page and page 3.
2. Tell it: "Turn GOAL.md into SPEC.md. Keep the user's idea. Put anything wrong, missing or better in NOTES.md, with evidence. Do not change the idea yourself."
3. Show the user each note. They answer yes or no.
4. Get an answer to every line under "What I don't know yet": from evidence, or from the user. Write it under Unknowns.
5. Put only the yes answers into `SPEC.md`.
6. Do page 3, then stop for approval.

## Blank template
`SPEC.md`
```markdown
# Goal
[One sentence: input → output]
# Must do
- [Can be answered yes or no]
# Must never
- [Rule] → stopped by: [hook, script or eval]
# Unknowns
- [Unknown] → [answer], decided by: [user or evidence]
# Allowed files
- `[exact path]`: [why it is needed]
```
Leave SPEC.md, SKILL.md and eval files off the list, because they are always allowed. If a list is empty, write `- none`.

`NOTES.md`
```markdown
## [What the user wrote]
- Problem: [what is wrong]
- Evidence: [link or test result, or "not proven"]
- Suggestion: [change, tool or shortcut]
- User's answer: [yes or no]
```

## Finished example
File: `SPEC.md`
```markdown
# Goal
Pasted sales rows → one total per region and a short summary

# Must do
- Print one total for every region
- Name the row number of every broken row

# Must never
- Guess a number → stopped by: script
- Give a reason that is not in the data → stopped by: eval

# Unknowns
- What to do when a row is broken → stop and name every broken row, decided by: user

# Allowed files
- `scripts/total.py`: adds the numbers the same way every time
- `tests/test_total.py`: tests the script
```

## Wrong example
- Wrong: "Output is clean and professional." Nobody can check that.
- Fix: "Print one total for every region."

## Can't miss
- [ ] The goal is one sentence with →
- [ ] No vague words such as good, clean or professional
- [ ] Every "must never" says what stops it
- [ ] Every unknown from page 1 has an answer
- [ ] Every note has evidence or says "not proven"

## Proof
The user has answered every note, and no unknown is left open. Then go to page 3.

---

[← Back: Page 1: Goal](01-goal.md) · [All pages](../SKILL.md) · [Next: Page 3: Part cards →](03-parts.md)
