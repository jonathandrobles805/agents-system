# Page 1: Goal

## When to use it
Always, once per skill. The user writes this file. Claude never edits it.

## Pieces
- `plans/<skill-name>/GOAL.md`, with 4 headings
- Hard skills also get `PROGRESS.md` in the same folder

Both stay outside the skill folder.

## Steps
1. Create the blank template for the user.
2. The user fills it in with their own words. Rough is fine.
3. If the user explained the goal in chat, copy their words in and ask them to confirm.
4. Ask: easy or hard? It is **hard** if any of these is true: nobody knows the best design yet, it has 3 or more parts, it connects to other systems, or a mistake costs money or data.
5. Hard: create `PROGRESS.md`, then stop. Each step gets its own chat.

## Blank template
```markdown
# What I want
# How it should work
# What it should not do
# What I don't know yet
```
`PROGRESS.md`, for hard skills:
```markdown
# Done
# Decisions
- [Decision], because [reason]
# Next
- [One page or part]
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
- [ ] Easy or hard is decided

## Proof
The user says the file is right. Easy: go to page 2. Hard: go to [hard page 1](hard-1-research.md).

---

[All pages](../SKILL.md) · [Next: Page 2: Plan →](02-plan.md)
