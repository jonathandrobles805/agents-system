---
name: zi-map
description: "Breaks the codebase down for the agent system: runs factory setup (sections, cards, the system map, the impact ranker), then walks the human through its review list and writes the answers into factory/. Use once, when the agent system is installed on a repository, and again only when factory setup asks for it."
allowed-tools: Bash, Read, Edit, AskUserQuestion
disable-model-invocation: true
---

Break this repository down into sections, cards and the system map.

## Step 1: run it
```
factory setup --json
```
If `factory --help` fails, tell the human factory-core is not installed and stop. If the result has `failed`, show the step and its `error` and stop: that is a fault to fix, not a question to ask. Otherwise report in two lines: each step's time from `steps` (rank train is the slow one), `notes`, and how many items `review` holds.

## Step 2: settle the review list, one group at a time
Group the items by their first words and ask one AskUserQuestion per group, largest group first, with the evidence each item prints and a recommended answer. Never answer for the human.
- `needs a section:` which section owns this folder? Add the folder's pattern (`<folder>/**`) to that section's `paths` in `factory/sections.json`.
- `proposed:` and `conflict:` confirm or move each placement. Confirm: set the entry's `"status"` to `"confirmed"` in `factory/init-provenance.json` (every pattern of a grouped line is listed there). Move: take the pattern out of its section in `factory/sections.json` and put it in the section the human names.
- `proposed risk:` confirm or drop each tag. Confirm: set the rule's `"status"` to `"confirmed"` in `factory/cards/<section>.json`. Drop: remove the rule from that card's `risk`.
- `unread code:` ask why that code may stay unread (for example "checked by shellcheck in CI"). Append the printed entry to `"coverage": { "allow": [...] }` in `factory/map/settings.json` with the human's words as `reason`. Never write a reason yourself, and leave the group out if the human has none: the check then keeps failing, which is the truth.
- `verify:` and `empty:` write the command or section the human gives into the card or `factory/sections.json`.
- Anything else: show it as printed and ask what to do.

Edit only those four places. Show each change before the next group.

## Step 3: run it again
Run `factory setup --json` again. Exit 3 means items are left: go back to Step 2 with the new list only. Exit 1 means an edit broke a file: show the error, fix that edit, run again. Stop when it exits 0.

## Step 4: stop
Tell the human the breakdown is done, list the files changed under `factory/`, and that they commit them. Do not start a goal or a lane, and never go on to /zi-start or /zi-run from here: those only read what this wrote.
