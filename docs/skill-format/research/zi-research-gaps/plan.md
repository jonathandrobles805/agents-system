# zi-research gaps: combined plan

Sources: [evidence.md](evidence.md), [reuse.md](reuse.md), [teaching.md](teaching.md) and [proof.md](proof.md). Four independent workers wrote them on 2026-11-30. The coordinator re-checked their key claims against the code (see the last section).

Order rule: **build the measuring first, then the cheap checks done by a script, then the agent checks.** Each lane after the first is accepted only if the measurement shows it improves things.

## Already fixed this session

- The research notes sat under `docs/research/`, where `validate_docs` treats every file as a research file. That gave 108 violations and blocked every researcher's stop. The notes were moved to `docs/skill-format/research/`, and `validate_docs --changed` now passes.

## Lanes, in order

| # | Lane | What | Cost | Where |
|---|---|---|---|---|
| 1 | Measure first | Fix the 2 tests that fail on macOS: `sandbox.test.js:327` expects the Linux error text, and `shell_changes.test.js:167` uses GNU `sed -i`. Run one `claude plugin eval` pilot (N=1) to settle 4 unknowns, then the 5 cases × Haiku/Sonnet/Opus matrix. Reword the 3 eval cases that start with `/zi-research`. Build a quality eval of 15 questions with gold answers; 2 of them have no answer. Grading is strict, with no substring matching; tokens and cost are recorded; N=3; the pass rule is written down first. | About 400 lines plus one matrix run, cost unknown until the pilot. | Separate kit lane; the tests could be a small fix of their own. |
| 2 | Hard script checks | In `validate_docs`, research files only, for zero tokens: |  | Separate kit lane, tests first (`validate_docs.test.js`, 10+ cases). |
|  |  | - a mandatory snippet of at least 8 non-space characters that is unique, or at least 24 characters; |  |  |
|  |  | - the cited path stays inside the repo (realpath); |  |  |
|  |  | - citations are resolved at the file's own `Commit:`; |  |  |
|  |  | - `[inferred]` ids must exist; |  |  |
|  |  | - Confidence and Recommendation must cite findings; |  |  |
|  |  | - `[verified: cmd]` needs real output; |  |  |
|  |  | - `[docs]` needs a quote of at least one sentence and at most about 300 characters; |  |  |
|  |  | - a cited range is capped (60 lines, to be measured). |  |  |
|  |  | Hook: validate only the files this agent wrote, and let the stop through when `stop_hook_active` is true. | 0 tokens |  |
| 3 | Researcher rewrite | Add 6 lines of good and bad examples (about 250 tokens). Every validator error shows how to fix it. Never write INDEX rows. Remove "read INDEX first" (`researcher.md:26`). Pin docs that have no version by date. Ask WebFetch for verbatim text, because it returns a summary otherwise. | About 250 tokens per spawn | This branch: `researcher` is on the rewrite list. |
| 4 | zi-plan resolve path | Call `/zi-research <slug>` instead of spawning researchers directly. Then zi-research is the only thing that registers research. | 0 | This branch, in zi-plan's turn. |
| 5 | Transcript check | The stop hook requires every quote, snippet and command output to appear in the researcher's own tool results (`agent_transcript_path`). It starts as a warning, skips findings unchanged since HEAD, and never blocks when the transcript is missing. | 0 tokens; needs a probe of the transcript format | Separate lane after 2. |
| 6 | Claim checker | Spawned by zi-research after validation and before Register. A script builds its input: each claim plus its exact cited lines, nothing else. It runs on Haiku and checks all claims. Every verdict quotes its evidence, and a script checks that quote. Each batch includes 1-2 claims known to be false; if one is marked supported, the batch re-runs on Sonnet. Sonnet also gives a second opinion on every "unsupported" verdict and on high-risk lanes. | Small per file; measure in lane 1 | Separate lane; needs lane 1. |
| 7 | Reuse | `kit lane index cites` is a query, not a stored file. It returns the cited ranges from research files that already passed, about 1k tokens. Freshness is checked per cited range through `git diff -U0`, or ranges are used only to narrow a re-verify. A borderline lookup returns a `candidate`; the researcher reads that file and either answers or returns `answered-by: <slug> F2`, a script checks the ids, and `index alias` stores the new wording. No embeddings and no separate judge agent (one spawn measured at about 76k tokens). | Saves 10-20% per later researcher (estimate); measure in lane 1 | Separate lane; needs lane 1. |
| 8 | Web sources | Listed in `cites`, but a new file still fetches the page. The source goes stale when its version leaves the lockfile, or after a set age (30 days, a guess). High-risk claims get a longer quote (about 1,200 characters) with the fetch date, re-checked by zi-plan for a high-risk spec. | 0-small | Separate lane. |

## Rejected, with reason

- **Saving a copy of each page:** the agent writes both the quote and the copy, so a script gains nothing it can check (evidence.md).
- **Looser lookup thresholds:** containment scoring at 0.75 reused two wrong questions (reuse.md).
- **Embeddings:** a new key and dependency, and they still need a threshold (reuse.md).
- **A separate reference file for the researcher:** every spawn needs it, so loading it on demand saves nothing, and agents have no folder for one (teaching.md).

## Open, settle by measuring

- Whether `stop_hook_active` stays true across further tool calls, and the transcript format (lane 5). Settle with a probe run.
- Whether `plugin eval` cost includes subagents; whether `--model` overrides the agent's model; skill target syntax (lane 1). Settle with the pilot.
- The thresholds: snippet length, the 60-line range, 30 days, the borderline lookup band. Settle with the quality eval.
- How often the claim checker wrongly fails a claim, and how often a researcher wrongly claims `answered-by`. Settle with the quality eval.

## Coordinator re-checks (this session)

| Claim | Evidence | Result |
|---|---|---|
| The snippet is optional | `kit/scripts/validate_docs.js:431-437` | confirmed |
| The notes block the researcher stop | `validate_docs --changed`: 108 violations before the move, all files valid after | confirmed and fixed |
| The two failing tests are macOS-only | `sandbox.test.js:327` matches `Read-only file system`; `shell_changes.test.js:167` uses `sed -i` with no suffix | confirmed |
