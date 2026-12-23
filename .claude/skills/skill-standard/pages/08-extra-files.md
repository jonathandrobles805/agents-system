# Page 8: Extra files

## When to use it
- **Hook:** a "must never" rule says `stopped by: hook`
- **Reference file:** details that only some requests need, or that push `SKILL.md` toward 500 lines

Skip this page if you need neither.

## Pieces
- Hook: 1 script in `hooks/`, plus its lines at the top of `SKILL.md`
- Reference: 1 file per topic in `references/`

List each file in Allowed files first.

## Steps
1. Hook: write a script that reads the action, then exits with code 2 to block it.
2. Hook: print why it was blocked and what to do instead.
3. Reference: link it from `SKILL.md` and say when to read it.
4. Reference: link only from `SKILL.md`, never from another reference. If it is over 100 lines, start it with a contents list.

## Blank template
Top of `SKILL.md`, for a hook:
```yaml
hooks:
  PreToolUse:
    - matcher: "Write|Edit"
      hooks:
        - type: command
          command: 'python3 "${CLAUDE_PROJECT_DIR}/.claude/skills/[skill-name]/hooks/[file].py"'
```
In `SKILL.md`, for a reference:
```markdown
For refunds, read [references/refunds.md](references/refunds.md).
```

## Finished example
This hook stops Claude from changing CSV files.

File: `hooks/protect_csv.py`
```python
"""A Write or Edit action → blocked if the file is a CSV."""
import json
import sys

path = json.load(sys.stdin).get("tool_input", {}).get("file_path", "")
if path.lower().endswith(".csv"):
    print("CSV files are read-only. Write the result to a new .txt file.", file=sys.stderr)
    sys.exit(2)
```

## Wrong example
- Wrong: only writing "Never change the CSV" for something that must never happen. Claude can miss a sentence.
- Fix: write the sentence and add the hook.

## Can't miss
- [ ] The hook names what to do instead
- [ ] Hooks like this work in Claude Code. This one covers Write and Edit, not terminal commands
- [ ] Every reference has a "when to read it" line

## Proof
Try the banned action and show that it is blocked. Then go to page 9.

---

[← Back: Page 7: SKILL.md](07-skill-md.md) · [All pages](../SKILL.md) · [Next: Page 9: Check the part →](09-check-part.md)
