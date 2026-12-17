# Phase 1 · Discover: which file does each box

Goes with `PLAN.md` version 1.3. Status: approved.

**The short version:** the diagram has 24 boxes. **12 of the skill's 33 files** run them.

## Contents

1. How to read this
2. The diagram, section by section
3. The arrows
4. The 12 files and what each one does
5. What runs in order and what runs together
6. Where the other 21 files go

---

## 1. How to read this

| Color in the diagram | What does the work |
|---|---|
| Purple: Script | A `.js` file. It gives the same answer every time |
| Blue: AI | Claude, following a `.md` instruction file |
| Yellow: You | The runner stops and waits for you |
| Green: Result | A file saved in the project, or the end of the phase |
| Pink: Checklist | Required fields in a `schemas/` file |

Two files work behind every box, so the tables do not repeat them:

- `SKILL.md` tells Claude how to move from one step to the next.
- `scripts/runner.js` gives the current step and refuses to move on until it passes.

## 2. The diagram, section by section

### Section A: Start

| # | Box | Step | File that does it | What it does |
|---|---|---|---|---|
| 1 | Your platform or idea | Before 1.1 | `SKILL.md` | Starts when you run `/zi-platform` |
| 2 | Is anything built? | 1.1 | `scripts/runner.js` | Asks you, then picks the existing path or the idea path |

### Section B: Read the project

Only for projects that already have something built.

| # | Box | Step | File that does it | What it does |
|---|---|---|---|---|
| + | Make the map (added from your notes) | 1.2 | `scripts/inspect_project.js` | Lists every file, import and export, and compares the list with the real files |
| 3 | Inspect the project | 1.3 | `scripts/inspect_project.js` | Runs the five scans below. Changes nothing. What the scans miss, the Reader reads at step 1.4 |
| 4 | Files and packages | 1.3 | `scripts/inspect_project.js` | Lists packages and versions |
| 5 | Database | 1.3 | `scripts/inspect_project.js` | Lists tables, fields and links |
| 6 | Screens and APIs | 1.3 | `scripts/inspect_project.js` | Lists pages and endpoints |
| 7 | Login and roles | 1.3 | `scripts/inspect_project.js` | Lists how people sign in and what each role can do |
| 8 | Hosting and tests | 1.3 | `scripts/inspect_project.js` | Lists where it runs and what is tested. Names of secrets only, never their values |
| 9 | What exists today | 1.4 | `agents/reader.md`, `schemas/architecture.json`, `scripts/render.js` | The Reader writes `today.json` in the shared format, then `render.js` makes `current-system-inventory.md` from it |
| 10 | Follow one key action | 1.4 | `agents/reader.md` | Follows one action from the screen to the database, with a file and line at each point |

### Section C: Ask you

| # | Box | Step | File that does it | What it does |
|---|---|---|---|---|
| 11 | What is still missing? | 1.5 | `scripts/runner.js` | Lists the required topics that have no answer yet |
| 12 | We must know | 1.5, 1.6 | `schemas/phase-1.json` | Holds the seven required topics |
| 13 | Ask you | 1.6 | `references/phase-1-discover.md`, `scripts/render.js` | Asks three questions at a time, then makes `project-overview.md` |
| 14 | Products you like | 1.6 | `references/phase-1-discover.md`, `scripts/render.js` | Asks for up to three, with links, then makes `reference-platforms.md` |

### Section D: Separate facts from guesses

| # | Box | Step | File that does it | What it does |
|---|---|---|---|---|
| 15 | Sort every answer | 1.7 | `references/phase-1-discover.md` | Marks each item as a fact, a guess or a conflict |
| 16 | Facts | 1.7 | `schemas/phase-1.json`, `scripts/render.js` | Rejects a fact with no proof, then makes `findings.md` |
| 17 | Guesses and conflicts | 1.7 | `schemas/phase-1.json`, `scripts/render.js` | Makes `open-questions.md`. Each one is asked again or marked unknown |

### Section E: List the problems and prove them

| # | Box | Step | File that does it | What it does |
|---|---|---|---|---|
| 18 | Each problem needs | 1.8 | `schemas/phase-1.json` | Requires where it is, what it causes and how sure we are |
| 19 | List the problems | 1.8 | `references/phase-1-discover.md`, `scripts/render.js` | Lists problems with no fixes yet, then makes `initial-assessment.md` |
| 20 | Is every claim proven? | 1.9 | `scripts/check_proof.js` | Opens each cited file or answer and confirms the proof is really there |

### Section F: You approve

| # | Box | Step | File that does it | What it does |
|---|---|---|---|---|
| 21 | One-page summary | 1.10 | `references/phase-1-discover.md` | Explains the result in plain words, in the chat |
| 22 | Do you approve? | 1.11 | `scripts/runner.js`, `templates/edit-guard.js` | Waits for your command. The guard blocks Claude from approving |
| 23 | Fix what is wrong | 1.11 | `references/phase-1-discover.md`, `scripts/check_proof.js` | Fixes what you named, checks the proof again, and returns to the summary |
| 24 | Phase 2 | After 1.11 | `scripts/runner.js` | Locks the approved files and opens Phase 2 |

## 3. The arrows

`flow.json` holds every arrow, and `scripts/runner.js` follows it.

| Arrow | Goes to |
|---|---|
| Is anything built? Yes | Make the map |
| No, only an idea | What is still missing? |
| Ask again, or mark it unknown | What is still missing? |
| No, look again (existing project) | Follow one key action |
| No, look again (only an idea) | What is still missing? This is a correction, because an idea has no action to follow |
| Do you approve? No | Fix what is wrong, then the summary |
| Do you approve? Yes | Phase 2 |

After three failed tries at the same step, it stops and asks you.

## 4. The 12 files and what each one does

| # | File | Boxes it works on |
|---|---|---|
| 1 | `SKILL.md` | All. Also starts box 1 |
| 2 | `flow.json` | All the arrows |
| 3 | `package.json` | None directly. It lets Node run the scripts |
| 4 | `scripts/runner.js` | All. Also 2, 11, 22, 24 |
| 5 | `scripts/inspect_project.js` | 3, 4, 5, 6, 7, 8 and the added map |
| 6 | `scripts/check_proof.js` | 20, 23 |
| 7 | `scripts/render.js` | 9, 13, 14, 16, 17, 19 |
| 8 | `agents/reader.md` | 9, 10 |
| 9 | `references/phase-1-discover.md` | 13, 14, 15, 19, 21, 23 |
| 10 | `schemas/architecture.json` | 9 |
| 11 | `schemas/phase-1.json` | 12, 16, 17, 18 |
| 12 | `templates/edit-guard.js` | 22 |

**What Claude reads in Phase 1:** `SKILL.md`, `phase-1-discover.md` and, inside the Reader's own separate context, `reader.md`. The scripts run without being read. The schemas are read by the scripts.

## 5. What runs in order and what runs together

The main path is **synchronous**: one step finishes before the next one starts.

| Part | How it runs | Why |
|---|---|---|
| Section A to Section F | In order | Each section needs the saved result of the one before |
| Boxes 4 to 8, the five scans | Together | None of them needs another one's result |
| The Reader | In its own context, and the runner waits for it | Its result is needed for everything after it |
| Boxes 2, 13 and 22 | Stop and wait for you | You can close the chat and come back later, because progress is saved |

**The runner checks the saved file, not the agent's message.** Claude Code can run agents in the background, so without this rule the next step could start before the Reader finished.

## 6. Where the other 21 files go

Phase 1 does not use these, and they are not built until their own stage.

| Used for | Files | Count |
|---|---|---|
| Testing the skill | `evals/idea-only.json`, `evals/existing-project.json`, `evals/broken-architecture.json` | 3 |
| Phase 2 | `schemas/phase-2.json`, `scripts/check_trace.js`, `references/phase-2-define.md`, `templates/limits.json` | 4 |
| Phase 3 | `schemas/phase-3.json`, `scripts/check_design.js`, `scripts/validate.js`, `agents/challenger.md`, `references/design-rules.md`, `references/phase-3-design.md`, `templates/adr.md`, `templates/architecture.md`, `templates/migration-plan.md` | 9 |
| Phase 4 | `schemas/phase-4.json`, `scripts/check_change.js`, `scripts/detect_drift.js`, `references/phase-4-enforce.md`, `templates/architecture-check.yml` | 5 |
