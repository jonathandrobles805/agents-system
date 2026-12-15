---
name: zi-platform
description: "Writes the project's platform rules: learns the system from its code, schema, infrastructure and decisions, finds what it needs, checks that the architecture fits, and drafts rules that research, code and decisions are then held to. Use once before the first research or migration, and again when a rule should change."
argument-hint: "[what changed, on a re-run]"
allowed-tools: Read, Write, Edit, Bash, Grep, Glob, Agent, AskUserQuestion
disable-model-invocation: true
---

Platform rules for this repository. The owner said: $ARGUMENTS

The result is `docs/platform/PLATFORM.md`: what the platform is for, what it is built on, what it needs in priority order, whether the architecture fits, and the rules every agent follows. Three limits hold throughout:

- **You write only `docs/platform/PLATFORM.draft.md`.** The approved file and its lock are written by `kit platform approve`, which the owner runs. You never approve, not even on "looks good".
- **No fact is a guess.** Each one comes from a file you read, a measurement, or the owner's own words. Anything else is `[unknown]`.
- **Never touch production.** Do not read `.env` or any credential, do not ask for one, do not connect to a production system. When a number exists only there, ask the owner to look it up, and record the answer as theirs.

## Step 1: first run or re-run
```
kit platform rules --repo .
```
- It says no platform rules exist: this is a first run. Go to Step 2. If a `PLATFORM.draft.md` is already there, read it and continue it.
- It prints rules: this is a re-run. Go to Step 8.

Run this in the main checkout, never in a lane's worktree.

## Step 2: learn the system from what is there
```
kit platform scan --repo . --json
```
The scan lists what it detects and where. It is a starting point, not the answer. Then read:
- the code's entry points, and how they reach the database, queue, cache, auth, storage and outside services;
- the schema and its migrations: the main tables, keys, transactions, anything that grows without limit;
- infrastructure and deployment files, and CI;
- `ARCHITECTURE.md`, `ROADMAP.md`, `docs/goals/` and every decision record. A past decision is a rule somebody already made: carry it over, or ask the owner why it no longer holds.

Write down each contradiction you find, for example a decision that says one thing and code that does another. Contradictions are the best interview questions.

## Step 3: interview the owner
Ask only what the repository cannot tell you, one question at a time (AskUserQuestion when available), and show what you found that made you ask. Skip any question the code already answers. What is usually missing:
- what the platform is for, who uses it, and what it must not become;
- what a wrong, lost or late record costs, and which data that is true for;
- users and data today, and what is expected in a year;
- how fast it must answer, and for which actions;
- the longest outage that is acceptable, and how much data may be lost in one;
- limits that are not in the code: budget, hosting region, law or contract, skills on the team;
- which current choices are final, and which are open.

"I don't know" is a good answer. Record `[unknown]` with how to find out; do not offer a number for the owner to agree to.

## Step 4: write the purpose, inventory and needs
Get the template with `kit lane template platform --repo .`, and write `docs/platform/PLATFORM.draft.md`.

- **Inventory**: one row per area (database, ORM, API, auth, queue, cache, storage, hosting, CI, tests, and whatever else is there), with the installed version and its evidence.
- **Needs**: at least consistency, read/write mix, data size and growth, speed, and cost of a failure. Each need has one source:

| Source | When |
|---|---|
| `[verified: path:START-END]` | lines you read that show it |
| `[measured: command => result]` | a command you ran here, on local or test data |
| `[human: Name YYYY-MM-DD]` | the owner's answer, also for a production number they looked up |
| `[unknown]` | nobody knows yet; the Value is `unknown` and Open questions says how to find out |

- **Priority**: number the needs 1, 2, 3 with no ties. The number decides which need wins when two conflict, and research will choose by it. The owner sets this order. Make it concrete: "If an import can be fast or never lose a row, but not both, which?"

## Step 5: check that the architecture fits the needs
For every need, ask whether the current architecture serves it. Turn each check into one question a researcher can answer with evidence, such as "Does PostgreSQL 16 on one node sustain 2,000 writes per second with this schema?", and spawn one `researcher` agent per question, all in one turn, each with its question, a slug, the current commit and the path `docs/research/<slug>.md`. Tell each one what counts:
- **a strong source**: official documentation for the installed version, a standard, a peer-reviewed paper, or an engineering report from the people who ran the system. Not a listicle, a vendor's comparison page or a forum answer;
- **a real comparable system**: a named one, in production, with a similar load, data shape and cost of failure, and a link that says so. A famous system a thousand times larger is not comparable.

On a re-run, when rules are already approved, use `/zi-research` for these questions instead, because research is then held to the approved rules.

Read the sources behind each finding you use, then give every need a verdict: `fits`, `strained` (works now, with the point where it stops), `does-not-fit`, or `unknown`. When something does not fit, say so plainly, first, with what it will cost if nothing changes. Never soften it because the system is already built. Saying it changes nothing by itself: replacing a part is the owner's decision and its own piece of work, through `/zi-architecture`. Until then the rules describe the system as it is.

## Step 6: draft the rules
A rule is worth writing when breaking it would hurt a need. Aim for five to fifteen. For each:
- **one sentence that can be broken**: "Database access only through Prisma, only in `src/db`". "Write clean code" is not a rule.
- **Why**: the reason, so a later reader can tell when it stops applying.
- **Serves**: the need ids. A rule that serves no known need is a preference; ask the owner or drop it.
- **Enforced by**: `script` when a check can prove a violation, else `review`. Be honest here: a `review` rule is checked by the reviewer agent and by people, and nothing blocks it.

Every `script` rule gets at least one entry in the Checks block:

| Kind | Catches |
|---|---|
| `forbid-dependency` | a package that must not be installed |
| `require-dependency` | a package that must stay |
| `forbid-import` | a package imported outside the allowed paths (`except`) |
| `forbid-pattern` | text that must not appear in the named files |
| `require-pattern` | text that must appear in the named files |

One rule often needs several. Database access only through Prisma, in `src/db`:
```json
[
  {"rule": "P1", "kind": "require-dependency", "packages": ["@prisma/client"]},
  {"rule": "P1", "kind": "forbid-dependency", "packages": ["pg", "mysql2", "knex", "typeorm", "drizzle-orm", "sequelize"]},
  {"rule": "P1", "kind": "forbid-import", "packages": ["@prisma/client"], "except": ["src/db/**"], "message": "Use the functions in src/db."}
]
```
Which layer may import which stays in `ARCHITECTURE.md`, where the boundaries check reads it. Do not copy it here.

## Step 7: validate, show, and let the owner approve
```
kit platform validate --repo .
```
Fix every problem and run it again until it passes. It also lists code that already breaks a drafted rule.

Then show the owner, in this order: what does not fit or is strained; the needs in priority order; each rule with its why and whether a script or a reviewer enforces it; the existing violations; the open questions. Ask which to change, edit the draft, validate again, and repeat until they have no more changes.

For existing violations the owner chooses: fix them first, or accept them as a baseline. Accepted ones stay listed and may only shrink; every new one is blocked.

Then give the owner the command to run themselves, by typing it after `!` in this prompt, with their own name:
```
! kit platform approve --repo . --by "<their name>"
```
With an accepted baseline, add `--accept-debt`. Do not run this command, and do not ask for a yes so that you can. If it refuses, show its reason and go back to the draft.

When it has run, confirm with `kit platform check --repo .`. Offer `kit platform install-hook --repo .`, which checks the rules before every commit on this machine. Then commit `docs/platform/` and any new research on a branch `platform/r<revision>`, push it, open a pull request titled `platform: r<revision>`, and merge it only when the owner says so, with `kit lane merge --pr <url> --repo . --by <name>`. The rules hold for every lane from that merge on.

## Step 8: re-run
```
kit platform drift --repo . --json
```
Drift compares the snapshot taken at approval with the system now: packages, schema, infrastructure. Read it together with what the owner asked for, and sort each difference:
- **expected**: a new table, a minor version. Update the inventory; no rule changes.
- **it makes a rule or a need wrong**: propose a change.
- **it went around a rule**: the code is what needs fixing, not the rule. Say so.

Each proposed change comes with the rule as it is, the rule as proposed, the evidence that it should change (a finding, a measurement, or the owner's words), and what it affects: which code, which decisions, which research. No evidence, no proposal. "It would be easier" is not evidence. An agent blocked by a rule is a reason to look, not a reason to change it.

Copy `PLATFORM.md` to `PLATFORM.draft.md` and edit only what changes:
- a rule, need or other row that stays keeps its id and its wording; only its evidence is cited again when the lines it names have moved;
- a changed rule keeps its id; a new one takes the next number never used;
- a retired id is never used again. Record it in the Rules section as `<!-- Retired: P4 (YYYY-MM-DD): reason -->`, because old research and decisions still name it.

Repeat Step 5 for each need that is new or changed, then Step 7. If nothing needs to change, say so, delete the draft, and stop: an unchanged revision is a good result.
