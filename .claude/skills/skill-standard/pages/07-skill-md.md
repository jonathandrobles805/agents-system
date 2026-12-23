# Page 7: SKILL.md

## When to use it
Every part. Create the file in part 1. Add to it in later parts.

## Pieces
1 file with a name, a description and 7 headings in this order.

## Steps
1. Give it the same name as the folder: a-z, 0-9 and `-` only.
2. Write the description: what it does, then "Use when" with words a user would type.
3. Fill in the 7 headings. Write steps as commands, one action each.
4. Say exactly which script to run and when.
5. Cut every line that Claude would do right without it.

## Blank template
```markdown
---
name: [folder-name]
description: [What it does]. Use when [what the user asks for].
---
# Goal
# Steps
# Must do
# Must never
# Tools
# Example
# Final check
```

## Finished example
File: `SKILL.md`
```markdown
---
name: sales-totals
description: Adds up sales by region and writes a short summary. Use when the user pastes sales rows or asks for totals by region.
---
# Goal
Pasted sales rows → one total per region and a short summary

# Steps
1. Send the rows to `python3 scripts/total.py` on standard input, with the header `region,amount`.
2. If it reports an error, show the error and stop.
3. Copy the totals exactly.
4. Write 2 or 3 lines that name the highest and lowest region. For one region, only state its total.

# Must do
- Print one total for every region
- Name the row number of every broken row

# Must never
- Guess a number, even if asked
- Give a reason that is not in the data

# Tools
- `scripts/total.py`: run it, do not add the numbers yourself. Needs Python, no packages.

# Example
Input:

region,amount
North,100
North,50
South,20

Output:

North: 150.00
South: 20.00

North is highest at 150.00. South is lowest at 20.00.

# Final check
- [ ] The totals match the script's output
- [ ] Every number in the summary is in the totals
```

## Wrong example
- Wrong: `description: Helps with sales.` Claude can't tell when to use it.
- Fix: say what it does and add "Use when".

## Can't miss
- [ ] All 7 headings, in order, none empty
- [ ] Under 500 lines
- [ ] A real example, in the exact format the script reads
- [ ] One word for one thing all the way through
- [ ] Nothing that goes out of date, such as prices or "this year"
- [ ] Every file it mentions exists

## Proof
The checker shows no SKILL.md problems. If the plan needs a hook or a reference file, go to page 8. If not, go to page 9.

---

[← Back: Page 6: Script tests](06-script-tests.md) · [All pages](../SKILL.md) · [Next: Page 8: Extra files →](08-extra-files.md)
