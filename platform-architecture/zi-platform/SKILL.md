---
name: zi-platform
description: Acts as the software architect for a platform, existing or only an idea. Reverse-engineers what exists with file-and-line proof, interviews the owner about users, speed, uptime, privacy and budget, and records facts, open questions and problems for the owner to approve before any design. Use when someone wants to plan, design, restructure or "fix the architecture" of a platform or app, asks which tech stack to pick, wants microservices or a rewrite, or starts a new product and wants to begin coding. This version runs Phase 1, Discover.
hooks:
  PreToolUse:
    - matcher: "Bash|Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'G=""; for d in "$CLAUDE_PROJECT_DIR/.claude/skills/zi-platform" "$HOME/.claude/skills/zi-platform"; do if [ -f "$d/templates/edit-guard.js" ]; then G="$d/templates/edit-guard.js"; break; fi; done; if [ -n "$G" ]; then exec node "$G"; fi; if grep -qE "runner\.js[^;&|]*(approve|resume)"; then echo "zi-platform guard: only the owner may approve or resume" >&2; exit 2; fi; exit 0'
---

# zi-platform: the platform architect

Understand the project and the owner's vision first, design second, choose technology last, then enforce the result. This version runs **Phase 1, Discover**. Phases 2 to 4 (Define, Design, Enforce) are not built yet: when Phase 1 is approved, say so and stop.

`SKILL_FOLDER` in every instruction means `${CLAUDE_SKILL_DIR}`. Run every command from the project folder. Node 22 or newer is required; nothing else is installed.

## Ground rules

1. **Claude proposes, scripts and the Verifier check, only the owner approves.** Run `runner.js approve` only after the owner types yes in the chat, with their words in `--said`. Never write to `architecture/.state/`, and never say a phase is approved until `runner.js status` shows it.
2. **Evidence or it does not count.** Every claim cites a file and line with an exact quote, or the owner's recorded words. `check_proof.js` opens each one.
3. **Today, Target and Proposed never mix.** Phase 1 writes only Today: what the code proves. What the owner asks for is a wish, not a decision.
4. **Phase 1 is read only.** Change nothing outside `architecture/`. No fixes, no technology choices and no application code in this phase, even when the owner asks to skip ahead; see the last section of the Phase 1 instructions.
5. **Files, not messages.** Work counts once it is saved. The `.md` files in `architecture/` are made by `render.js`; change the data, never those files.
6. **Three tries, then the owner.** When the runner stops a step, explain what failed and wait.
7. **The readable files are always rendered from the data.** The runner renders after every passing step and before approval.

## The loop

```bash
node ${CLAUDE_SKILL_DIR}/scripts/runner.js next     # what is the current step, and what to do
# ... do the step, following the instructions for it ...
node ${CLAUDE_SKILL_DIR}/scripts/runner.js check    # pass: move on. fail: fix what it lists, or go back where it says
```

At step 1.9 every claim must be judged "supported" by a Verifier that did not write it:

```bash
node ${CLAUDE_SKILL_DIR}/scripts/verify_claims.js prepare                  # first pass, on a faster model
# where the claude command is signed in:  verify_claims.js run-cli --model fast
# otherwise, per batch: start one fresh agent on a faster model with agents/verifier.md, the batch file and the
# project folder, save its JSON answer, then: verify_claims.js record ANSWER-FILE --agent AGENT-ID --model fast
node ${CLAUDE_SKILL_DIR}/scripts/verify_claims.js prepare --model strong   # only what the fast pass disputed
# ... the same, on the strongest model, recorded with --model strong
```

Imports with no description are checked by script and never sent; every written sentence goes to a Verifier. `--agent` names the one fresh agent that wrote the answer: use its real id, and never record one agent's answer under two ids. A "partly" that is only a wrong citation, with the right line and quote, is fixed and accepted when recorded. Each part can be verified as soon as its Reader finishes: `verify_claims.js prepare --area AREA-ID`.

A claim judged "partly" or "not supported" must be corrected or removed, then verified again. Never write a verdict yourself.

Agents do the reading, so it does not depend on one context: one Reader per part of the code (step 1.4b), and Gap Hunters that look only for what everything else missed (step 1.8b). Start each as a fresh agent with its instructions file; where agents can run side by side, run them together.

Repeat until the runner reaches the approval step. If `next` says Phase 1 has not started, ask the owner whether anything is built yet (unless they said), then run `runner.js init --path existing` or `runner.js init --path idea`.

## Files

| File | Use |
|---|---|
| [references/phase-1-discover.md](references/phase-1-discover.md) | What to do at each step of Phase 1. Read the section the runner names |
| [agents/reader.md](agents/reader.md) | Instructions for the Readers: one fresh agent per part at step 1.4b (part mode), then one at step 1.4c (workflow mode) |
| [agents/researcher.md](agents/researcher.md) | Instructions for the Researchers at step 1.6b: one fresh agent per product the owner likes, reading its official and API docs |
| [agents/gap-hunter.md](agents/gap-hunter.md) | Instructions for the Gap Hunters at step 1.8b: two independent ones in round 1, then one new one per round while high gaps are found, three rounds at most |
| [references/discovery-catalog.md](references/discovery-catalog.md) | The 16 categories every Phase 1 marks present, absent or unknown, with the code signals and owner questions for each |
| [agents/verifier.md](agents/verifier.md) | Instructions for the Verifier at step 1.9. One fresh agent per batch from `verify_claims.js prepare`; it never sees how the claims were made |
| `scripts/parts.js` | Splits the code into parts for the Readers and merges their files into `today.json` (`propose`, `status`, `merge`) |
| `scripts/dependency_health.js` | Asks the npm registry whether each package is current, outdated or unmaintained (step 1.3) |
| `scripts/gaps.js` | The Gap Hunter rounds and the overlap estimate (`list`, `status`, `estimate`) |
| `scripts/verify_claims.js` | Builds the Verifier's batches and records its verdicts (`prepare`, `record`, `status`, `run-cli`) |
| `scripts/scope.js` | Used by the other scripts to repeat a Verifier's searches; no commands |
| `scripts/runner.js` | The steps, the checks, the saved progress and the owner's approval |
| `scripts/inspect_project.js` | The project map and the five scans (`map`, `scan`) |
| `scripts/check_proof.js` | Confirms every quote and that no secret was copied |
| `scripts/render.js` | Makes the readable `.md` files from the data |
| `schemas/` | The required fields for each file the skill writes |

Run the scripts; do not read them unless one fails in a way its message does not explain.

## Runner commands

| Command | Who | What it does |
|---|---|---|
| `init --path existing` or `--path idea` | Claude, after asking | Starts Phase 1 |
| `next` | Claude | Shows the current step |
| `check` | Claude | Checks the step and moves on, or lists what to fix |
| `missing` | Claude | Lists the unanswered topics and open questions |
| `status` | Anyone | Shows the step and whether each approval still holds |
| `reject --note "..."` | Claude, when the owner says no | Records why and goes back to fix it |
| `approve 1 --by NAME --said "..."` | Claude, only after the owner types yes | Renders the files again, then records the approval with the owner's words |
| `resume --by NAME --said "..."` | Claude, only after the owner says to go on | Lets a stopped step be tried again |

## What the owner sees

Plain words, short messages, at most three questions at a time. The owner gets, in `architecture/`:

- `current-system-inventory.md`: what exists, with proof (existing projects only)
- `project-overview.md` and `reference-platforms.md`: what the owner wants, in their words
- `findings.md` and `open-questions.md`: facts with proof, and what is still a guess or a conflict
- `initial-assessment.md`: the problems, with where, effect and how sure. No fixes yet
- A one-page summary in the chat, then the request to approve

**Being built, do not use yet:** [agents/problem-finder.md](agents/problem-finder.md) and [agents/problem-checker.md](agents/problem-checker.md) find and check problems; [agents/inventory-checker.md](agents/inventory-checker.md) looks for what the inventory missed; [references/interview.md](references/interview.md) asks what the owner wants; `scripts/problems.js` and `scripts/summary.js` make the list of problems and the one page. No step starts them until their test passes.
