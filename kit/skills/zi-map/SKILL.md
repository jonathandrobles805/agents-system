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
Run `factory review`: every item with its id and every path in full. Group the open items by kind and section (`place:` per section, `risk:` per tag, `contract:`, `unread:`, `root:`, `empty:`) and ask one AskUserQuestion per group, largest first, with the evidence each item prints and a recommended answer. A group of more than 4 items is split by pattern (folder patterns, then name globs, then single files). Never answer for the human.

Record each answer with `factory review <id> <action>`. It writes only `factory/decisions.json`, which setup applies on every run, so an answer sticks:
- `confirm`: the item is right as proposed.
- `move <section>`: a placement (`place:`, `root:`) belongs to another section; the old owner excludes it.
- `drop`: remove a placement, risk rule or contract.
- `drop-paths <path...>`: take single paths out of a risk rule or contract and keep the rest.
- `allow-unread "<reason>"`: an `unread:` group may stay unread. The reason is the human's own answer (for example "checked by shellcheck in CI"); never write one yourself. If the human has none, leave the group open: the check keeps failing, which is the truth.

An item with no id (`verify:`, a check error, a folder no pattern covers) is fixed in the file it names. Show each change before the next group.

## Step 3: run it again
Run `factory setup --json` again. Exit 3 lists only the items still open: go back to Step 2 with those. A note `stale decision:` means an item changed shape: ask about the new item and tell the human the old decision can be removed from `factory/decisions.json`. Exit 1 means a file is broken: show the error, fix it, run again. Repeat until it exits 0.

## Step 4: stop
Tell the human the breakdown is done, list the files changed under `factory/`, and that they commit them. Do not start a goal or a lane, and never go on to /zi-start or /zi-run from here: those only read what this wrote.
