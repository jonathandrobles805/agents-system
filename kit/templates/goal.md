# Goal: {{feature}}

- Slug: {{slug}}
- Date: {{date}}
- Agreed by: {{human name}} and Claude on {{date}}
- Status: {{draft|agreed|running|done}}
- Work type: {{feature|fix|ui|refactor|docs|investigation|security|architecture|migration|incident}}
- Risk: {{normal|high}}
- Size: {{S|M|L}}
- Domain: {{comma-separated domain skills, e.g. api, db}}
- Request: {{clear|vague}}

<!-- Work type selects the workflow profile (kit/workflows/<type>.json); the controller refuses an unknown one.
     Size: S = one domain, no interface/schema/data change, no new dependency; M = two domains or one such change; L = more.
     Size changes research width and whether the critic runs; it never removes a stage risk adds. Risk high adds threat model,
     second reviewer and security sign-off, and requires the container sandbox. /zi-work fills these provisionally.
     Request: clear when it states its choices, else vague (the check warns on a vague goal with no Decisions). -->

## What we want

{{two to five sentences, in the human's words, of the end state}}

## Who it is for

- {{user or system that benefits, and how they will notice}}

## Done looks like

<!-- Observable outcomes. These become the spec's done-criteria. -->

- G1. {{observable outcome}}
- G2. {{observable outcome}}

## Not in this goal

- {{explicitly excluded}}

## Constraints

- {{must use X / must not change Y / performance / compatibility / deadline}}

## Open points settled during discussion

<!-- Every delegated decision ("use your recommendation": → delegated: <the option chosen> (D<n>)) and every [proposed]
     value, so the human sees at approval what Claude chose for them. Nothing here is still open: an agreed goal holds no
     open point outside the [open] tags. -->

- {{question that came up}} → {{what we decided}}

<!-- Intake (checked by `factory intake check`, rules C1-C9, when factory-core is installed). In the sections below every
     field (a `- ` line or a table row) carries exactly one tag:
       [verified: path:line] `quoted text`   a fact read in the code (the quote must be on that line)
       [verified: factory <command>]          a fact a read-only factory command gives (impact, sections, cards, packs, map skips, intake facts)
       [decided: <name>, YYYY-MM-DD, D<n>]    a choice a named person made in this conversation: D<n> is their answer in ## Decisions,
                                              or R<n> the line of ## Request that already states it
       [proposed: <who>, <why>]               a value Claude estimates and the human reviews at approval: only Change type
                                              (when inferred), Size, One PR and Implementation
       [open: <question>]                     not settled; the goal cannot be agreed while one is left
     A required row nobody decided stays [open] (or [verified], when it is a fact). Your own choice is never [decided].
     Add [accepted: reason] to a line to accept its warnings. Never invent a fact or default a decision. -->

## Change type and size

<!-- Change type is the check's: feature, fix, refactor, config, security or migration. Size is the header's (S/M/L).
     One PR: yes, or the proposed split (a goal is one PR; split it before anything else).
     These are Claude's estimates: [proposed: <who>, <why>], unless the human stated them ([decided]). An implementation
     detail Claude chose instead of asking goes here too: "- Implementation: <choice> [proposed: <who>, <why>]". -->

- Change type: {{feature|fix|refactor|config|security|migration}} [proposed: {{who}}, {{why}}]
- Size: {{S|M|L}} [proposed: {{who}}, {{why}}]
- One PR: {{yes}} [proposed: {{who}}, {{why}}]

## Contract

<!-- One row per name that changes. A rename is `old → new` in Name, a type change `string → number` in Type.
     Nullable: yes, no, or required (an input the caller must send); - when not known. Change: add, change or remove.
     From the code where it exists ([verified: path:line], quoting the name), decided where it is new. -->

| Name | Type | Nullable | Example | Change | Tag |
|---|---|---|---|---|---|
| `{{name}}` | {{type}} | {{yes, no or required}} | `{{example}}` | {{add, change or remove}} | {{tag}} |

## Data source

<!-- For each new value: stored (table and column), computed (from what), or missing (a decision). -->

- {{value}}: {{stored in table.column|computed from …|missing}} {{tag}}

## Consumers

<!-- In the repo, as `factory intake facts` prints them: up to 50 in all, every file one line; past that, each file it
     names one line (impact's top-ranked, the targets' folder, every test of a target or a direct consumer), the rest
     counted per section (`- section <id>: <n> more`); the check fails past 100 lines. Outside: factory/map/consumers.json.
     The check also runs impact on the files that define the contract's existing names (`factory intake facts`).
     When impact's answer is partial or unknown: name every item it could not read (or count them, files per reason,
     callers per kind, mentions per folder, "<key>: <n>", as facts prints them), as the fact impact gives ([verified: factory impact <the same targets>]),
     or record what a person confirmed ([decided: …, D<n>]); never guess. -->

- {{path}} [verified: factory impact {{targets}}]
- section {{id}}: {{n}} more [verified: factory impact {{targets}}]
- Impact is {{partial|unknown}}: {{each item impact could not read}} [verified: factory impact {{targets}}]

## Compatibility

<!-- By rule: a removed or renamed name, a type or nullability change, a new required input, a changed meaning = breaking;
     an added optional name = additive. Only a break has the Breaking line (accepted or not, and how it is versioned),
     a decision; delete it for an additive change. When `factory intake facts --change` says breaking and the goal says
     additive, add "- Compatible: <how it is kept> [verified: path:line] `quote`". "- Rollout:", "- Platforms:" and
     "- Cleanup:" rows: required for a config or migration change, written for any infrastructure or behaviour change. -->

- Class: {{additive|breaking}} {{tag}}
- Breaking: {{accepted or not, and how it is versioned}} [decided: {{name}}, {{YYYY-MM-DD}}, D{{n}}]

## Security and privacy

<!-- One row per risk tag on a reached section (auth, payments, secrets, migrations, pii, wallet and marketplace tags):
     [verified] when the code shows the change does not touch that behaviour, else a person's decision. -->

- {{risk tag}}: {{decision, or what the code shows}} {{tag}}

## Acceptance criteria

<!-- 1 to 7, in EARS form: "When <trigger>, the <subject> shall <response>." / "While <state>, …" / "Where <feature>, …" /
     "If <unwanted condition>, then the <subject> shall <response>." One "shall" each, a literal expected value (a number,
     `code`, "text", null, true/false), a contract name or section:<id>. Every When on outside input has an If … then case.
     Every amount names its asset and decimals. Each becomes exactly one done-criterion with a test in the spec. -->

- AC1. When {{trigger}}, the {{subject}} shall {{response}}. Expect: `{{literal}}`. Covers: `{{contract name}}`. {{tag}}
- AC2. If {{bad input}}, then the {{subject}} shall {{response}}. Expect: `{{literal}}`. Covers: `{{contract name}}`. {{tag}}

## Glossary

<!-- Each domain term the request uses: a map id (route:/api/history, table:transactions, env:X), a file, or new. -->

- {{term}}: `{{map id|file|new}}` {{tag}}

## Facts looked up

- {{what was read}} → {{what it says}} {{tag}}

## Decisions

<!-- One entry per question asked, numbered; the answer word for word. An answer that does not fit its question is not
     an entry: ask once more in other words. "Use your recommendation" (or "My answer was: X Beyond that, use your
     recommendation.") is an answer: write "→ <their words>; so: <the option marked recommended>" (the conservative one only when none was). A bare "not one of my
     decisions" settles nothing and is never cited. Leave a field [open] only when no usable answer came. Never edit a
     logged question. A clear request with nothing asked: leave this section empty, or write "- None asked." -->

- D1: {{question}} → {{their answer}} [decided: {{name}}, {{YYYY-MM-DD}}]

## Request

<!-- The request exactly as the human gave it, as "> " lines; then what it already states, each R<n> a word-for-word piece
     of it, so a field can cite it (R<n>) instead of asking. Delete the R lines if it states no choice. -->

> {{the request, word for word}}

- R1: "{{the requester's words, copied from the request above}}" [decided: {{name}}, {{YYYY-MM-DD}}]
