---
name: zi-start
description: "Agrees the end goal of one lane with the human, sets its work type, risk and size, writes the goal file and the roadmap row, then hands off to /zi-run. Use when there is something to build, fix or answer and no agreed goal yet."
argument-hint: "[<work type>] <what you want, in one sentence>"
allowed-tools: Read, Write, Bash, AskUserQuestion, Skill
---

# Start a lane

Run: $ARGUMENTS

## Rules
- One lane per goal. Never start research or write a spec here.
- Work types are the profiles `kit lane profiles` prints: architecture, docs, `feature`, fix,
  incident, investigation, migration, refactor, security, skill-development, ui.
- Ask the human's name once; use it for every `--by`. Never take it from git.
- Never `gh pr merge`. Merge only through `kit lane merge`.
- Never remove a goal header field to pass a check; fix its value.
- Anything not covered here: stop and show it verbatim.

## Steps

### 1. Work type
1. If the first word of $ARGUMENTS is a work type, use it.
2. Else map the words: a new capability → `feature`; something broken → fix; a screen or
   style → ui; "why does", "how does", "where is" → investigation; production down → incident;
   a schema or data move → migration; a security concern → security; a restructure with no
   behaviour change → refactor; docs only → docs; the declared architecture → architecture;
   a kit skill → skill-development.
3. Ambiguous between two types: ask one question with those two options.
4. Still unknown: `fix (provisional)`, Size M. The debugger's `cause:` line settles it:
   `kit lane next-step` reports `rerouted` and the lane goes on under the new profile.
   Never rewrite the work type yourself.
5. Not built yet: docs, investigation, skill-development, and ui at size S or M.
   `kit lane next-step` and `kit lane start` refuse them (#57-#59). Tell the human, and stop
   unless they want the goal recorded for later.

### 2. Understand
1. Read `ROADMAP.md`, `ARCHITECTURE.md` and `docs/goals/`, so the goal neither exists already
   nor conflicts.
2. Ask, one question at a time, only what is still unclear: the observable end state; who
   benefits and how they notice; what is not part of it; constraints (what must not change or
   must be used, deadlines, performance, compatibility); assumptions the code may not support.
3. More than about 5 done-criteria or more than a few files: propose a split; the human picks.
4. An outcome that is not observable: rewrite it with the human until it is.
5. Stop asking when every goal template section can be filled without inventing anything
   (usually 3 to 6 questions).

### 3. Agree
1. Show `## Done looks like` and `## Not in this goal`. Ask: "Is this the end goal, exactly?"
2. Revise until they say yes, at most 3 rounds; then stop and say what is still unclear.
   "Sounds good" to a vague list is not a yes.

### 4. Record
1. Slug: kebab-case, at most 40 characters.
2. `kit lane template goal --slug <slug>` and write `docs/goals/<slug>.md` from it, with
   `Status: agreed`, the agreed-by line and these header fields:
   ```
   - Work type: <type>
   - Risk: <normal|high>
   - Size: <S|M|L>
   - Domain: <comma-separated domains this touches>
   ```
   Size: S = one domain, no interface, schema or data change, no new dependency; M = two domains
   or one such change; L = more, or unknowns research cannot settle. Unsure: the larger.
   Size never removes a stage that risk adds; the controller may only raise it.
   Risk is always high for migration and security (`force_risk` in `kit/workflows/<type>.json`).
3. `kit validate_docs docs/goals/<slug>.md --repo .`. A `goal-work-type`, `goal-risk` or
   `goal-size` violation: fix that field, then run it again.
4. Add the row to the `ROADMAP.md` table
   (`| <name> | <slug> | <milestone> | queued | — | — | — |`) and to `## Queue`; when other
   items are queued, ask where it goes.
5. `kit lane next-step <slug> --repo .` must answer the stage after `start` in the profile
   (`research` for `feature`). Anything else: show it and stop.
6. Commit both on branch `goal/<slug>`, push, open a PR titled `goal: <name>`, then
   `kit lane merge --pr <url> --repo . --by <name>`. The human's yes in step 3 is the approval.
   It waits for CI and merges only when every required check passed. Refused: show the reasons
   and stop.

### 5. Hand off
Ask: "Run it now (`/zi-run <slug>`), queue it for later, or stop here?" On run: invoke
`/zi-run <slug>`. Each stage's agent comes from `kit lane agent-for <type> <stage>`, read by
`/zi-run`, not here.

## Output
```
Goal: <slug> (<type>, size <S|M|L>, risk <normal|high>)
File: docs/goals/<slug>.md · PR: <url> (merged)
Next: <stage from next-step> · <running /zi-run | queued | stopped>
```

## Example
Input: `/zi-start fix the CSV export drops the last row`
Output:
```
Goal: csv-last-row (fix, size S, risk normal)
File: docs/goals/csv-last-row.md · PR: https://github.com/o/r/pull/41 (merged)
Next: lane · running /zi-run
```
