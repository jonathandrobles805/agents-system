# The scored run — stop criteria for Phase 1 (fixed, not negotiable)

Written 2026-12-18. This file is the memory of what must happen. If a new AI picks this up: do not relax, round, or argue with these criteria.

## Freeze
- Frozen commit: the commit containing the S-15 gitleaks fix (suffixes A2-L2). Nothing changes in the skill during the run. One change = run invalid.
- Confirmed green at freeze: level 1 `node tools/regression/run.js scripts` 71/71; level 2 `run.js verifier check` 28/28 (recorded 3 agreeing runs, both models).

## Run
- Project: flaskbb (github.com/flaskbb/flaskbb), Python/Flask forum, 242 .py files. Never seen by the skill. Fresh clone, fresh copy.
- Test mode (progress.test_run): simulated owner answers all questions in one round. Never write the owner's real yes at step 1.11.
- Steps 1.1 to 1.10 in order. Every agent gets its skill file verbatim (agents/reader.md, verifier.md, researcher.md, gap-hunter.md), read-only, fresh context.
- "I don't know" owner answers: clarity=unclear, reason "owner does not know", follow-up waived per the written rule, topic becomes a critical unknown with owner+plan.
- Bug found mid-run: do not fix during the run. Record it. It counts against the score.

## Audit (the scored part)
- Auditor: fresh agent that never saw the build or the operator's reasoning. Not part of the skill — never built in.
- Checks at least 30 random claims against the real code, plus every listed problem, plus the 12 required interview topics.
- Lists every important thing the output missed.

## PASS requires ALL of these
1. No high-importance miss found by the auditor
2. At least 95% of sampled claims correct — "partly" counts as wrong
3. All 12 interview topics present
Pass = Phase 1 done, Phase 2 starts. Fail = fix what failed, re-freeze, one more frozen run on another new project.

## Report after the run
- Audit report file: every sampled claim, verdict, and the code line that decides it
- correct/total as a number — 94.9% is reported as a fail, never rounded
- the full miss list, plainly, even if it makes the run look bad
- time and Verifier-call count vs Umami run 2 baseline (46 calls, 5 passes, ~46 min main-agent turns)

## Evidence gathered before the freeze (2026-12-18)
- Level 1: 71/71 passed (output captured in session)
- Level 2: 28/28 passed
- flaskbb smoke test (scripts only, throwaway copy): map 509 files, 150 packages, 1 secret line withheld by gitleaks; all 5 scans populated; no crashes
- S-15 root cause: gitleaks 8.30.x tightened AWS keys to [A-Z2-7]; planted suffixes 10-21 all contain 0/1/8/9 — unflaggeable. Fixed to A2-L2, same style as line 316 AWS_KEY. Environmental, not a skill regression.
- Budget approved by owner: ~20 agents (pending final yes). Execution via Devin subagents — zero Claude-allowance use.

## Status log
- 2026-12-18: pre-flight complete. Waiting for owner yes on freeze commit + agents.
