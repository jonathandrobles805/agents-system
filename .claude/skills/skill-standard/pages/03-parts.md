# Page 3: Part cards

## When to use it
Always, once per skill. The cards go at the end of `SPEC.md`.

## Pieces
1 card per part. Each card has 10 lines, and none can be blank.

## Steps
1. List the jobs in the order they happen.
2. If a job's name needs "and", split it.
3. Check that each part uses the original input or an earlier part's output.
4. Choose script or instructions. Same input must give the same output: script. Needs reading, choosing or writing: instructions.
5. If a line does not apply, write `not needed, because [reason]`.
6. Before the user reviews it, ask: "What can we remove, combine or automate?" Fix what doesn't change the idea. Put the rest in `NOTES.md` for a yes or no.
7. Run the [checker](checker.md). Easy: stop and ask the user to approve `SPEC.md`. Hard: do [hard page 3](hard-3-plan-check.md) first.

## Blank template
```markdown
# Part 1: [one job]
- Input: original input
- Output: [one result]
- Hands to: [part 2, or the user]
- Done when: [something you can check]
- Script or instructions: [which one, because reason]
- Tools and packages: [names]
- Script tests: normal, bad, edge
- Evals: normal, edge, must-not
- Must never: [rule from the list above]
- Your role: [approve, decide or nothing, and what]
```

## Finished example
Add to: `SPEC.md`
```markdown
# Part 1: Add up sales
- Input: original input
- Output: one total per region
- Hands to: part 2
- Done when: totals match a hand count
- Script or instructions: script, because the same rows must give the same totals
- Tools and packages: Python, no packages
- Script tests: normal, bad, edge
- Evals: normal, edge, must-not
- Must never: guess a number
- Your role: fix the broken rows it names

# Part 2: Write the summary
- Input: part 1 output
- Output: a summary of 2 or 3 lines
- Hands to: the user
- Done when: it names the highest and lowest region
- Script or instructions: instructions, because it needs writing
- Tools and packages: not needed, because Claude writes it
- Script tests: not needed, because there is no script
- Evals: normal, edge, must-not
- Must never: give a reason that is not in the data
- Your role: read the summary before sending it
```

## Wrong example
- Wrong: "Part 1: Read the file and write the report." If it fails, you can't tell which job broke.
- Fix: make 2 parts.

## Can't miss
- [ ] One job, one input, one output per part
- [ ] Each part can be tested alone
- [ ] The user's role is clear on every card
- [ ] No blank lines on any card

## Proof
The checker says PASS and the user approves `SPEC.md`. Easy: go to page 4. Hard: go to hard page 3.

---

[← Back: Page 2: Plan](02-plan.md) · [All pages](../SKILL.md) · [Next: Page 4: Evals →](04-evals.md)
