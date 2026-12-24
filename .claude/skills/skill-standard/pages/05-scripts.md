# Page 5: Scripts

## When to use it
Only when the same input must always give the same output. Skip it for reading, choosing or writing.

## Pieces
1 file per job in `scripts/`, listed in Allowed files.

## Steps
1. Write what goes in and what comes out in the first line.
2. Do one job only.
3. For every way it can fail, print what is wrong and how to fix it. Report every problem at once, not only the first.
4. Explain any number that is not obvious, such as a limit.
5. Use no packages if you can. If you need one, name it on the part card and under Tools in `SKILL.md`.

## Blank template
```python
"""[Input] → [output]."""
import sys


def main():
    # 1. Read the input
    # 2. Check it. If it is wrong: sys.exit("What is wrong. How to fix it.")
    # 3. Print the result
    ...


if __name__ == "__main__":
    main()
```

## Finished example
File: `scripts/total.py`
```python
"""Sales rows (region,amount) on standard input → one total per region."""
import csv
import sys
from decimal import Decimal, InvalidOperation


def main():
    rows = list(csv.reader(sys.stdin))[1:]  # the first row is the header
    if not rows:
        sys.exit("No sales rows found. Add rows under the header.")
    totals, broken = {}, []
    for number, row in enumerate(rows, 2):
        try:
            region, amount = row[0].strip(), Decimal(row[1])
            if not region or not amount.is_finite():
                raise ValueError
        except (IndexError, InvalidOperation, ValueError):
            broken.append(str(number))
            continue
        totals[region] = totals.get(region, 0) + amount
    if broken:
        sys.exit(f"Broken rows: {', '.join(broken)}. "
                 "Each row needs a region and a number. Fix them and run again.")
    for region in sorted(totals):
        print(f"{region}: {totals[region]:.2f}")


if __name__ == "__main__":
    main()
```

## Wrong example
- Wrong: `except: pass`. It hides the broken row and gives a wrong total.
- Fix: stop and name every broken row.

## Can't miss
- [ ] One job
- [ ] Every error says what is wrong and how to fix it
- [ ] Never guesses missing data
- [ ] Paths use `/`, not `\`

## Proof
It runs once on real input with the right answer. Then go to page 6.

---

[← Back: Page 4: Evals](04-evals.md) · [All pages](../SKILL.md) · [Next: Page 6: Script tests →](06-script-tests.md)
