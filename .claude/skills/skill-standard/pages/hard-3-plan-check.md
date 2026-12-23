# Hard page 3: Plan check

## When to use it
Only for hard skills, after page 3 and before the user approves. Use its own chat, or another AI.

## Pieces
`plans/<skill-name>/PLAN-CHECK.md`: the problems found and one verdict.

## Steps
1. Use an AI that did not write the plan. Give it `GOAL.md`, `RESEARCH.md`, `ARCHITECTURE.md` and `SPEC.md`, nothing else.
2. Ask: "Find what is wrong, missing or not proven. Quote the line. Do not rewrite the plan."
3. The user says yes or no to each problem. Fix the yes answers in `SPEC.md`.
4. If the plan changed, check it again.
5. Update `PROGRESS.md`, then stop.

## Blank template
```markdown
- Problem: [quoted line] → [why it is wrong] → [user: yes or no]

Checked by: [which AI, in a new chat]
Verdict: [PASS or FAIL]
```

## Finished example
```markdown
- Problem: "Guess a number → stopped by: script" → part 2 has no script → user: yes, fixed

Checked by: a fresh Claude chat
Verdict: PASS
```

## Wrong example
- Wrong: the chat that wrote the plan also checks it.
- Fix: use a new chat or another AI.

## Can't miss
- [ ] The checker did not write the plan
- [ ] Every problem has the user's answer

## Proof
The verdict is PASS and the user approves `SPEC.md`. Then open a new chat for page 4.

---

[← Back: Page 3: Part cards](03-parts.md) · [All pages](../SKILL.md) · [Next: Page 4: Evals →](04-evals.md)
