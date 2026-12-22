# Final test, run 1 (Dokploy, 2026-12-21): void, no verdict

Archive: `/home/claude/final-run1` (workspace). No result was read. Below are the orchestrator's notes, unedited; the freeze attempts log follows them.

# Orchestrator notes (deviations and observations, recorded as they happen)

- 2026-12-21: the dataset agent's stage was not wrapped in `tripwire arm dataset` / `check dataset` (orchestrator omission). The dataset agent is the author of the key, so the tripwire there protects nothing it may not read; recorded for completeness.
- First `factory setup` on Dokploy: exit 3, first review list 148 items (gate ≤ 20). Top item: `packages/server/**` proposed as ui because its package.json depends on react, over backend (its name "@dokploy/server").
- The labeller's start was logged twice by mistake: the first `run.mjs log` call exited 2 inside a chained command, yet it had already written its line. I logged an end at once to close that first interval, so the runlog shows one extra labeller call (about 4 s). This counts against the budget as it stands.
- Correction to the note above: the runlog now holds three labeller starts (23:50:46, 23:50:50, 23:50:58) and one end (23:50:58), because I wrongly logged one more start. There is one real labeller session. I'll log two ends when it finishes. The call count will overstate the labeller by 2.
- 2026-12-21 16:45 PST: the item-1 owner and runner were stopped before a goal existed. Declared void at stage worktrees (rule 21) and used the one allowed repair (refreeze --void), with no code changes.
- Runners 4 and 8 both bent their goals to get under intake check's 100-line Consumers limit: item 4 dropped a schema target, item 8 moved citations from schema files to router lines. A check rule is pushing goals out of shape; logged as a possible ledger cause (1_intake, factory-core/lib/intake/).
- item-9: 27 owner questions in about 30 minutes; the goal also left SCIM email changes without an acceptance criterion because of the seven-AC limit. Logged as a likely intake over-asking or limit finding.
- Tooling: the item-9 owner reported that Grep was unavailable and Bash was limited to ls and sleep, so it could not check the base code for existing answers. Owners may not have been able to mark questions 'code' on any item, so the code-answerable rate may be understated. Recorded as a tooling bug (F/tooling-bugs.json); the reviewers should judge code-answerability by hand.
- 2026-12-21 ~17:50 PST: the tripwire caught item-10's session (owner or runner; the tripwire can't tell which) reading /home/claude/final/queue/item-1/*.meta.json. That is another item's owner answer metadata, which RUNNER.md and OWNER.md forbid. intake-close wrote F/VOID. The one allowed repair was already used (refrozen_from), so by the stop rules the run ends void, with no verdict. No result was read.

## Post-mortem (2026-12-21, written before any result was read)

- **Who caused the void: most likely the orchestrator, not item-10.** The independent check found that every armed read was a single command at 17:56:38, within 4 ms, 18 s after item-10 opened and 11 s before item-10's first question. Only `.meta.json` files were read, across items 1, 2, 4, 5, 7, 8 and 9. Right after writing the item-9 tooling note, the orchestrator ran `grep -c '"kind": *"code"' /home/claude/final/queue/*/*.meta.json` to see whether any owner had marked a question `code`. That is the read the tripwire caught. Item-10's agents are very probably innocent. Run 1's void is the orchestrator's error.
- **Why item 1 was stopped (first attempt).** The task notifications said "the user stopped it", during an exchange where the user asked whether the run was working. The orchestrator didn't ask the user to stop anything.
- **`kit` was not on PATH** for runners, so the skill's `kit lane template goal` failed and runners used the template file instead. This was a tooling bug and is now installed.
- **Agent-call count overstated** by 2 labeller starts that the orchestrator logged by mistake. The runlog still holds them.

## Freeze attempts

```
{"at":"2026-12-21T23:43:26.005Z","beacon":"f0457033b41dc8e59db6532666f1f9024c1b4418","code_commit":"e85d2787cd445a0dcbc4dd4031561398060d3167"}
```
