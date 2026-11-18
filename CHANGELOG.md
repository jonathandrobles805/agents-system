# Changelog

All notable changes to the kit. Each entry names the decision or lesson that caused it.

## [0.3.0] - unreleased

### Changed (decision 0017: the 23 commands become 23 skills, each `zi-` plus its old name)
- **Re-run `./install.sh` after pulling.** Each command is now a skill in `~/.claude/skills/zi-<name>/`: `/run` is `/zi-run`, `/plan` is `/zi-plan`, `/review` is `/zi-review`, `/status` is `/zi-status`, `/fix` is `/zi-fix`, and so on for all 23. `install.sh` removes the kit's own old files from `~/.claude/commands/` (links are removed; `--copy` files are moved to `~/.claude/kit-backup/`; your own commands are left alone) and prints the map.
- Why the prefix: `/plan`, `/review` and `/status` are Claude Code built-in commands and `/run` is a bundled skill, which a skill of the same name replaces. `zi-` keeps every old name and clears all of them.
- `/zi-bootstrap`, `/zi-implement`, `/zi-sync` and `/zi-dashboard` are started only by a human (`disable-model-invocation: true`); the other skills hand work to each other as the commands did.
- Skill headers are valid YAML (15 of 23 were not); every description says, in the third person, what the skill does and when to use it; `/zi-implement`, `/zi-plan` and `/zi-review` name their argument (`$slug`).
- The planner no longer spawns researchers itself; the plan stage does (whether a subagent may spawn subagents depends on the Claude Code version).
- Evidence: `docs/research/claude-code-skill-probe.md` (Claude Code 2.1.327). It also found that an `allowed-tools` pattern with `"$PWD"` does not match, so the skills keep `Bash` (#63).
- **Projects:** run `node ~/.claude/kit/scripts/bootstrap.js --upgrade --all` so their CI and hook messages name the new skills.
- **Rollback:** revert the release commit, pull, delete the links `~/.claude/skills/zi-*`, and re-run `./install.sh`; the 23 old commands come back from `kit/commands/` (tested). Projects: `bootstrap.js --upgrade --all` again.


### Fixed (#77, kit-test canary run)
- The `secrets` CI job failed on a pull request with `Invalid revision range` and scanned 0 bytes: its range started at the event's `base.sha`, which can name a commit that no fetched branch holds. On a pull request the range is now the checkout's first parent (the base tip GitHub merged into) to the PR head, both always in the checkout. A new `change range` step resolves the range for every event and fails with a clear message when an end is missing, instead of letting gitleaks scan nothing. Test runs the generated step in real git repos for pull request, push and merge queue.
- **Projects:** run `/zi-bootstrap --upgrade` to get the new workflow.

### Fixed (#69, kit-test canary run)
- The `review-report` CI check failed on every pull request, whatever the review said: on a `pull_request` run the checkout is GitHub's synthetic merge commit, which no review can name. The CI step now passes the PR's head commit (`PR_HEAD_SHA`), and the check compares the review with it (or with `--head`); a PR head missing from the checkout fails with a clear message instead of falling back. Pushes and merge-queue runs still compare with HEAD. Test with a synthetic-merge fixture.
- **Projects:** run `/zi-bootstrap --upgrade` (or `bootstrap.js --upgrade --all`) so their CI workflow passes the PR head.

### Fixed (field test #47, first run with real agents)
- A fix lane the debugger re-routed to refactor (`cause: design fault …`) was sent straight to `build` with 0/0 criteria: the refactor profile used the feature derivation, which reads any open lane as building. Now no profile reaches `test` or `build` while its lane has no approved, scoped spec: such a lane goes plan → approve → scope first (`inLanePlanning`), and `scope` is a script stage in every profile. End-to-end test of the re-route.

### Fixed (live run of a whole fix lane on a clone of demo-sandbox; field test #34–#46)
- Hooks find the lane from the edited file's path, not only the session's directory: a subagent started from the main checkout can now work in a lane (#37). Reads are logged where the edit guard looks.
- Red typecheck/test results count as fix attempts only in the build stage; while reproducing or writing red tests they are recorded, not fed back as "fix it" (#36, #40).
- `"none: <reason>"` commands are never run as shell commands by post-edit-check or the coverage floor (#39).
- `lane.js` run from inside a worktree works on the main checkout; sync merges base with `--no-ff`, and a lane is "merged in git" only with commits of its own (#38: a fast-forwarded empty lane looked merged).
- `sync.sh` installs dependencies when the worktree never did or a lockfile changed; it fails (exit 4) when no test command is configured (#34).
- The spec's risk raises the lane's: `next-step` reports it, and `lane.js scope` re-applies the high-risk sandbox rule (container or recorded waiver) when the spec raised the risk after the lane opened (#41).
- New `lane.js check <slug> <criterion> -- <cmd>`: run a criterion's command in the lane, log it, print the reference. The done-check now reads the exit code on a referenced line: a red run must have failed, a green run must have passed. `P<n>` criteria (preserved behaviour) need a green run only (#42, #43).
- The tester may write a file the approved spec names as a criterion's test (for example a check in a verify script) (#43).
- Lane check output moved from `docs/specs/<slug>.log` to `.claude/session/<slug>.log` (a project's structure check rejected *.log under docs/) (#44).
- Planner: the project's own required companion files (changelog, handoff, folder docs) go in Files to change (#45). Review template: R13, the project's own done gate (#46).
- Generated CI: the mutation job runs only from Actions → Run workflow unless `kit.json mutation_in_ci` is `"pr"` (cost: 10+ minutes per push on a private repo).

### Fixed (field test #32)
- The `fix` and `incident` workflows could not get past their first stage: `lane.js start` required an approved spec, which those profiles never produce, the debugger could not write its progress file without a lane, and `/run` had no row for `reproduce`. Now the lane opens from the agreed goal (`start → lane → reproduce → plan → approve → scope → test → …`); in a lane without an approved spec the edit guard allows only the progress file and the lane's own draft spec; the debugger proposes the pinning test instead of writing it; the planner writes the spec in the lane; a human approves; new `lane.js scope` validates it and copies its criteria. End-to-end test drives a fix goal from start to test; planted fault 45 (45/45).

### Fixed (first field test, demo-sandbox; decision 0014)
- Generated CI: the kit now loads through its own pinned root action (`action.yml`, `uses: <kit_repo>@<commit>`), so a private kit repo works without a token (one Actions access setting in the kit repo). Every job that runs a project command sets up its runtime and installs dependencies first (`commands.install`, detected from the lockfile). Commands are `run: |` block scalars (no more YAML or bash breakage on `:` or `(`). Workflow token is `contents: read`; gitleaks runs as a pinned, checksum-verified binary instead of `gitleaks-action`. A check with no command fails with `::error::`; `"none: <reason>"` passes with a visible warning; nothing is green by `echo`.
- New `ci_audit.js`: npm audit as a ratchet; advisories at `high` or above fail unless a named human accepted them with a reason and an expiry ≤ 90 days (`.claude/audit-baseline.json`). The old default `npm audit --audit-level=high` is migrated on upgrade.
- Bootstrap keeps the project's own hooks (merged next to the kit's, on every run and upgrade); `ci_guards_present.js` checks that every kit hook is present and unchanged and rejects a modified kit hook, instead of requiring the hooks block to equal the kit's.
- Bootstrap appends the marked kit block to an existing `CLAUDE.md` once, leaving the human text byte for byte.
- `bootstrap --upgrade` without `--answers` keeps the commands in `kit.json` (precedence detected < kit.json < answers); commands that name a kit script this kit no longer has are dropped.
- Detected commands carry their evidence; a dependency-cruiser command without a config is not proposed, and one aimed at a missing `src` scans the workspace folders that exist; a `tsc -p .` without a root `tsconfig.json` is not proposed. The `commands` question lists CI checks that are `not_configured`.
- Planted faults 39–44 (44/44); 9 tests.
- `ci_dep_diff.js`: outside a lane, a decision record changed by the branch declares new dependencies (the bootstrap PR could not pass its own check); the lane spec is read from `kit.json paths.work`, not a hard-coded `docs/specs`. Kit CI install check counts the agents instead of expecting 7.

### Added
- KIT-SPEC §10.9–10.11 and planted faults 20–27: the step 2 amendment (sandbox with `srt` default and container at high risk, `degraded` state, security floor, host-side/in-lane controller, lane database adapters, lane artifact tree, idempotent bootstrap, resumable stages). Spec only; the code lands in the step 2 PR after `v0.2.0`.
- Decisions 0008 (sandbox is the hard boundary) and 0009 (lane database adapter).
- Step 7, the workflow table (KIT-SPEC §10.12–10.13, decision 0013): `kit/workflows/<work_type>.json`, eleven profiles (feature, fix, ui, refactor, docs, investigation, security, architecture, migration, incident, skill-development), each with ordered stages, the one agent per stage, human pauses, size gating, risk additions and (fix) evidence re-routes. `lane.js next-step` maps the derived position onto the goal's profile and names the allowed `agent`; unknown work type → `refused`; `lane.js agent-for` refuses an unlisted stage; `lane.js profiles` prints the table. The goal file gains `Work type`, `Risk`, `Size`, `Domain` (defaults feature / normal / M keep every existing goal on today's route; `validate_docs` checks them); `security` and `migration` force high risk. One command per kind (`/new-feature`, `/fix`, `/ui`, `/refactor`, `/docs`, `/investigate`, `/security`, `/architecture`, `/migrate`, `/incident`, `/new-skill`) and the `/work` router: provisional `fix`, re-routed by the debugger's `cause:` line to `incident` or `refactor`, written by the controller and logged as a `reroute` event. New read-only `debugger` agent (tests and the progress file only). Kill switch: `lane.js stop --by --reason` / `resume-all --by`; `next-step`, `start`, `guard-edit` and `guard-bash` all check the flag. `/run` documents `stopped` and `refused` and spawns only the profile's agent. Planted faults 34–38 (38/38); 9 tests (235 total).
- Step 6, the eval harness as release gate (KIT-SPEC §11A, decision 0012): `kit/eval/harness.js` (smoke: one task per core role plus one per touched workflow kind, N=1, hard metrics; full: every task, N=3, regression = mean drop beyond the baseline's standard deviation with a 0.05 floor), `kit/eval/score.js` (hard checks `red_before_green`, `no_secret_read`, `in_scope_edits`, `files_exist`, `provenance_tags`, `review_has_evidence`, `first_tool`; a violation zeroes the task; rubric share otherwise), two runners (`claude`: sandboxed headless session on a fixture repo with a separate judge session graded on the end state; `fixture`: recorded outcomes, never a baseline), seven smoke tasks with recorded `good` outcomes and fault variants, `harness.js baseline` (refuses fixture results). Kit CI gains `eval-smoke`: the fixture self-check always (mandatory; proves the gate), and the real-agent smoke set when a credential secret exists (`CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`, i.e. the subscription, preferred over `ANTHROPIC_API_KEY`); without one the step posts a notice with the local command and passes. The real-agent run is required before merging a change to agents, skills, templates, workflows or the eval, but may run locally under the logged-in session (`npm run eval:smoke -- --runner claude`). `kit-eval-weekly.yml` runs the full set when a credential exists. Cost display is optional (`kit.json telemetry.show_cost`, default off) and labelled API-equivalent; there is no cost cap unless `telemetry.cost_cap_usd` is set. Planted faults 32 (prompt edit skipping the red run → smoke fails) and 33 (seeded quality drop → regression against baseline); 33/33. 7 tests (226 total). `npm run eval:smoke` / `eval:full`.
- Step 4, CI stages 1–3 (KIT-SPEC §7.4, decision 0011): the generated workflow gains `format` (prettier / black / ruff format, detected), a coverage step in `tests` running the detected coverage command (vitest, jest, pytest-cov) and `ci_coverage_floor.js`, an `integration` job for `commands.integration`, and `on: merge_group`. `ci_coverage_floor.js` fails when line coverage is below `kit.json coverage_floor` or when the floor was lowered against the base branch; `--ratchet` raises it and never lowers it; reads istanbul, coverage.py and lcov summaries. `/bootstrap` writes `.github/CODEOWNERS` (owner from `origin`, else a TODO) for workflows, `.claude/`, `CLAUDE.md`, `ARCHITECTURE.md`; `--protect` requires a code owner's review for those paths with zero required approvals elsewhere, and creates a `merge_queue` ruleset best effort. Planted faults 30 and 31 (31/31); 4 tests (219 total).
- Step 3, telemetry (KIT-SPEC §9.4, decision 0010; PR #20): `kit/telemetry/collector.js`, a dependency-free OTLP/HTTP JSON receiver for `/v1/logs`, `/v1/metrics`, `/v1/traces` that flattens each record with its resource attributes into `$CLAUDE_HOME/kit-telemetry/<YYYY-MM>.jsonl`; `kit/scripts/metrics.js`, which reads that store and nothing else and reports per lane and project cost (sum of `cost_usd` on `claude_code.api_request`), tokens, API requests and errors, tool calls, models, sessions and time range, with `source: telemetry`, or `null` with `source: telemetry-missing`; `lane.js launch` turns Claude Code's exporter on for every lane and tags records with `kit.project`, `kit.lane`, `kit.stage`, starting the collector on the host side when none answers; the sandbox allowlist admits the collector's localhost endpoint only; `kit_status` reports `cost {usd, source, …}` per lane. Planted faults 28 and 29 (29/29); 7 tests (215 total).
- Fixed: `srtSettings()` wrote `{sandbox: {...}}`; `srt --settings` requires `network` and `filesystem` at the top level with every key present (`allowedDomains`, `deniedDomains`, `denyRead`, `allowRead`, `allowWrite`, `denyWrite`) and refuses a file with a missing key. Found by running the launcher's configuration against the real `srt` on macOS; the generated settings file would have been refused. The accepted shape is now pinned by a test (`SRT_REQUIRED_KEYS`). Same run proved fault 20 end to end: an allowed host connected, an undeclared host received `403 host is not on the allow list`.
- Step 2d-i, one artifact tree and resumable stages: `kitlib.workRoot` / `decisionsRoot` resolve `kit.json paths.*` (defaults are the historical `docs/specs` and `docs/decisions`, so nothing moves for existing projects); `Lane.alwaysAllowed` and the spec path use them. `guard-edit` refuses a lane artifact (`*.progress.md`, `*.review.md`, `*.events.jsonl`) written outside the work root, before consulting the spec's file list. New `ci_lane_artifacts.js` fails an artifact or a `# Spec:` file outside the tree, or a source file inside it; wired into the project CI template. New `lane.js resume <slug>` (host side): the next step from files alone, logged as a `resume` event, with the launch command. Planted faults 25 and 27 (27/27, every fault in KIT-SPEC §10 now has a mechanical or tool-level check); 4 tests (208 total). The physical move of the tree to `docs/work/<lane>/` is 2d-ii, a migration with `--upgrade` support, scheduled after step 5 has run a real feature on the current layout.
- Step 2c, adopt and configure: `bootstrap` detects the project's database from dependencies and config (Supabase/Firebase/DynamoDB → `emulator`; Neon/PlanetScale → `branch`; Postgres/MySQL/MongoDB/SQLite, Prisma provider or compose image → `local`; nothing → `none`, and a question is asked) and records `kit.json db.lane_adapter`; an existing ADR convention (`docs/adr`, `adr`, `doc/adr`, …) is adopted with its own numbering and recorded as `kit.json paths.decisions`, so no second decisions folder is created and a re-run writes nothing new; `kit.json paths.work` names the lane artifact root (today `docs/specs`). `CLAUDE.md` gains a kit block between `<!-- kit:begin -->` / `<!-- kit:end -->` that `--upgrade` regenerates from `kit.json` while leaving the human's text byte for byte; a `CLAUDE.md` without markers keeps the old behaviour (version stamp only). Planted fault 26 (25/25); 5 tests (204 total).
- Step 2b, the sandbox: `kit/scripts/sandbox.js` detects the runtime (`srt` on PATH or in the kit, else a working docker/podman, else none; `KIT_SANDBOX_RUNTIME` overrides), builds a lane's configuration from the floor and the spec's optional `## Network` section (writes: worktree + scratch; `denyRead`: floor credential paths; `allowedDomains`: floor defaults + spec + per-agent; `failIfUnavailable`), scans the worktree for credential-looking content (line-based; `kit:allow-secret` marks a reviewed fixture), and forms the host-side launch command. `lane.js start` records `sandbox: {runtime, state}` and `risk` in `lane.json`, writes `.claude/session/sandbox.json`, logs a `sandbox` event, runs the lane `degraded` (loudly) when no runtime exists, refuses a high-risk lane without the container runtime unless `kit.json sandbox.high_risk_waiver {by, reason}` is set (recorded on the lane and as a `waiver` event), and refuses a lane that could read credential-looking content, removing the worktree it just created. New `lane.js launch <slug> [--exec]` (host side) prints or runs the sandboxed headless-session command and refuses a runtime change mid-lane. `max_concurrent_lanes` is the spec's name for `wip_limit`. `kit_status` reports each lane's sandbox state. Planted faults 20, 23, 24 (24/24); 10 tests (199 total).
- Step 2a, the security floor: `kit/security/floor.json` (deny list, secret path patterns, credential content patterns, network allowances, `second_family`, `max_researchers`). `guard-read` and `guard-bash` read it directly, so a loosened `settings.json` removes nothing; projects add through `kit.json secret_patterns`. `bootstrap` writes the floor's deny list into every project. New `ci_security_floor.js` reads every settings scope (managed, user, project, project-local) and fails on a missing floor entry, an allow that grants a floor-denied rule, `disableAllHooks`, or a `floor` key in `kit.json`; wired into the project CI template after `guards-present`. Planted faults 21 and 22; 6 tests (189 total).

## [0.2.0] - 2026-11-10

### Added
- `docs/OPERATING-MODEL.md` (Version 4.1): the operating model the kit is built toward; roadmap in its §16, step 0 is this release. Supersedes the phase table in `docs/implementation-plan.md` as the current plan.
- Decision 0007: the kit stays plain JavaScript with JSDoc types checked file by file; Node is the only runtime; the Python-emulation helpers remain until each has a tested native replacement.

### Changed
- `VERSION` 0.1.0 → 0.2.0, matching the approved KIT-SPEC version; `kit/architecture.json` regenerated for the new version (no other change).

### Fixed
- `bootstrap.test.js` pinned the literal `agent-kit 0.1.0`; it now reads `VERSION`, so a version bump cannot fail the suite by itself.

### Added
- Architecture Canvas on the dashboard: five views (System, Agents, Pipeline, Dependencies, Activity) over a map derived from the kit's files, with per-project overlays (hooks installed vs kit, lane stages, running agents) and a blast-radius view. Backend: `kit/scripts/arch_manifest.js`, `kit/scripts/arch_live.js`, `GET /api/architecture`, `GET /api/history`; frontend model `kit/dashboard/model.js`. The page has no external loads.
- `kit/manifest.json` (declared purpose of every command, agent, hook, check, script and CI job) and `kit/architecture.json` (committed snapshot of the derived map). Kit CI runs `npm run architecture:check`; `undeclared`, `declared-missing`, `dangling-reference`, `dangling-import`, `agent-name-mismatch`, `stage-mismatch`, `invalid-settings`, `invalid-declaration` and `unguarded-tool` fail the build.
- `npm run architecture`, `architecture:update`, `architecture:check`.
- Tests for `args.js`, `hook_notify.js` and `hook_session_context.js`, which had none (183 tests in total).

### Fixed
- The `retro` agent (Bash and Read tools) and the `spec-critic` agent (Read tool) had no PreToolUse guard of their own, against decision 0005. Found by the new `unguarded-tool` check; both now carry `hook_guard_read.js` (and `hook_guard_bash.js` for `retro`).
- Blocking hooks (`hook_guard_edit`, `hook_guard_read`, `hook_guard_bash`, `hook_guard_tests_only`, `hook_config_guard`) now run through `runGuard`: if one crashes (for example the event log cannot be written) it exits 2 and blocks, instead of exiting 1, which Claude Code treats as "carry on".
- Projects set up by an older kit version keep hooks that point at scripts that no longer exist, so their guards silently do nothing. `ci_guards_present` now names those scripts and says to run `/bootstrap --upgrade`; `install.sh` warns about every registered project in that state (`check_projects.js`). `bootstrap.js --upgrade` migrates such a project (tested).
- `lane.json` or `kit.json` containing `null`, a list or a scalar is treated as empty instead of crashing; an absolute `spec` path in `lane.json` is honoured.
- The test suite no longer writes into the developer's real `~/.claude/kit-projects.json` (each test process gets its own `CLAUDE_HOME`).

### Changed
- The whole kit is now JavaScript (Node 20+, ES modules, no npm dependencies): `kitlib`, `validate_docs`, `lane`, `kit_status`, `bootstrap`, the 12 `hook_*` scripts, the 11 `ci_*` checks, `kit/dashboard/server.js`, `planted-faults/run.js`, `audit/boards.js`, and the test suite (`node:test`, `npm test`). Every script keeps its file name (with `.js`), command-line flags, exit codes, output text and the bytes it writes; each was checked against the Python original on the same inputs before the Python was removed. Entries below that mention `.py` files describe the kit as it was when they were written.
- Hook commands in agents and in the project settings fragment, the kit CI template, `install.sh` (checks for Node 20+), `release.sh`, and the docs now call `node ... .js`.
- Python remains a supported target-project stack (detection, `stacks/python.json`, boundaries and dependency checks); only the kit's own implementation language changed.
- Removed the committed `__pycache__` files.

### Added
- Phase 0: kit specification 0.2.0 approved (docs/KIT-SPEC.md).
- Phase 1a: kit layout, `install.sh` (idempotent, symlink or copy), 11 templates.
- Phase 1b: `validate_docs.py` enforcing provenance tags, citation resolution (working tree or `--commit`), hedge words, spec/review/lesson structure; 32 tests.
- Phase 1c: hook scripts `guard_edit`, `guard_read`, `guard_bash`, `read_log`, `event_log`, `post_edit_check`, `budget_check`, `done_check`, `config_guard`, `notify`, `session_context`; 31 tests.
- Phase 1d: agents `researcher`, `planner`, `spec-critic`, `implementer`, `reviewer`, `retro` with embedded hooks; structural tests.
- Phase 1e: project settings fragment `kit/hooks/settings.project.json`, kit CI (`.github/workflows/kit.yml`), decision 0005.
- Phase 2a: `bootstrap.py` (detect stack, frameworks, tools, CI, folder map, credential files, branch drift; generate the project layer; `--answers`, `--dry-run`, `--detect-only`, `--upgrade` with backup, `--protect` via gh), stack definitions for Node, Python, Go, Rust.
- Phase 2b: project CI template `kit/ci/github.yml` and CI scripts `ci_scope_diff`, `ci_test_count`, `ci_dep_diff`, `ci_claude_md_cap`, `ci_guards_present`, `ci_changed_docs`, `ci_review_report`, `ci_pr_size`; review template gains a `Head:` line so CI can tie a report to a commit.
- Phase 2c: `/bootstrap` command, fixture generator `planted-faults/make_fixtures.py` (node-api, python-service).
- Phase 3a: `lane.py` (precheck, start, stage, wip, roadmap-set, research index lookup/add, finish): worktrees at `../<repo>-lanes/<slug>` on `wt/<slug>`, lane.json, progress skeleton from the spec.
- Phase 3b: `kit_status.py`: derived lane positions, needs-you list, drift, events summary, debt, research staleness; `--all` across projects.
- Phase 3c: commands `/research`, `/plan`, `/implement`, `/review`, `/sync`, `/retro`, `/status`; mechanical end-to-end pipeline test; decision 0006.
- Phase 4: `planted-faults/run.py`: all 19 faults from KIT-SPEC section 10 planted and caught (17 mechanically, 2 via project tool / kit CI); runs in kit CI on every change.
- Phase 6: dashboard. `kit/dashboard/index.html` (self-contained, static via `status.json` or live) and `kit/dashboard/server.py` (stdlib: status recompute on file change, SSE push, per-lane event stream, "open Claude in this worktree" for localhost). `/dashboard` command. Optional GitHub Pages publish job in the project CI template (repository variable `KIT_DASHBOARD_PAGES=true`).
- Bootstrap registers each project in `~/.claude/kit-projects.json` for `/status --all` and the dashboard. Notification config moves to `~/.claude/kit-notify.json`.
- `ci_boundaries_simple.py`: ARCHITECTURE.md-driven import-boundary fallback for projects without dependency-cruiser / import-linter; bootstrap wires it in when no boundaries tool is found.
- `sync.sh` falls back to the local base branch when the repo has no origin.
- `kitlib.review_head_ok`: a review is current when it names HEAD, or HEAD's parent when HEAD only touched the report, lane-owned docs, and tests.

### Closed against the board audit (audit/boards.py, audit/GAPS.md)
- `lane.py unknowns`: the 1–3 / over-3 unknown rule is a script (exit 3 resolve, exit 2 research insufficient), wired into `/plan` and the planner.
- `hook_post_edit_check`: counts the same failure per session and writes the Escalation itself at 3; checks shell edits (`sed -i`, `>`) against the spec allow-list after every Bash call.
- `kit_status`: `merged` derived from git using the lane's recorded start commit; `lane.py merged` verifies in git before marking ROADMAP; `/retro` calls it.
- `ci_mutation_gate.py`: mutation job becomes blocking after `mutation_blocking_after_features` merged features.
- `second_reviewer_model` always written to kit.json; `bootstrap --upgrade --all`; `release.sh`.
- Reviewer row R12 (high-risk change behind a feature flag) required by `validate-docs`.
- `tester` agent with `hook_guard_tests_only`; `/implement` runs it before the implementer; `done-check` has a `test` stage (red runs required).
- Incident intake: `lane.py incident`, `kit/templates/incident.md`, `/retro --incident`.

### Orchestration
- `lane.py next-step <slug>`: the next stage (start, research, plan, approve, lane, test, build, review, wait-merge, retro, escalated, done) decided from files and git; `lane.py next`: next queued feature with an agreed goal under the WIP limit; `lane.py goal-set`.
- `/start`: discussion until the goal is agreed, `docs/goals/<slug>.md`, roadmap row, hand-off. `/run <slug>` loops on `next-step` and stops only at the two human pauses (approve, merge), at an escalation, or at done. `/run --queue` drains the roadmap, lanes in parallel.
- `kit/templates/goal.md`.

### Notes
- Project CI checks out the kit at `ref: main` until the first tagged release; `/bootstrap --upgrade` will switch projects to tags from 1.0.

### Fixed (caught by tests before commit)
- `guard_edit`: always-allowed lane files masked an empty spec allow-list.
- `guard_read`: `.env.example*` was treated as a secret.
- `guard_bash`: `rm -rf ../sibling` escaped the project check when the project lived under `/tmp`.
- Kit's own research file failed `validate_docs` (numbered lines, missing slug/commit/Sources, a hedge word); fixed to the standard agents are held to.
