# Scored Run 2 — pre-registered before the run starts

Written before the run. Do not edit after the run starts, except the adaptations section, which records honestly what differed from this plan.

## The target

- **Project:** linkding — https://github.com/sissbruecker/linkding — a Django bookmark manager with a REST API
- **Pinned commit:** `33a9c58f57225a81d820ebd47bae653264fcbc59` (2026-12-06). Clone and check out exactly this.
- **Why this target:** roughly half of flaskbb by source size (147 files, ~14k lines), a different shape (bookmarks + API, not a forum), real security surface (auth, API tokens, shared collections, archiving, federation-ish features).
- The machine has never analyzed it. Do not pre-read it for bugs; the operator must not inject outside knowledge of the project into the run.

## The frozen skill

- **Skill commit:** `773b4ad082f5b851a3e7d565cf048492a29d7f1a` on branch `wt/platform-architecture` (worktree: agents-system-platform-architecture/platform-architecture)
- The skill is frozen for the run: no edits to zi-platform/ after the run starts. Only the architecture record and run artifacts may be written. If a skill bug blocks the run, the run stops and the bug goes in the report — it is not fixed mid-run.
- This freeze includes the post-flaskbb fixes: gaps_data leaf module, verdict hash binding, env templates, zero-overlap fragility sentence, summary packet owner evidence, dual-gated data claims, and two-independent-verdict closure.

## The pass criteria — identical in form to run 1, written before seeing any output

The run passes only if ALL of these hold:

1. **No high-importance miss**: the independent audit lane hunting for important problems finds nothing rated high that the record does not already contain. Borderline ratings are adjudicated in the report with evidence both ways.
2. **At least 95% of sampled claims correct**: the audit re-verifies all problems plus a random sample of the other claims (fixed seed, documented before drawing). "partly" counts as NOT correct. Never rounded.
3. **All 12 interview topics present** in the record.

Fail on any criterion = fix what failed, re-freeze, another run on another new project. Pass = the machine is certified for Phase 1 use.

## Audit protocol — as run 1

- Fresh audit agents that never saw any part of the run. No reading the builders' reasoning.
- Sample drawn by script with a fixed documented seed AFTER the claim universe is final (run 1 drew before the universe closed — an adaptation; do it after this time).
- Every audit verdict names the file and line that decided it.
- Miss-hunt lanes are de-duplicated against the record before counting: auditors cannot see other lanes and often "find" what is already recorded.
- Problems audited individually; the random sample covers the other claim kinds in proportion.

## Operational rules — from RUN-PLAYBOOK.md (read it fully before starting)

- Machine stays awake for the whole run.
- Foreground agents on the critical path; background lanes only for parallelizable non-critical work. Expect rate-limit deaths; relaunch serially rather than in parallel bursts.
- Never read an answer file before its completion notification.
- Record verdicts before correcting claims (tool now enforces honest behavior either way, but correct order is cheaper).
- Claims need TWO independent supported verdicts: batch-A and batch-B files go to different Verifiers, always.
- Back up the run directory after every phase boundary.
- Log every agent invocation for the cost table.

## Cost expectations — pre-registered estimate, not a promise

- flaskbb: 415 claims, ~90 invocations, 53h wall (much asleep). linkding is half the size but verification is now double-pass, so invocations may be similar; wall time should drop sharply because the machine stays awake and the tooling bugs are gone. The run measures the real number.

## Adaptations (fill in during the run, honestly)

- none yet — the run has not started

## How to start (for the fresh operator chat)

1. Read this file, RUN-PLAYBOOK.md, FINAL-SCORED-REPORT-FLASKBB.md, and PLAN.md sections 1-4 first.
2. Clone linkding at the pinned commit into a fresh run directory (not /tmp if it can be avoided; back up regardless).
3. Freeze-check: `git diff 773b4ad HEAD -- zi-platform/` is empty (the run-2 doc commit a29c9bb sits on top of the freeze but changes nothing in zi-platform/), and there are no uncommitted changes to zi-platform/.
4. Follow zi-platform exactly as written (SKILL.md entry point), steps 1.1 through 1.11, then the audit, then the report.
