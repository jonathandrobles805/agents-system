# Page 1: Goal

## When to use it
Always, once per skill. The user writes this file. Claude never edits it.

## Pieces
1 file, `plans/<skill-name>/GOAL.md`, with 4 headings. It stays outside the skill folder.

## Steps
1. Create the blank template for the user.
2. The user fills it in with their own words. Rough is fine.
3. If the user explained the goal in chat, copy their words in and ask them to confirm.

## Blank template
```markdown
# What I want
# How it should work
# What it should not do
# What I don't know yet
```

## Finished example
```markdown
# What I want
I paste my sales and get a total for each region and a short summary.
# How it should work
It adds the numbers. Then it writes 2 or 3 lines about them.
# What it should not do
Never guess a number. Never make up a reason.
# What I don't know yet
What to do when a row is broken.
```

## Wrong example
- Wrong: "Make a skill for sales." There is no result to build toward.
- Fix: say what goes in and what comes out.

## Can't miss
- [ ] What goes in and what comes out
- [ ] At least one thing it should not do
- [ ] Unknowns are written down, not guessed

## Proof
The user says the file is right. Then go to page 2.

---

[All pages](../SKILL.md) · [Next: Page 2: Plan →](02-plan.md)
