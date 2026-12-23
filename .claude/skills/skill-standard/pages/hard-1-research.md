# Hard page 1: Research

## When to use it
Only for hard skills, after page 1. Use its own chat.

## Pieces
`plans/<skill-name>/RESEARCH.md`: up to 5 questions, each with an answer and a source. The first question is always the one in the template.

## Steps
1. Find up to 3 real examples of what others use and how. For each tool ask: "Do we have the same problem?" If not, don't use it.
2. Turn "What I don't know yet" into questions. Keep only the ones that could change the design.
3. Start one fresh agent per question. Official docs come first.
4. Write each answer in 1 or 2 lines, with its source.
5. If there is no proof, write `Source: not proven`. Ask the user what to do about it.
6. Update `PROGRESS.md`, then stop.

## Blank template
```markdown
## What do others use, and does it fit us?
- Answer: [who, which tool, how they use it, and use it or not, because reason]
- Source: [link for each example]
- Changes the design: [how]

## [Question]
- Answer: [1 or 2 lines]
- Source: [link, file or test result]
- Changes the design: [how]
```

## Finished example
```markdown
## Can the script read a pasted table?
- Answer: Yes, as text on standard input.
- Source: test run, 3 rows in, correct totals out
- Changes the design: no file upload is needed
```

## Wrong example
- Wrong: "Most people do it this way." There is no source.
- Fix: link it, test it, or write "not proven".

## Can't miss
- [ ] 3 examples or fewer, each with a source
- [ ] Every tool says "use it" or "don't", and why
- [ ] Every answer has a source
- [ ] Nothing "not proven" is treated as a fact

## Proof
The user has read the answers. Then open a new chat for hard page 2.

---

[← Back: Page 1: Goal](01-goal.md) · [All pages](../SKILL.md) · [Next: Hard page 2: Architecture →](hard-2-architecture.md)
