# Platform: {{project}}

- Project: {{project}}
- Date: {{date}}
- Commit: {{commit}}
- Priorities: proposed

<!-- Filled by /zi-platform as docs/platform/PLATFORM.draft.md. The owner approves it with `kit platform approve`; nobody
     edits the approved PLATFORM.md. Every fact carries its evidence: [verified: path:START-END], [measured: command => result],
     [human: Name YYYY-MM-DD], or [unknown]. A guess is never evidence. A pipe inside a table cell is written \|. -->

## Purpose

{{what the platform is for, who uses it, and what it must not become}}

## Inventory

<!-- What the system runs on today. `kit platform scan` prints rows with their file and line. -->

| Area | Choice | Version | Evidence |
|---|---|---|---|
| {{database, orm, queue, auth, hosting, …}} | {{choice}} | {{version}} | [verified: {{path}}:{{line}}] |

## Needs

<!-- Consistency, read/write balance, data size and growth, speed, cost of a failure, and whatever else this system needs.
     Priority 1 wins when two needs conflict; each number once. The order is the owner's: `Priorities: proposed` until they agree it, then `confirmed by <name>`. No answer yet: Value `unknown`, Source [unknown],
     or a researched suggestion with [proposed: where the number comes from], which the owner must accept or change. -->

| Id | Need | Value | Priority | Source |
|---|---|---|---|---|
| N1 | {{need}} | {{value, with its unit}} | 1 | [human: {{name}} {{date}}] |

## Fit

<!-- One row per need. Verdict: fits | strained | does-not-fit | unknown. `fits` rests on a strong source and on a real
     system like this one. `strained` and `does-not-fit` may rest on this project's own evidence instead ([verified: …],
     [measured: …], [human: …]): a missing backup needs no outside source. -->

| Need | Verdict | Why | Sources |
|---|---|---|---|
| N1 | {{verdict}} | {{why}} | [docs: {{url}} @ {{version or date}}] [system: {{name}}, {{url}}] |

## Rules

<!-- Enforced by: `script` (has a check below) or `review` (a person or the reviewer agent judges it; nothing blocks it). -->

| Id | Rule | Why | Serves | Enforced by |
|---|---|---|---|---|
| P1 | {{rule}} | {{why}} | N1 | {{script or review}} |

## Checks

<!-- One entry or more per `script` rule; optional "message". Type-only imports count as imports. Kinds:
     forbid-dependency  {packages}                     no package file lists any of them
     require-dependency {packages}                     at least one of them is listed
     forbid-import      {packages, except: [globs]}    imported nowhere but in except
     forbid-pattern     {pattern, in: [globs], except} the regular expression matches in none of these files
     require-pattern    {pattern, in: [globs]}         it matches in every one of these files, and there is one -->

```json
[
  { "rule": "P1", "kind": "forbid-dependency", "packages": ["{{package}}"] },
  { "rule": "P1", "kind": "forbid-import", "packages": ["{{package}}"], "except": ["{{folder}}/**"] }
]
```

## Open questions

<!-- `- none`, or one bullet per unknown. -->

- U1. {{question}} [unknown] Resolve by: {{method}}
