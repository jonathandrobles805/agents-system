---
name: zi-start
description: "Agrees the end goal of one lane with the human, sets its work type, risk and size, writes the goal file and the roadmap row, then hands off to /zi-run. Use when the human asks for new work (a capability, a fix, a change or an answer) and no goal for it is agreed yet. Not for a lane whose goal is agreed (use zi-run) or a small change without a lane (use zi-quick)."
argument-hint: "[<work type>] <what you want, in one sentence>"
allowed-tools: Read, Write, Edit, AskUserQuestion, Skill, Bash(kit lane template *), Bash(kit validate_docs *), Bash(kit lane next-step *), Bash(git switch *), Bash(git add *), Bash(git commit *), Bash(git push *), Bash(gh pr create *)
---

# Start a lane

Requires: Claude Code. Needs: `kit` (`command -v kit`), `gh` (`gh auth status`). One fails:
name it and stop.

Run: $ARGUMENTS

## Rules
- A lane is one agreed goal carried through its stages to a merged PR. One lane per goal.
  Never start research or write a spec here.
- Ask the human's name once; use it for `Agreed by` and every `--by`. Never take it from git.
- The human's yes in step 3 is the only approval; never write one for them.
  **Merge only when they say so**. Never `gh pr merge`; never `gh pr checks`.
- Relay every refusal verbatim. Never work around a precondition.
- Never remove a goal header field to pass a check; fix its value.
- Headless (AskUserQuestion cannot be answered): show the Output and end.
- Anything not covered here: stop and show it verbatim.

## Workflow
Copy and tick:
- [ ] 1. Work type
- [ ] 2. Understand
- [ ] 3. Agree every value
- [ ] 4. Write and check, locally
- [ ] 5. Publish and merge
- [ ] 6. Hand off

## Steps

### 1. Work type
1. The first word of $ARGUMENTS names a file in `kit/workflows/` (without `.json`): use it.
2. Else map the words: a new capability → `feature`; something broken → fix; a screen or
   style → ui; "why does", "how does", "where is" → investigation; production down → incident;
   a schema or data move → migration; a security concern → security; a restructure with no
   behaviour change → refactor; docs only → docs; the declared architecture → architecture;
   a kit skill → skill-development.
3. Ambiguous between two types: ask one question with those two options.
4. Still unknown: `fix (provisional)`, size M. The debugger's `cause:` line settles it later;
   never rewrite the work type yourself.

### 2. Understand
1. Read `ROADMAP.md`, `ARCHITECTURE.md` and `docs/goals/`, so the goal neither exists already
   nor conflicts.
2. Ask, one question at a time, only what is still unclear: the observable end state; who
   benefits and how they notice; what is not part of it; constraints (what must not change or
   must be used, deadlines, performance, compatibility); assumptions the code may not support.
3. More than 5 done-criteria or more than 5 files (default 5; change after the evals):
   propose a split; the human picks.
4. An outcome that is not observable: rewrite it with the human until it is.
5. Stop when every goal template section can be filled without inventing anything, or after
   6 questions; then name what is still unclear in step 3.

### 3. Agree every value
1. Show every value the goal will hold:
   - slug: kebab-case, at most 40 characters
   - work type, risk and size
   - domain: free text, asked (e.g. api, db); a label nothing routes on
   - milestone: one from `ROADMAP.md` `## Milestones`, or ask
   - queue position, when other items are queued
   - `## Done looks like` and `## Not in this goal`
   - the PR title: `goal: <name>`

   Size: S = one domain, no interface, schema or data change, no new dependency; M = two domains
   or one such change; L = more, or unknowns research cannot settle. Unsure: the larger.
   Risk is high for migration and security (`force_risk` in `kit/workflows/<type>.json`).
2. Ask: "Is this the end goal, exactly?" Revise until yes, at most 3 rounds; then stop and say
   what is still unclear. "Sounds good" to a vague list is not a yes.

### 4. Write and check, locally
1. `kit lane template goal --slug <slug>`. Write `docs/goals/<slug>.md` from it with
   `Status: agreed`, `Agreed by: <name> and Claude on <today>` and the agreed values only:
   ```
   - Work type: <type>
   - Risk: <normal|high>
   - Size: <S|M|L>
   - Domain: <comma-separated domains>
   ```
2. `kit validate_docs docs/goals/<slug>.md --repo .`. A violation: fix that field once; fails
   again: stop and show it.
3. Edit `ROADMAP.md`: add `| <name> | <slug> | <milestone> | queued | — | — | — |` to its
   table and the slug to `## Queue` at the agreed position.
4. `kit lane next-step <slug> --repo .`:
   - the stage after `start` in `kit/workflows/<type>.json`: go on.
   - `refused`: show the reason verbatim. Ask: keep the goal for later, or drop it? Keep: go
     on; the queue skips it until the kit can run it. Drop: undo both edits and stop.
   - anything else: show it and stop.

### 5. Publish and merge
1. `git switch -c goal/<slug>`. The branch exists: the slug is taken; agree a new one, back
   to step 3.
2. `git add docs/goals/<slug>.md ROADMAP.md`, `git commit -m "goal: <name>"`.
3. `git push -u origin goal/<slug>`. Rejected: show the error verbatim and stop.
4. `gh pr create --title "goal: <name>" --body-file docs/goals/<slug>.md`. It prints the URL.
5. `kit lane merge --pr <url> --repo . --by <name>`. It asks the human, waits for CI and
   merges only when every required check passed. Refused: show the reasons and stop.

### 6. Hand off
Ask: "Run it now (`/zi-run <slug>`), queue it for later, or stop here?" Run: invoke
`/zi-run <slug>`; it reads each stage's agent from `kit lane agent-for <type> <stage>`.
Queue or stop: end.

## Output
At every stop:
```
Goal: <slug> (<type>, size <S|M|L>, risk <normal|high>)
File: docs/goals/<slug>.md · PR: <url | none>
Stage: <next-step stage | none>
Why: <next-step reason, verbatim | what stopped it>
Your move: <the question, or the exact command>
```

## Example
Input: `/zi-start fix the CSV export drops the last row`
Agreed in step 3: slug `csv-last-row`, fix, risk normal, size S, domain export, milestone M1.
Output after step 5:
```
Goal: csv-last-row (fix, size S, risk normal)
File: docs/goals/csv-last-row.md · PR: https://github.com/o/r/pull/41
Stage: lane
Why: agreed goal; a fix lane opens from the goal alone
Your move: Run it now (/zi-run csv-last-row), queue it for later, or stop here?
```
