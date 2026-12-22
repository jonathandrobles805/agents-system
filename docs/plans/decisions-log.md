# Decisions log: factory Steps 0-4

This log is for a new session or branch: read it first. It records what was decided and why, so the same path is not walked again. Newest entries are at the top.

## 2026-12-22: stop the test spiral, ship /zi-map

**What went wrong**
- After run 2 failed, two review rounds of the test design found 23 defects, then 24 more.
- Each fix to the test grew it: 40 items, then 75, then about 100 AI calls. The factory stayed unfixed.
- The owner saw no working result on a real project.

**Root cause**
- Reviewers were asked to find defects, with no stop rule.
- "100% sure" was used as a gate, and no sample can meet it.

**Decisions (owner)**
1. Write guardrails against this. They are in `guardrails.md` (G1-G9) and copied to the private build rules.
2. Use Anthropic's advice: start from the simplest solution, start evals from a small set of real failures, and prefer code checks to AI judges (G1, G2, G4).
3. `/zi-map` is independent. It runs once, at install, and is not part of the `/zi-start` and `/zi-run` pipeline, so it is tested alone: no orchestrator, no intake, no owner agents.
4. `/zi-map` work is split into M1-M9 (`zi-map-tasks.md`). Each task gets one locked test, at most 3 attempts, and a replay check.
5. Tests stay short and real (G9). The suite already has about 500 test cases, and adding one narrow test per issue is waste. Each behaviour gets one general test, and the main proof is an outcome test on real public repos.
6. Script checks run in GitHub Actions at no AI cost. Mechanical work goes to cheaper models.
7. The final end-to-end proof is a separate task, done after the fixes. Its design is not run until a review finds no blockers, with at most 2 rounds.

**Facts to keep**
- Run 2 (Dokploy, `d167681`) scored FAIL. The mechanical numbers are valid. The AI-graded numbers are void: the evidence format broke the scorer. Raw reviewer agreement was 96% (percent agreement, not kappa). The builder_can_start kappa is 0.48, a real disagreement.
- Root-cause tables are in `fix-round1/` (triage-plan, locate, intake-setup, grader). They are evidence and stay valid.
- `fix-round1/eval-rules.md` (v7) is a draft. It is parked until the end-to-end task, and its open defects are in `rules-review-v6.md` and in /home/claude/rootcause/rules-review-v7.md.

## Standing rules (unchanged)

- **Scope:** Steps 0-4 only.
- **Privacy:** public projects only in records. No private project data in this repo. Never read `.env` files.
- **Delivery:** explain before doing, short answers, no emojis, and ask before pushing.
- **Testing:** independent testers write the tests, never the builder.
