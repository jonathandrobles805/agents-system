---
name: zi-run
description: "Runs or resumes one lane by its slug, from agreed goal to merged PR, stage by stage as kit lane next-step decides, pausing for the human's approval and merge. Use after /zi-start, to resume a lane, or with --queue to work through the roadmap. Not for work with no agreed goal (use zi-start) or a small change without a lane (use zi-quick)."
argument-hint: "<slug> | --queue"
allowed-tools: Read, Agent, Skill, AskUserQuestion, Bash(gh auth status), Bash(kit lane next-step *), Bash(kit lane next *), Bash(kit lane goal-set *), Bash(kit lane roadmap-set *), Bash(kit lane start *), Bash(kit lane advance *), Bash(kit lane check *), Bash(kit lane scope *), Bash(kit lane gate *), Bash(kit lane publish *), Bash(kit lane ci *), Bash(kit lane merged *), Bash(kit lane unknowns *), Bash(kit lane precheck *), Bash(kit validate_docs *), Bash(cd *), Bash(bash scripts/sync.sh*), Bash(git fetch *), Bash(git switch *), Bash(git add *), Bash(git commit *)
---

# Run a lane

Requires: Claude Code. Needs: `kit` (`command -v kit`), `gh` (`gh auth status`). One fails:
name it and stop.

Run: $ARGUMENTS

## Rules
- You orchestrate. Never write code, tests, specs, reviews or lessons yourself: every stage is an
  agent, a stage skill or a kit script.
- `kit lane next-step` decides the stage. Never guess it. Only `kit lane advance` moves a lane.
- Spawn only the agent next-step names in `agent`, with the lane's worktree as its working
  directory. `agent: null` means a script or the human acts.
- Relay every refusal verbatim. Never work around a precondition.
- Human decisions happen only through their command (`kit lane merge`, `signoff`, `resolve`,
  `resume-all`), on their yes. Never write an approval or sign-off into a file; it counts for
  nothing. **Merge only when they say so**. Never `gh pr merge`; never `gh pr checks`.
- Ask the human's name once; use it for every `--by`. Never take it from git.
- An agent returns and next-step shows the same stage: spawn it once more; still the same, stop.
- Anything this skill does not cover (a stage, an exit code): stop and show it verbatim.

## Workflow
Copy this checklist and repeat it until a stop:
- [ ] 1. `kit lane next-step <slug> --repo .`; read `stage`, `agent`, `reason`, `sync`.
- [ ] 2. Do that stage's step below.
- [ ] 3. Run next-step again. Stop at `escalated`, `stopped`, `refused`, `done`, or where a
  step says stop.

`rerouted` in the answer: the work type changed from the debugger's evidence; go on under the new
profile. A stage the profile lacks is never returned.

| stage | who acts |
|---|---|
| `start` | the human |
| `research` | researcher, through `/zi-research` |
| `plan` | planner and spec-critic, through `/zi-plan` |
| `approve` | **Pause 1**: the human; the planner on Changes and Approve |
| `lane` | script |
| `test` | tester |
| `build` | implementer; the tester when `advance` refuses |
| `gate` | script; the implementer on a FAIL |
| `review` | reviewer, through `/zi-review` |
| `wait-merge` | **Pause 2**: the human |
| `retro` | retro, through `/zi-retro` |
| `escalated` | the human |
| `stopped` | the human |
| `security-signoff` | **Pause**: the human |
| `refused` | the human |
| `done` | nobody |
| `reproduce` | debugger (fix, incident) |
| `scope` | script (fix, incident) |

## Steps

### start (human)
Stop: "No agreed goal; run `/zi-start`." Never invent a goal.

### research (researcher, through /zi-research)
1. `kit lane goal-set <slug> running`, then `kit lane roadmap-set <slug> researching`.
2. Run `/zi-research <slug>`. Write no questions; spawn no researcher.
3. zi-research's Next is `stopped:` or `fix Failed first:`: show its Output and stop; do not re-run.

### plan (planner and spec-critic, through /zi-plan)
- fix, incident: spawn `planner`: "Lane `<slug>`. Write docs/specs/<slug>.md from the goal and
  progress.md ## Reproduction: Files to change from its `files:` list, one done-criterion per
  *Done looks like* item plus the pinning test it proposes. Set status waiting-approval. Stop."
  Then `kit validate_docs docs/specs/<slug>.md --repo <worktree>`. Fails: the planner fixes it
  once; fails again: stop.
- Every other type: run `/zi-plan <slug>` steps 2–4 only (planner, `kit lane unknowns`,
  spec-critic, validate, `kit lane precheck`). Then `kit lane roadmap-set <slug> waiting-approval`.
- Every `G<n>` in the goal maps to a done-criterion; an unmapped one is a critique item.

### approve (Pause 1: the human)
1. Show the spec's `## Summary` and its Critique items with answers.
2. AskUserQuestion: Approve / Changes / Stop. Headless: show the Output and end.
   - Changes: give the planner their words as a critique item; back to plan. After 3 rounds,
     stop.
   - Stop: `kit lane roadmap-set <slug> queued`, `kit lane goal-set <slug> agreed`; end.
3. Approve: spawn `planner`: "Lane `<slug>`. Set Status: approved in the spec header. Leave
   the Approval section as it is. Stop."
4. `git switch -c spec/<slug>`. The branch exists: show it and stop.
   fix, incident: `cp <worktree>/docs/specs/<slug>.md docs/specs/<slug>.md`, unchanged;
   `kit lane scope` refuses a spec that differs from the merged one.
   `git add docs/specs/<slug>.md docs/research/ ROADMAP.md`, `git commit -m "spec: <goal>"`.
5. `kit lane publish <slug> --branch spec/<slug> --title "spec: <goal>" --body
   "Spec: docs/specs/<slug>.md"`. It pushes and prints the PR URL. Refused: show it and stop.
6. `kit lane merge --pr <url> --by <name>`. This records their approval. Refused: show the
   reasons and stop.

### lane (script)
1. `kit lane start <slug>`. Refused with "worktree already exists": this is a resume; next-step.
2. `cd <worktree> && bash scripts/sync.sh`.
   - exit 3, conflict: the implementer may resolve the first (one of its 3 attempts; it records
     it under Uncertainties in progress.md). A second is an escalation.
   - exit 4: no test command configured. Stop and ask the human for one.
   - Tests fail after a clean merge: `kit lane check <slug> sync "<test command>"`, quoted as
     one argument; it counts as a failed attempt.
3. Never `--force`, `reset --hard` or `checkout -- .`.

### reproduce (debugger; fix, incident)
`kit lane advance <slug> reproduce`, then spawn `debugger`: "Lane `<slug>`. Reproduce the goal's
symptom, localize the cause, propose the pinning test and list the files the fix needs, all in
progress.md under ## Reproduction, ending with one `cause:` line. Stop."

### scope (script; fix, incident)
After the spec PR merged: `git fetch origin && kit lane scope <slug>`. Refused: relay and stop.

### test (tester)
`kit lane advance <slug> test`, then spawn `tester`: "Lane `<slug>`. Write the tests for every
done-criterion and their negative and edge cases per your rules. Run them red. Fill the Red run
column. Stop."

### build (implementer)
1. `kit lane advance <slug> build`. Refused: give the tester its reasons; back to test.
2. Spawn `implementer`: "Lane `<slug>`. First commit a stub for every file in Files to create.
   Read lane.json, the spec, every file in Files to read first and Files to change, LESSONS.md
   and the tests. Make them green criterion by criterion without changing their assertions.
   Update progress.md and commit after each. Stop when all are green or Escalation is filled."
3. Give it no summary of the code; it reads the files itself.

### gate (script)
`kit lane gate <slug>`, plus `--sync` when next-step says `"sync": true`.
- exit 0, PASS: after `--sync`, `kit lane publish <slug>`. Then next-step.
- exit 1, FAIL: next-step; `escalated` means stop. Otherwise spawn `implementer` with only the
  report: "Lane `<slug>`. The gate failed: <report>. Fix exactly these, commit, stop."
  A `protected-files` FAIL: the implementer undoes that change.
- exit 2, refused: relay. Uncommitted changes: the implementer commits them. A `--sync`
  conflict parks the lane: stop for the human.
- Never start a reviewer without a PASS for the lane's HEAD.

### review (reviewer, through /zi-review)
1. No PR yet: `kit lane publish <slug>`, then `kit lane roadmap-set <slug> in-review --pr <url>`.
2. `kit lane advance <slug> review`. Refused: give the implementer its reasons, or go to gate.
3. Run `/zi-review <slug>`. The lane parks after its last round: stop.

### security-signoff (Pause: the human)
Show the reason, the PR and the verdict; ask whether they sign off the lane's HEAD.
On their yes only: `kit lane signoff <slug> --by <name>`. A later commit makes it stale.

### wait-merge (Pause 2: the human)
1. `kit lane ci <slug> --wait`.
2. Show the PR, the CI state, the verdict and, from the events log, edits blocked, red runs,
   green runs and stop refusals. Ask whether to merge.
3. On their yes only: `kit lane merge <slug> --by <name>`. Refused: show the reasons and stop.
4. `--queue`: go on with other lanes. Otherwise end the turn.

### retro (retro, through /zi-retro)
1. `git fetch origin && kit lane merged <slug> --repo . --pr <url>`.
2. Run `/zi-retro <slug>`; it runs kit lane finish. Never finish a lane that is not merged.
3. `kit lane goal-set <slug> done`.

### escalated, stopped, refused (the human)
- `escalated`: show `reason` and progress.md's Escalation verbatim;
  `kit lane roadmap-set <slug> escalated`. They clear it with
  `kit lane resolve <slug> --by <name> --note "<what they decided>"`. Never edit the Escalation.
- `stopped`: show its `by` and `reason`. Only `kit lane resume-all --by <name>` lifts it.
- `refused`: show the reason verbatim. Never pick a profile yourself.

## Resume
Run the Workflow. next-step reads the lane's files, so it picks up where the lane stopped.

## Stop
Only the human stops lanes, with the kill switch. Then every lane is `stopped` (see above).

## Queue mode
1. `kit lane next --repo .`: exit 0 gives a slug; run the Workflow for it. Exit 2: report why.
2. Run independent lanes in parallel, each agent in its own worktree. A pause in one lane never
   blocks the others.
3. Stop when `next` exits 2 and every lane in flight is at a pause.

## Output
At every stop:
```
Lane: <slug> (<work type>, size <S|M|L>, risk <risk>)
Stage: <stage>   Round: <n>/<limit>
Why: <next-step reason, verbatim>
Your move: <the question, or the exact command>
PR: <url | none>
```
At `done`, add: lessons written, and the debt count from `/zi-status`.

## Example
Input: `/zi-run csv-export` (goal agreed, research indexed)
Output after plan:
```
Lane: csv-export (feature, size M, risk normal)
Stage: approve
Why: spec waits for the human
Your move: Approve / Changes / Stop
PR: none
```
