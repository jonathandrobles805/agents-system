# Page 6: Script tests

## When to use it
Every part that has a script. Skip it if there is no script.

## Pieces
1 test file per script. `scripts/total.py` gets `tests/test_total.py`, with at least 3 tests.

| Test name has | It checks |
|---|---|
| `normal` | Known input gives the exact answer |
| `bad` | Wrong input gives a clear error |
| `edge` | Empty or strange input does not crash |

## Steps
1. Work out the right answer by hand first.
2. Write the 3 tests. Test the full promise: if the plan says "every", use more than one.
3. In each test, write one line that names the mistake it catches. If you can't name one, delete the test.
4. Run them. Fix one cause at a time.
5. If the same failure comes back, stop and tell the user.

## Blank template
```python
def test_normal():
    """Catches [mistake]."""
    assert run("[input]") == (0, "[exact answer]")
```

## Finished example
File: `tests/test_total.py`
```python
import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).parent.parent / "scripts" / "total.py"


def run(text):
    r = subprocess.run([sys.executable, str(SCRIPT)], input=text,
                       capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr


def test_normal():
    """Catches wrong sums."""
    assert run("region,amount\nNorth,100\nNorth,50\nSouth,20\n") == (
        0, "North: 150.00\nSouth: 20.00\n")


def test_bad_rows():
    """Catches a guessed number, or naming only the first broken row."""
    code, text = run("region,amount\nNorth,100\nNorth,abc\nSouth,xyz\n")
    assert code == 1 and "Broken rows: 3, 4." in text


def test_edge_no_rows():
    """Catches a crash or an empty answer when there is no data."""
    code, text = run("region,amount\n")
    assert code == 1 and "No sales rows" in text
```

## Wrong example
- Wrong: `assert result is not None`. A wrong total still passes.
- Fix: compare with the exact answer.

## Can't miss
- [ ] normal, bad and edge
- [ ] Exact answers, worked out by hand
- [ ] Every "must do" the script promises has a test
- [ ] No internet, no AI calls, no waiting
- [ ] All tests finish within 60 seconds

## Proof
Run `python3 -m pytest tests/ -x -q` in the skill folder and show the output, such as `3 passed`. Then go to page 7.

---

[← Back: Page 5: Scripts](05-scripts.md) · [All pages](../SKILL.md) · [Next: Page 7: SKILL.md →](07-skill-md.md)
