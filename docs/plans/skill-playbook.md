# Playbook: how to build or fix a skill

This playbook works for any skill and any worktree. Use it every time. It comes from the factory Steps 0-4 work (see decisions-log.md), Anthropic's "Building effective agents" and "Demystifying evals for AI agents", and Google's testing practice (Software Engineering at Google, chapters 11-14, and the Testing on the Toilet series).

## 1. Define the skill in one paragraph
What it does, when it runs, what it reads, what it writes, and what it must never do. If the skill is independent (it runs once and is not part of a pipeline), test it alone.

## 2. Find real failures first
Run the skill once on a real public repo. Then list what went wrong, with evidence (file:line or an output number). Trace each failure to its root cause in the producer file. Do not design tests before you have seen it fail.

## 3. Break it into small tasks
For each root cause, write one task. Each task names:
- the producer file;
- one general test;
- a numeric done condition.

Order the tasks so that wrong answers are fixed first, then noise, then the skill text, then the proof.

## 4. Tests: few, short, real (Google sizes)
- **Small tests.** One per behaviour, using synthetic names. They are fast, deterministic and need no network.
- **One large outcome test.** Run the skill on 2 to 3 pinned public repos with different stacks, and check about 5 outcome numbers. It takes under 5 minutes and uses no AI, so it runs in CI on every push.
- **Never** one test per bug instance, never a test that checks how the code is written (a change-detector test), and never a test that names the repo it was fixed from.
- **Existing suites:** prune them, never delete blind. After pruning, the suite must still catch a set of planted bugs.

## 5. Build loop (bounded)
1. An independent tester writes the test. It must fail today, and it is then locked by hash.
2. A builder changes only the producer file. It gets at most 3 attempts.
3. If the test still fails, stop and report. There is no 4th attempt.
4. The builder never edits the test.

## 6. Reviews (bounded)
- A reviewer may report only blockers: a wrong number, a security problem or broken output.
- At most 2 review rounds. Everything else goes to backlog.md.

## 7. Done and stop
- **Task done:** its test passes and its outcome number improves.
- **Skill done:** the outcome test passes on all the repos, the output is shown to the owner, and the owner approves it.
- **After done:** stop. Reopen only for a new real failure.
- **Budget:** set the number of agent calls before starting. When it runs out, stop and report.

## 7b. Enterprise checks (folded into the steps above, no new tests)
- **Small changes:** one task, one commit, under 200 lines. Split anything bigger (Google eng-practices, small CLs).
- **Hermetic outcome test:** repos are pinned by SHA and stored as local snapshots, so the test never uses the network (Bazel test encyclopedia).
- **Deterministic:** run setup twice and check the outputs are byte-identical. This is one assertion inside the outcome test.
- **Test quality:** measure it by planting bugs in the changed code only. A planted bug that survives means a weak test (Google incremental mutation testing). This adds no extra tests.
- **Review for over-engineering:** the reviewer rejects code more generic than the task needs (Google eng-practices, "what to look for").
- **Merge through pull requests:** CI is required to pass before merge, and no protected-branch bypass.

## 8. Cost
- Script checks run in GitHub Actions at no AI cost.
- Cheaper models do mechanical work and the stronger model builds and reviews.
- Agent reports stay short.

## 9. Notes as you go
- Every decision goes in that worktree's decisions-log.md, at the time it is made.
- Push after each decision batch, so a new session can pick up from the log.
