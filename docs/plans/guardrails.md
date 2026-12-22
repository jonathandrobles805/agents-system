# Guardrails: build more than you measure

These exist because rounds 1 and 2 kept growing the test while the product stayed unfixed. Every reviewer was asked to find defects, so each one found more, and nothing said when to stop. These rules stop that loop. They apply to every agent and to the orchestrator.

The sources are Anthropic's "Building effective agents" (start from the simplest solution and add complexity only when needed) and "Demystifying evals for AI agents" (begin with 20-50 tasks drawn from real failures, and use code graders before model graders).

| id | rule | how it is held |
|---|---|---|
| G1 | **Simplest first.** New code or a new rule only goes in when a failing test built from real data needs it. Nothing speculative. | Each commit names the failing test it turns green |
| G2 | **The eval is small and frozen.** Each skill has one fixed test set of real failures. Its design changes only to fix a number that is provably wrong. | `test/` files are hash-locked per round |
| G3 | **Reviews are bounded.** A reviewer may report blockers only: a wrong number, a security issue, or broken output. At most 2 review rounds per piece of work. Anything else goes to `backlog.md` and is not worked on now. | Review prompt and round counter |
| G4 | **Code checks first.** Use a script wherever one can decide. An AI judge only for what no script can check, and it must be tested on known answers first. | Grader list per skill |
| G5 | **Bounded fix loop.** An independent tester writes the test, and it is locked by hash. The builder gets at most 3 attempts and a set cost. If it still fails, stop and report. | `scripts/check-locked-tests.sh` in CI |
| G6 | **Build-to-measure ratio.** Every round ships at least one fix. A round that only changed tests or evals is followed by a fix-only round. | Round log |
| G7 | **Done means it works on a real repo.** A task ends with a run on a real public repository, with the output shown to the owner. | Task done condition |
| G9 | **Short, real tests.** One general test per behaviour (for example "a folder of the same kind gives one item"), never one test per bug instance. The main proof is an outcome test: run the skill on 2 to 3 pinned real public repos and check a few outcome numbers. No test may hard-code a path or name from the repo it was fixed from. | Review checklist; fixtures use synthetic names |
| G8 | **No claim beyond the evidence.** Every result states n and its range. "100% sure" is never claimed from a sample. | Report template |
