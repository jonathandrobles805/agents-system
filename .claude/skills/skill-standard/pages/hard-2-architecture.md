# Hard page 2: Architecture

## When to use it
Only for hard skills, after research. Use its own chat.

## Pieces
`plans/<skill-name>/ARCHITECTURE.md`: 2 or 3 options, the choice, a 1-page summary, and **1 diagram per phase**.

## Steps
1. Compare 2 or 3 designs. Give one good point and one bad point for each.
2. Recommend one and say why. The user chooses.
3. Split the chosen design into phases. Each phase ends with one result.
4. Draw 1 diagram per phase, with 7 boxes or fewer. If it needs more, split the phase.
5. Fill in the summary table. It is what the user reviews first.
6. Update `PROGRESS.md`, then do pages 2 and 3. Each phase becomes one or more parts.

Colors: blue = AI, purple = script, yellow = you, green = result, red = fix.

## Blank template
````markdown
# Options
| Option | Good | Bad |
|---|---|---|
# Choice
[Option], because [reason]
# Summary
| Layer | How we do it | What you see | It passes when |
|---|---|---|---|
| [name] | [tool or method] | [what the user can look at] | [something you can check] |
## Phase 1: [name]
Result: [one thing]
```mermaid
flowchart LR
  A([Input]) --> B[AI step]:::ai --> C{You approve?}:::you
  C -- Yes --> D([Result]):::result
  C -- No --> E[Fix it]:::fix --> B
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```
````

## Finished example
| Layer | How we do it | What you see | It passes when |
|---|---|---|---|
| Totals | Python script | One total per region | Totals match a hand count |
| Summary | Claude writes it | 2 or 3 lines | It names the highest and lowest region |

For diagrams, see the [rule book's own](../DIAGRAM.md).

## Wrong example
- Wrong: one diagram with 30 boxes. Nobody can check it.
- Fix: one small diagram per phase.

## Can't miss
- [ ] At least 2 options
- [ ] Every layer says what you see and when it passes
- [ ] Every phase has a result and a diagram
- [ ] Every "No" arrow goes to a fix

## Proof
The user approves the summary and the diagrams. Then go to page 2.

---

[← Back: Hard page 1: Research](hard-1-research.md) · [All pages](../SKILL.md) · [Next: Page 2: Plan →](02-plan.md)
