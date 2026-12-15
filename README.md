# agents-system

A versioned kit for running Claude Code agents through a fixed, enforced pipeline on any repository:
research → plan → approve → build → review → merge → retro.

Start here:
- `docs/OPERATING-MODEL.md` — the operating model and roadmap (current)
- `docs/KIT-SPEC.md` — the contract for what gets built
- `docs/implementation-plan.md` — the original phase plan (historical; the roadmap now lives in OPERATING-MODEL §16)
- `docs/failure-modes-and-enforcement.md` — what each gate stops and how
- `docs/CI-CHECKS.md` — what each CI check checks, why some check nothing at first, and how to turn them on
- `docs/research/claude-code-features.md` — verified Claude Code features with citations
- `docs/decisions/` — why things are the way they are

## Install (per machine)

```
git clone https://github.com/jonathandrobles805/agents-system ~/agents-system
~/agents-system/install.sh          # symlinks agents, skills, and kit/ into ~/.claude; puts the `kit` launcher in ~/.local/bin
```

`~/.local/bin` must be on your `PATH` (set `KIT_BIN_DIR` to use another folder): agents run the kit's scripts as `kit <script> …`, a form Claude Code's permission rules were proven to approve, where the earlier `node "$HOME/…"` form was refused (#63; `npm run permissions:probe` re-checks it). The installer warns when `kit` on your `PATH` is not its launcher, and never replaces a `kit` it did not write.

Requires Node 22 or newer (the kit has no npm dependencies), git, and `gh` for GitHub features.

After pulling a new kit version, run `./install.sh` again. It warns about any project that was set up by an older version and needs `node ~/.claude/kit/scripts/bootstrap.js --repo <project> --upgrade` (or `--upgrade --all`).

## Run the kit's own checks

```
npm test
```

## Bootstrap a project

In the project, inside Claude Code: `/zi-bootstrap`. It detects the stack, asks the questions it must not guess (roadmap, WIP limit, layers, high-risk paths, commands), and generates `CLAUDE.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `DESIGN.md`, `LESSONS.md`, `docs/`, `.claude/settings.json` (hooks), `.claude/kit.json`, `scripts/sync.sh`, and the CI workflow. Without Claude: `node ~/.claude/kit/scripts/bootstrap.js --repo . --detect-only`.

## Set the platform rules

Run `/zi-platform` in Claude Code before the first research or migration. It reads your code, schema, infrastructure and past decisions, asks you for what those cannot tell, checks whether the architecture fits what the platform needs, and drafts `docs/platform/PLATFORM.draft.md`. You approve it by typing `! kit platform approve --repo . --by "<your name>"`.

From then on:
- research locks its question before it searches, and may only adopt an option within the rules;
- code that breaks a rule a script can check is stopped at an agent's commit, at the lane gate and in CI (`kit platform install-hook` adds your own commits);
- a decision record lists the rules it follows, and one that breaks a rule is refused;
- only you change a rule, by running `/zi-platform` again.

Rules marked `review` are read by the reviewer agent and by you; no script blocks them. Without an approved file nothing changes. Why it works this way: `docs/decisions/0020-platform-rules.md`.

## The pipeline

`/zi-start` (we agree the goal) → `/zi-run <slug>`. From there the system researches, plans, asks you to approve, writes tests (tester), builds (implementer), reviews (reviewer), waits for your merge, runs the retro, and picks the next feature. The next stage is always decided by `lane.js next-step` from files and git. The stage commands (`/zi-research`, `/zi-plan`, `/zi-implement`, `/zi-review`, `/zi-retro`) still exist for running one stage by hand. `/zi-status` and `/zi-dashboard` show where everything is.

## Proof

```
node planted-faults/run.js
```
Plants the 19 faults from the spec (unread edit, out-of-spec edit, deleted assertion, boundary violation, missed caller, false citation, open question, undeclared dependency, committed secret, oversize CLAUDE.md, removed hook, premature done, overlapping specs, evidence-free review, secret read, budget, merge conflict, broken kit, vulnerable dependency) and shows each caught by the gate that owns it. Runs in kit CI.

## Dashboard

`/zi-dashboard` (or `node ~/.claude/kit/dashboard/server.js --all`) opens a live page with two tabs.

**Architecture Canvas** shows the kit and the open project as one map, in five views: *System* (every command, agent, hook, check, script and CI job in layers, with the real edges between them), *Agents* (what each agent may touch, which hooks guard it, where a human pause sits), *Pipeline* (the `/zi-run` stages in order, which agents and commands run in each, and the pauses), *Dependencies* (pick any component and see everything a change to it can break, plus the test files and CI jobs that would run), and *Activity* (the hook event stream, this project's installed hooks against the kit's, and every map violation). Selecting a component opens an inspector with its purpose, its connections with the file and line behind each one, its tests, and its git history, and can link straight to the file on GitHub. The kit is shared; the state shown is per project, never mixed between projects.

**Worktrees** shows every feature's position on the pipeline, what needs you, each lane's criteria, drift, review state, and a button that opens Claude in a lane's worktree.

Every value comes from files and git; the page never shows an agent's claim. The map is derived from the files by `kit/scripts/arch_manifest.js` and compared with the hand-written purposes in `kit/manifest.json`. A component that exists without a purpose, a purpose without a component, a reference to something that does not exist, or an agent with Bash or Read tools but no guard hook is an error, and kit CI fails on it. `kit/architecture.json` is the committed snapshot of the map, so a pull request shows exactly which components and connections it changes. After a change that alters the map, run `npm run architecture:update` and commit the result; `npm run architecture` prints the map and its violations.

Status: Phases 1–4 and 6 complete. Next: `docs/FIRST-PROJECT.md`.
