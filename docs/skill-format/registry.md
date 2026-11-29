# Dependency Registry

Built from `kit/architecture.json` (agents, skills, scripts, hooks only). Look up a file here before changing it.

Status: **kept** = one of the 9 skills we edit; **unused, kept** = left in place, not edited or used.

## Skills

### zi-architecture — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: —

### zi-bootstrap — kept
- Uses: runs script:bootstrap; runs script:lane
- Used by: —

### zi-dashboard — unused, kept
- Uses: runs script:dashboard/server; runs script:kit_status
- Used by: skill:zi-run (follows)

### zi-docs — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-fix — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-implement — unused, kept
- Uses: follows skill:zi-review; runs script:lane; spawns agent:implementer; spawns agent:tester
- Used by: —

### zi-incident — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-investigate — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-migrate — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-new-feature — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-new-skill — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: —

### zi-plan — kept
- Uses: follows skill:zi-research; runs script:lane; runs script:validate_docs; spawns agent:planner; spawns agent:researcher; spawns agent:spec-critic
- Used by: skill:zi-run (follows); skill:zi-status (follows)

### zi-refactor — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-research — kept
- Uses: runs script:lane; runs script:validate_docs; spawns agent:researcher
- Used by: skill:zi-plan (follows); skill:zi-run (follows)

### zi-retro — kept
- Uses: runs script:lane; runs script:validate_docs; spawns agent:retro
- Used by: skill:zi-run (follows)

### zi-review — kept
- Uses: follows skill:zi-run; runs script:lane; runs script:validate_docs; spawns agent:implementer; spawns agent:reviewer
- Used by: skill:zi-implement (follows); skill:zi-run (follows)

### zi-run — kept
- Uses: follows skill:zi-dashboard; follows skill:zi-plan; follows skill:zi-research; follows skill:zi-retro; follows skill:zi-review; follows skill:zi-start; follows skill:zi-status; runs script:lane; spawns agent:debugger; spawns agent:implementer; spawns agent:planner; spawns agent:tester
- Used by: skill:zi-architecture (follows); skill:zi-docs (follows); skill:zi-fix (follows); skill:zi-incident (follows); skill:zi-investigate (follows); skill:zi-migrate (follows); skill:zi-new-feature (follows); skill:zi-new-skill (follows); skill:zi-refactor (follows); skill:zi-review (follows); skill:zi-security (follows); skill:zi-start (follows); skill:zi-ui (follows); skill:zi-work (follows)

### zi-security — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-start — kept
- Uses: follows skill:zi-run; runs script:lane
- Used by: skill:zi-architecture (follows); skill:zi-docs (follows); skill:zi-fix (follows); skill:zi-incident (follows); skill:zi-investigate (follows); skill:zi-migrate (follows); skill:zi-new-feature (follows); skill:zi-new-skill (follows); skill:zi-refactor (follows); skill:zi-run (follows); skill:zi-security (follows); skill:zi-ui (follows); skill:zi-work (follows)

### zi-status — kept
- Uses: follows skill:zi-plan; runs script:kit_status
- Used by: skill:zi-run (follows)

### zi-sync — unused, kept
- Uses: runs script:lane
- Used by: —

### zi-ui — unused, kept
- Uses: follows skill:zi-run; follows skill:zi-start; runs script:lane; runs script:validate_docs
- Used by: skill:zi-work (follows)

### zi-work — unused, kept
- Uses: follows skill:zi-docs; follows skill:zi-fix; follows skill:zi-incident; follows skill:zi-investigate; follows skill:zi-migrate; follows skill:zi-new-feature; follows skill:zi-refactor; follows skill:zi-run; follows skill:zi-security; follows skill:zi-start; follows skill:zi-ui; runs script:lane
- Used by: —

## Agents

### debugger
- Uses: hook hook:budget_check; hook hook:event_log; hook hook:guard_bash; hook hook:guard_edit; hook hook:guard_read; hook hook:guard_tests_only; hook hook:post_edit_check; hook hook:read_log
- Used by: skill:zi-run (spawns)

### implementer
- Uses: hook hook:budget_check; hook hook:done_check; hook hook:event_log; hook hook:guard_bash; hook hook:guard_edit; hook hook:guard_read; hook hook:post_edit_check; hook hook:read_log; runs script:lane; spawns agent:tester
- Used by: skill:zi-implement (spawns); skill:zi-review (spawns); skill:zi-run (spawns)

### planner
- Uses: hook hook:guard_bash; hook hook:guard_read; hook script:validate_docs; runs script:lane; runs script:validate_docs
- Used by: skill:zi-plan (spawns); skill:zi-run (spawns)

### researcher
- Uses: hook hook:guard_bash; hook hook:guard_read; hook script:validate_docs; runs script:lane; runs script:validate_docs
- Used by: skill:zi-plan (spawns); skill:zi-research (spawns)

### retro
- Uses: hook hook:guard_bash; hook hook:guard_read; runs script:lane; runs script:validate_docs
- Used by: skill:zi-retro (spawns)

### reviewer
- Uses: hook hook:guard_bash; hook hook:guard_edit; hook hook:guard_read; hook script:validate_docs; runs script:lane; runs script:validate_docs
- Used by: skill:zi-review (spawns)

### spec-critic
- Uses: hook hook:guard_read
- Used by: skill:zi-plan (spawns)

### tester
- Uses: hook hook:budget_check; hook hook:event_log; hook hook:guard_bash; hook hook:guard_edit; hook hook:guard_read; hook hook:guard_tests_only; hook hook:post_edit_check; hook hook:read_log; runs script:lane
- Used by: agent:implementer (spawns); skill:zi-implement (spawns); skill:zi-run (spawns)

## Scripts

### app_token
- Uses: —
- Used by: script:lane (imports)

### arch_live
- Uses: imports script:arch_manifest; imports script:kitlib
- Used by: script:dashboard/server (imports)

### arch_manifest
- Uses: imports script:args; imports script:kitlib
- Used by: script:arch_live (imports); script:dashboard/server (imports)

### args
- Uses: —
- Used by: script:arch_manifest (imports); script:bootstrap (imports); script:ci_common (imports); script:dashboard/server (imports); script:eval/harness (imports); script:kit_status (imports); script:lane (imports); script:metrics (imports); script:sandbox (imports); script:validate_docs (imports)

### bootstrap
- Uses: imports script:args; imports script:kitlib; imports script:pr_gate
- Used by: script:lane (imports); skill:zi-bootstrap (runs)

### check_projects
- Uses: imports script:kitlib
- Used by: —

### ci_common
- Uses: imports script:args; imports script:kitlib
- Used by: —

### dashboard/server
- Uses: imports script:arch_live; imports script:arch_manifest; imports script:args; imports script:kit_status; imports script:kitlib; imports script:lane; imports script:lane_ci
- Used by: skill:zi-dashboard (runs)

### eval/harness
- Uses: imports script:args; imports script:eval/runners/claude; imports script:eval/runners/fixture; imports script:eval/score; imports script:kitlib
- Used by: —

### eval/runners/claude
- Uses: imports script:kitlib; imports script:sandbox
- Used by: script:eval/harness (imports)

### eval/runners/fixture
- Uses: —
- Used by: script:eval/harness (imports)

### eval/score
- Uses: imports hook:post_edit_check; imports script:kitlib; imports script:validate_docs
- Used by: script:eval/harness (imports)

### kit_status
- Uses: imports script:args; imports script:kitlib; imports script:lane; imports script:lane_ci; imports script:metrics; imports script:validate_docs
- Used by: script:dashboard/server (imports); script:lane (imports); skill:zi-dashboard (runs); skill:zi-status (runs)

### kitlib
- Uses: —
- Used by: hook:budget_check (imports); hook:config_guard (imports); hook:done_check (imports); hook:event_log (imports); hook:guard_bash (imports); hook:guard_edit (imports); hook:guard_read (imports); hook:guard_tests_only (imports); hook:notify (imports); hook:post_edit_check (imports); hook:read_log (imports); hook:session_context (imports); script:arch_live (imports); script:arch_manifest (imports); script:bootstrap (imports); script:check_projects (imports); script:ci_common (imports); script:dashboard/server (imports); script:eval/harness (imports); script:eval/runners/claude (imports); script:eval/score (imports); script:kit_status (imports); script:lane (imports); script:lane_ci (imports); script:metrics (imports); script:pr_gate (imports); script:sandbox (imports); script:shell_changes (imports); script:validate_docs (imports)

### lane
- Uses: imports script:app_token; imports script:args; imports script:bootstrap; imports script:kit_status; imports script:kitlib; imports script:pr_gate; imports script:sandbox; imports script:validate_docs
- Used by: agent:implementer (runs); agent:planner (runs); agent:researcher (runs); agent:retro (runs); agent:reviewer (runs); agent:tester (runs); script:dashboard/server (imports); script:kit_status (imports); skill:zi-architecture (runs); skill:zi-bootstrap (runs); skill:zi-docs (runs); skill:zi-fix (runs); skill:zi-implement (runs); skill:zi-incident (runs); skill:zi-investigate (runs); skill:zi-migrate (runs); skill:zi-new-feature (runs); skill:zi-new-skill (runs); skill:zi-plan (runs); skill:zi-refactor (runs); skill:zi-research (runs); skill:zi-retro (runs); skill:zi-review (runs); skill:zi-run (runs); skill:zi-security (runs); skill:zi-start (runs); skill:zi-sync (runs); skill:zi-ui (runs); skill:zi-work (runs)

### lane_ci
- Uses: imports script:kitlib; imports script:pr_gate
- Used by: script:dashboard/server (imports); script:kit_status (imports)

### metrics
- Uses: imports script:args; imports script:kitlib; imports script:telemetry/collector
- Used by: script:kit_status (imports)

### permission_probe
- Uses: imports script:sandbox
- Used by: —

### pr_gate
- Uses: imports script:kitlib
- Used by: script:bootstrap (imports); script:lane (imports); script:lane_ci (imports)

### sandbox
- Uses: imports script:args; imports script:kitlib
- Used by: script:eval/runners/claude (imports); script:lane (imports); script:permission_probe (imports)

### shell_changes
- Uses: imports script:kitlib
- Used by: hook:done_check (imports); hook:guard_bash (imports); hook:post_edit_check (imports)

### telemetry/collector
- Uses: —
- Used by: script:metrics (imports)

### validate_docs
- Uses: imports script:args; imports script:kitlib
- Used by: agent:planner (hook); agent:planner (runs); agent:researcher (hook); agent:researcher (runs); agent:retro (runs); agent:reviewer (hook); agent:reviewer (runs); script:eval/score (imports); script:kit_status (imports); script:lane (imports); skill:zi-architecture (runs); skill:zi-docs (runs); skill:zi-fix (runs); skill:zi-incident (runs); skill:zi-investigate (runs); skill:zi-migrate (runs); skill:zi-new-feature (runs); skill:zi-new-skill (runs); skill:zi-plan (runs); skill:zi-refactor (runs); skill:zi-research (runs); skill:zi-retro (runs); skill:zi-review (runs); skill:zi-security (runs); skill:zi-ui (runs)

## Hooks

### budget_check
- Uses: imports script:kitlib
- Used by: agent:debugger (hook); agent:implementer (hook); agent:tester (hook)

### config_guard
- Uses: imports script:kitlib
- Used by: —

### done_check
- Uses: imports script:kitlib; imports script:shell_changes
- Used by: agent:implementer (hook)

### event_log
- Uses: imports script:kitlib
- Used by: agent:debugger (hook); agent:implementer (hook); agent:tester (hook)

### guard_bash
- Uses: imports script:kitlib; imports script:shell_changes
- Used by: agent:debugger (hook); agent:implementer (hook); agent:planner (hook); agent:researcher (hook); agent:retro (hook); agent:reviewer (hook); agent:tester (hook)

### guard_edit
- Uses: imports script:kitlib
- Used by: agent:debugger (hook); agent:implementer (hook); agent:reviewer (hook); agent:tester (hook)

### guard_read
- Uses: imports script:kitlib
- Used by: agent:debugger (hook); agent:implementer (hook); agent:planner (hook); agent:researcher (hook); agent:retro (hook); agent:reviewer (hook); agent:spec-critic (hook); agent:tester (hook)

### guard_tests_only
- Uses: imports script:kitlib
- Used by: agent:debugger (hook); agent:tester (hook)

### notify
- Uses: imports script:kitlib
- Used by: —

### post_edit_check
- Uses: imports script:kitlib; imports script:shell_changes
- Used by: agent:debugger (hook); agent:implementer (hook); agent:tester (hook); script:eval/score (imports)

### read_log
- Uses: imports script:kitlib
- Used by: agent:debugger (hook); agent:implementer (hook); agent:tester (hook)

### session_context
- Uses: imports script:kitlib
- Used by: —

## Skill to build

### zi-quick — not built (see future.md)
