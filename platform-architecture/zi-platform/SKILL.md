---
name: zi-platform
description: Acts as the software architect for a platform, existing or only an idea. Reverse-engineers what exists with file-and-line proof, interviews the owner about users, speed, uptime, privacy and budget, and records facts, open questions and problems for the owner to approve before any design. Use when someone wants to plan, design, restructure or "fix the architecture" of a platform or app, asks which tech stack to pick, wants microservices or a rewrite, or starts a new product and wants to begin coding. This version runs Phase 1, Discover.
hooks:
  PreToolUse:
    - matcher: "Bash|Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'G=""; for d in "$CLAUDE_PROJECT_DIR/.claude/skills/zi-platform" "$HOME/.claude/skills/zi-platform"; do if [ -f "$d/templates/edit-guard.js" ]; then G="$d/templates/edit-guard.js"; break; fi; done; if [ -n "$G" ]; then exec node "$G"; fi; if grep -qE "(runner|summary)\.js[^;&|]*(approve|resume)"; then echo "zi-platform guard: only the owner may approve or resume" >&2; exit 2; fi; exit 0'
---

# zi-platform: the platform architect

Understand the project and what the owner wants first; design second; choose technology last. This version runs **Phase 1, Discover**. Phases 2 to 4 are not built yet: when Phase 1 is approved, say so and stop.

`SKILL_FOLDER` means `${CLAUDE_SKILL_DIR}`. `PROJECT` is the folder of the owner's project. Node 22 or newer and gitleaks are needed; nothing else is installed.

## One command

```bash
node ${CLAUDE_SKILL_DIR}/scripts/discover.js PROJECT
```

Run it, do what it says, and run it again, until it says DONE. It does every step a script can do, names the agents to start, gives the next questions for the owner, and makes the page at the end. It keeps its place in `zi-architecture/`, so a new session goes on where the last one stopped.

When it lists agents, start them side by side in the background, each fresh, with exactly the instructions file, input and output it names. Ask the owner the questions while they work. Run the command again after each round of answers and when agents finish.

## Rules

1. **Change nothing outside `zi-architecture/`.** No fixes, no technology advice, no application code in this phase, also when the owner asks. Save it as a wish. The project's own `architecture/` folder is read, never written.
2. **Only the owner approves.** Run `summary.js approve` only after the owner typed yes in the chat, with those words in `--said`.
3. **No claim without proof**: a file, line and exact quote, or the owner's own words. The scripts open each one.
4. **The writer never checks its own work.** Reading, following and checking are done by the agents the command names, not by you.
5. **Say what is not known.** "Could not read" is never "not found". What was not read is told.
6. **An agent that fails is started once more. After the second time, tell the owner and go on without it only with a yes.**

## What the owner sees

Plain words, short messages, three questions at most. First what was found in one or two sentences, with the picture; then the questions; then the one page with yes or no. No talk about scripts, agents or files unless asked.

In `zi-architecture/`: `summary.md` (the page), `picture.html`, `catalog-info.yaml` (the parts, in Backstage's format; owners stay "unknown" until the owner says who), and the details: `current-system-inventory.md`, `project-overview.md`, `reference-platforms.md`, `findings.md`, `open-questions.md`, `initial-assessment.md`.

## Files

| File | Use |
|---|---|
| [references/interview.md](references/interview.md) | How to ask the owner, save the answers and sort them |
| [agents/inventory-checker.md](agents/inventory-checker.md) | Looks for tables and APIs the fixed rules missed |
| [agents/follower.md](agents/follower.md) | Follows one action from the user to the database |
| [agents/problem-finder.md](agents/problem-finder.md) | Reads one group of files for big problems |
| [agents/problem-checker.md](agents/problem-checker.md) | Tries to prove each problem wrong |

Run the scripts; do not read them unless one fails in a way its message does not explain.

## The earlier long run

Kept for the owner, and never started unless the owner asks for the long run by name: [references/long-run.md](references/long-run.md), with [references/phase-1-discover.md](references/phase-1-discover.md), [references/discovery-catalog.md](references/discovery-catalog.md), [agents/reader.md](agents/reader.md), [agents/researcher.md](agents/researcher.md), [agents/gap-hunter.md](agents/gap-hunter.md) and [agents/verifier.md](agents/verifier.md).
