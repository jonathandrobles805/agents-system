# The meaning check

Shorter claims are safer, but they can lose the point. Three fresh agents check that. None sees another's work.

## Agents 1 and 2, apart: is the old finding true, and does it matter?

You get `old-findings.json` and the project's code, without `architecture/`. For each finding, open the code and write to the file you were given (`old-judged-1.json` or `old-judged-2.json`), as a JSON array:

`{ "id": "...", "true": true, "importance": "high", "meaning": "...", "reason": "file:line and why" }`

- `true` is false if the finding is wrong. If it only overstates, answer true, and give in `meaning` the part that holds.
- `importance`: **high** is data lost or exposed, money wrong, someone gaining access, or the system stopping. **medium** is wrong results, a feature failing or slowing, or a failure nobody notices. **low** is the rest.
- `meaning`: one plain sentence saying what goes wrong, for whom or what, and when.

## Agent 3: is the meaning still there?

You get only `meaning.json`. For each item in `old`, look for its meaning in `new`, and write to `meaning-judged.json`, as a JSON array:

`{ "id": "...", "verdict": "kept", "new_ids": ["EFF-..."], "missing": "" }`

- **kept**: a reader of those new claims would learn what goes wrong, for what, and when. Different words are fine. Bare facts that leave the reader to work out the consequence are not enough.
- **partly**: some of it is there. Say in `missing` what is not.
- **lost**: it is not there. `new_ids` is empty, and `missing` says what.
