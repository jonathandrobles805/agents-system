---
name: zi-platform
description: "Writes the project's platform rules: learns the system from its code, schema, infrastructure and decisions, finds what it needs, checks that the architecture fits, and drafts rules that research, code and decisions are then held to. Use once before the first research or migration, and again when a rule should change."
argument-hint: "[what changed, on a re-run]"
allowed-tools: Read, Write, Edit, Bash, Grep, Glob, Agent, AskUserQuestion
disable-model-invocation: true
---

Platform rules for this repository. The owner said: $ARGUMENTS

The result is `docs/platform/PLATFORM.md`: what the platform is for, what it is built on, what it needs in priority order, whether the architecture fits, and the rules every agent follows. Three limits hold throughout:

- **You write only `docs/platform/PLATFORM.draft.md` and `docs/platform/REASONING.md`**, plus research. The approved file and its lock are written by `kit platform approve`, which the owner runs. You never approve, not even on "looks good".
- **No fact is a guess.** Each one comes from a file you read, a measurement, or the owner's own words. Anything else is `[unknown]`.
- **Never touch production.** Do not read `.env` or any credential, do not ask for one, do not connect to a production system. When a number exists only there, ask the owner to look it up, and record the answer as theirs.

## Step 1: first run or re-run
```
kit platform rules --repo .
```
- It says no platform rules exist (its advice to run `/zi-platform` is what you are doing): this is a first run. Go to Step 2. If a `PLATFORM.draft.md` is already there, read it and continue it.
- It prints rules: this is a re-run. Go to Step 9.

Run this in the main checkout, never in a lane's worktree.

## Step 2: learn the system from what is there
```
kit platform scan --repo . --json
```
The scan lists what it detects and where. It is a starting point, not the answer: it shows the version a manifest asks for, so take the installed one from the lockfile, and it does not see hosting, device storage or outside networks, or settings the code reads without an example file. Look up what each package under `widely_used` is: the scan has no name for it, and it is often the heart of the system. In a monorepo, find the one or two packages that hold the product and say which you left out. Then read:
- the code's entry points, and how they reach the database, queue, cache, auth, storage and outside services;
- the schema and its migrations: the main tables, keys, transactions, anything that grows without limit;
- infrastructure and deployment files, and CI;
- `ARCHITECTURE.md`, `ROADMAP.md`, `docs/goals/` and every decision record. A past decision is a rule somebody already made: carry it over, or ask the owner why it no longer holds.

Then read `references/data-systems.md` next to this file and go through its topics with the code in front of you. It holds questions, not answers: it tells you where systems like this usually go wrong. Keep the questions the code cannot answer for Step 3.

Then read `references/product-shapes.md` and answer its eight traits for this product, from the code, before you give the product a name. The traits decide what the structure must be good at: a marketplace and a wallet can share a stack and need opposite designs. Name the nearest wrong type and the trait that rules it out. Any trait the code cannot answer is a question for Step 3.

Write down each contradiction you find, for example a decision that says one thing and code that does another. Contradictions are the best interview questions.

## Step 3: interview the owner
Ask only what the repository cannot tell you, one question at a time (AskUserQuestion when available), and show what you found that made you ask. Skip any question the code already answers. What is usually missing:
- what the platform is for, who uses it, and what it must not become;
- what a wrong, lost or late record costs, and which data that is true for;
- users and data today, and what is expected in a year;
- how fast it must answer, and for which actions;
- the longest outage that is acceptable, and how much data may be lost in one;
- limits that are not in the code: budget, hosting region, law or contract, skills on the team;
- which current choices are final, and which are open;
- which stage it must reach, and by when: an idea to show, something people rely on, or something that hurts when it stops.

### What the real data looks like
The files show the shape of the data, never the data. For size, growth and mess (blanks, repeats), print the counting queries:
```
kit platform profile --repo .
```
Save them to a file outside the repository and give it to the owner to run on the real database, best on a replica or at a quiet hour. Every statement only counts, inside a read-only transaction; no name, email or other value is shown. Say that in one plain sentence, and ask them to paste the result. You never run it against production and never ask for a connection string. You may run it yourself on a local or test database, whose counts say nothing about production.

Read the result for what it changes: a table far larger than the rest, growth per month, a column that is mostly blank, values repeated where there should be one. Record a number as `[human: Name YYYY-MM-DD]`. If the owner does not run it now, size and growth stay `[unknown]`. Before a migration, ask again: unexpected data is what breaks them.

### When the owner does not know a number
Do not leave them alone with a blank, and do not fill it in for them. Start one fresh `general-purpose` agent that has not seen your draft's opinions. Give it the needs that are unknown and the project's path, and ask it for:
- small, medium and large values for each, with a unit, the reason, and a source it opened (comparable products, vendor guidance) or the words "my assumption";
- one plain question per need that somebody who is not a developer can answer, such as "If the server dies, is losing the last day of data acceptable, or only the last hour?";
- where the stack can run here, a measurement: the project's own schema and real queries on made-up data at those sizes, in a throwaway database, with the hardware stated and measured kept apart from estimated. It writes its proposed values to a file before it measures anything, and does not change them afterwards: a goal chosen after the result proves nothing.

Put the value that suits the project best in the draft as `[proposed: where the number comes from]`, and show the owner the other two. When they accept or change it, the source becomes `[human: Name YYYY-MM-DD]`. Approval is refused while a proposal is left. Use the measurement for the fit verdict of the database: it says at which size the current choice stops being comfortable.

If the owner is not there, do not answer for them. Record `[unknown]`, keep the questions in the draft, most important first, finish the draft, and stop before approval.

"I don't know" is a good answer. Record `[unknown]` with how to find out; do not offer a number for the owner to agree to.

Read the project's own documents before asking: a product spec or an operations guide often holds the answer. Cite the line and ask the owner only whether it still holds, because a document proves what was planned, not what is true today. Say which plans have no code behind them.

When the product has no users yet, there is no data to profile: skip the counting queries, record size as 0 today, and ask for the first year's expectation instead.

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

Code shows what the system does, not what it needs. When a need rests only on `[verified: …]` lines, say so and ask the owner to confirm it.

- **Priority**: number the needs 1, 2, 3 with no ties. The number decides which need wins when two conflict, and research will choose by it. The owner sets this order. You may propose one; leave `- Priorities: proposed` in the header until they agree, then write `confirmed by <name>`. Approval is refused while it is a proposal. Make it concrete: "If an import can be fast or never lose a row, but not both, which?"

## Step 5: check that the architecture fits the needs
For every need, ask whether the current architecture serves it, using the matching topic in `references/data-systems.md` to find the weak point. Turn each check into one question a researcher can answer with evidence, such as "Does PostgreSQL 16 on one node sustain 2,000 writes per second with this schema?", and spawn one `researcher` agent per question, all in one turn, each with its question, a slug, the current commit and the path `docs/research/<slug>.md`. Tell each one what counts:
- **a strong source**: official documentation for the installed version, a standard, a peer-reviewed paper, or an engineering report from the people who ran the system. Not a listicle, a vendor's comparison page or a forum answer;
- **a real comparable system**: a named one, in production, with a similar load, data shape and cost of failure, and a link that says so. A famous system a thousand times larger is not comparable.

If you cannot start researcher agents, answer the questions yourself under the same standard and in the same file (`kit lane template research --slug <slug>`), and open every page you cite. Leave a verdict `unknown` rather than stretch a source that covers half the question.

`strained` and `does-not-fit` may rest on the project's own evidence, such as a missing backup or a limit set in the code. Only `fits` always needs the outside source and system. While the load is unknown nothing can be called comparable, so `unknown` is the right verdict for a need that depends on it.

On a re-run, when rules are already approved, use `/zi-research` for these questions instead, because research is then held to the approved rules.

Read the sources behind each finding you use, then give every need a verdict: `fits`, `strained` (works now, with the point where it stops), `does-not-fit`, or `unknown`. When something does not fit, say so plainly, first, with what it will cost if nothing changes. Never soften it because the system is already built. Saying it changes nothing by itself: replacing a part is the owner's decision and its own piece of work, through `/zi-architecture`. Until then the rules describe the system as it is.

## Step 6: design, and show the thinking
Get the template with `kit lane template reasoning --repo .` and write `docs/platform/REASONING.md`. It is for the owner, who may not be a developer: plain words, each technical term explained where it first appears. After reading it nobody should have to ask "why this?".

**Draw the system** twice, as a mermaid diagram: as it is today, with the real names from the code, and as you would have it, each change marked with its decision. If nothing should change, say so instead of drawing a difference.

**Judge every part, not only the data.** Read `references/system-parts.md` and fill Parts of the system: eighteen parts, from screens and language to backup and cost. Say which stage the product is at and which it must reach (ask the owner; a product that takes money or keeps personal data must reach at least `live`). Judge each part against that stage. For each part ask what this product needs, then which kind of technology is made for that need, then whether what is there is it. Say `not needed` when a small product does not need a part: adding it would be the same mistake the other way round. Afterwards check that the parts fit each other.

You will be tempted by the first answer that works. An owner who asks an AI usually gets the quickest answer, and finds out later what it left out. Read "Signs of an answer that came too easily" against your own draft before you go on.

**Decide one thing at a time.** Write a decision for every need that is `strained` or `does-not-fit`, and for each choice that shapes the system, the good ones included: where truth lives, how the parts are divided, how users are kept apart, what happens to money, what runs later. For each:
1. Start from the need and its priority, not from a technology.
2. List the options. Keeping it as it is always counts as one. Add the simplest change, and what a comparable system does.
3. Drop every option that breaks a higher need, then take the simplest one left. A new part must earn its place: somebody has to run it at three in the morning.
4. **Think past the first effect.** For the choice, ask "and then what?" at least twice, and write it with arrows: hourly totals -> dashboards are fast -> people open them more and trust them, so a wrong total now does more harm, and late events must correct it. Ask it for each of these, because the second effect often lands somewhere else: users, screens, data and migrations, background work, outside services, money, security, the people who run it.
5. Say what gets worse, what breaks first at ten times the size, how to undo it, and which fact would change your mind. If the second effects are worse than the problem, choose again. Keep the rejected choice among the options.

**Have the design attacked.** Start one fresh `general-purpose` agent. Give it the project, the needs and your draft, and ask it to prove the design wrong: which part fails first with real customers, what was chosen because it was easy, which simpler or better-suited option was never considered, what a specialist in this kind of product would laugh at, and which claim has no proof. It must open the code and at least one real system of this kind. It must open the cited lines behind each recommended change and say which do not prove what is claimed. It asks above all whether the fix really removes the problem: follow one failure from start to end in the code. It writes objections only, no praise. Answer each in Challenge and change the design where it is right. If you cannot start an agent, do it yourself after a break from the text, and write `same agent`: that keeps the draft valid, but approval is refused until somebody else has raised three. When an objection changes a decision, send the new version to a fresh agent once more; a repaired design is a new design.

**Fill every row of Interactions and of the Checklist.** `no`, `unknown` and `n/a` with its reason are honest answers and often the most useful lines on the page. Do not write a sentence only to fill a cell. A `yes` needs proof.

**List the questions**: what you asked, the answer, and who or what answered it: code, a measurement, the owner, research, or nobody yet.

Prediction is not evidence. Mark what you expect but have not seen `[inferred]`, and end with what you are least sure of.

```
kit platform reasoning --repo .
```
When it passes, it prints the Short answers table, which is what the owner sees. Write that table last, from the finished decisions.

It checks that this is complete and matches the draft: at least two options, a second step, a cost, real citations, a verdict on all eighteen parts, proof from outside for every change, three objections answered, a decision for every need in trouble. It cannot tell whether the thinking is good, so read it once more as the owner would. Approval is refused without it.

A recommendation changes nothing. The rules describe the system as it is; a bigger change goes through `/zi-architecture` after the owner says yes.

## Step 7: draft the rules
A rule is worth writing when breaking it would hurt a need. Aim for five to fifteen. For each:
- **one sentence that can be broken**: "Database access only through Prisma, only in `src/db`". "Write clean code" is not a rule.
- **Why**: the reason, so a later reader can tell when it stops applying.
- **Serves**: the need ids. A rule that serves no known need is a preference; ask the owner or drop it.
- **Already broken?** A `script` rule shows it by itself. When the code breaks a `review` rule today, write the rule as it should be, and the places that break it under Open questions, so that nobody thinks it holds.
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

## Step 8: validate, show, and let the owner approve
```
kit platform validate --repo .
```
Fix every problem and run it again until it passes. It also lists code that already breaks a drafted rule.

Then show the owner the **Short answers table and nothing else**, exactly as the command printed it, and ask for the one thing in its last row. No diagram, no list of decisions, no file to read. When they ask "why" or "show me more", answer that one question in the same style: one question, one short answer. `REASONING.md` is the record behind it; offer it only when they ask for it.

Before approval, go through the rest in the same style, a few rows at a time: what does not fit or is strained; the needs in priority order; each rule with its why and whether a script or a reviewer enforces it; the existing violations; the open questions. Ask which to change, edit the draft, validate again, and repeat until they have no more changes.

For existing violations the owner chooses: fix them first, or accept them as a baseline. Accepted ones stay listed and may only shrink; every new one is blocked.

Then give the owner the command to run themselves, by typing it after `!` in this prompt, with their own name:
```
! kit platform approve --repo . --by "<their name>"
```
With an accepted baseline, add `--accept-debt`. Do not run this command, and do not ask for a yes so that you can. If it refuses, show its reason and go back to the draft.

When it has run, confirm with `kit platform check --repo .`. Offer `kit platform install-hook --repo .`, which checks the rules before every commit on this machine. Then commit `docs/platform/` and any new research on a branch `platform/r<revision>`, push it, open a pull request titled `platform: r<revision>`, and merge it only when the owner says so, with `kit lane merge --pr <url> --repo . --by <name>`. The rules hold for every lane from that merge on.

## Step 9: re-run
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

Repeat Step 5 for each need that is new or changed, update `REASONING.md` for what changed, then Step 8. If nothing needs to change, say so, delete the draft, and stop: an unchanged revision is a good result.
