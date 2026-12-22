> **Done, 2026-12-22: failed.** Kept as a record. Do not run it again. See `LESSONS.md`.

# Pilot 2: whole findings

For the agent on the owner's Mac. The owner is asleep: ask nothing. Follow this to the end, or to a STOP.

`RUNBOOK.md` gives the detail of the steps named here, and its Rules hold. Where the two differ, this file decides.

**Question:** can a finding be correct **and** still say what goes wrong?

**Limits:** 46 agents counting every attempt, and $45 of Claude usage. At either limit, STOP and report.

## If something goes wrong

- **A tool fault, or an agent blocked by permissions:** find the cause. If it is in how you started the agent (a path, a permission, a flag), fix that, log it and go on. If it is in a script of the skill, STOP. Never edit the skill, a test, a rule, a score or an answer.
- **A new kind of agent:** start one, check that its answer is complete and accepted, then start the rest.
- **Start fresh sessions.** Do not resume one: a resumed session loses its allowed tools.
- **Verifiers may not read `architecture/`.** Copy each batch file, unchanged, to a folder outside COPY and give that path.
- **A wrong line number or quote in an auditor's answer:** two format rounds at most, by that auditor, with the full path given. 0 verdicts may change.
- **STOP** means: write the report with what you have.

Models: Reader, Verifiers and trap checker are Claude, strongest model, high effort. Planter, third auditor and meaning agent are Codex, high effort. One auditor is Claude and one is Codex.

## Step 1: the scripts

```bash
cd ~/Documents/zi-plan-1.9/platform-architecture
node tools/regression/run.js scripts     # want: 107 of 107
node tools/check_skill.js                # want: 0 problems
```

Anything else: STOP.

## Step 2: the Verifier (6 agents)

`agents/verifier.md` changed, so do Checkpoint 2 of `RUNBOOK.md` again: 45 cases, 15 batches. Delete `tools/regression/verifier-runs` first.

- 45 of 45: go on.
- Fewer: look at the failed cases. If a case that should be rejected was called `supported` in any run, STOP. If every failed case differs just in its label (`partly` or `not_supported`), or rejects a true claim, log it as "not passed", list the cases, and go on.

## Step 3: read (1 agent)

COPY is `~/Documents/zi-pilot-2-copy`, OUT is `~/Documents/zi-out/pilot-2`, OLD is `~/Documents/zi-runs-clone/linkding/project`. The part is `AREA-bookmarks-views`.

Do steps 1 and 2 of Checkpoint 4 for this part, from OLD. Use nothing from the first pilot: the Reader must not see it. The Reader follows the **new** `agents/reader.md`.

Log how many findings are high, medium and low.

## Step 4: verify and correct

Do steps 5, 6 and 7 of Checkpoint 4. If the first `prepare` makes more than 9 batches, STOP.

When a claim goes back, give the Reader the Verifier's reason, its `Fix:` and rule 5 of "Tell the whole finding, and prove it": **repair the words, keep the consequence.** Two correction rounds at most. A claim still open after them is removed. Log every claim removed, and every consequence removed or shortened, with its text before and after.

Go on when `verify_claims.js status --project COPY` exits 0.

## Step 5: audit

Do step 8 of Checkpoint 4 with this sample. At least 5 false and 5 true planted claims have a `"consequence"`.

```bash
node tools/audit.js plants    --project COPY --out OUT --planted OUT/planted.json
node tools/audit.js plants-ok --project COPY --out OUT --planted OUT/planted.json CHECK.json
node tools/audit.js sample    --project COPY --out OUT --kind behaviour --n 30 --others 30 --pilot --planted OUT/planted.json
node tools/audit.js score     --project COPY --out OUT --writer-model MODEL --auditor-model "CLAUDE-MODEL,CODEX-MODEL" A.json B.json
```

- Traps: three rounds of replacement at most, then STOP.
- Too few claims: if there are under 15 findings, STOP and report the number.
- `VOID`: replace that auditor once. A second `VOID` of the same auditor: STOP.
- A trap that looks unfair after the draw: do not leave it out. Put the claim and its proof in the report, and STOP if the score depends on it.

## Step 6: meaning (1 agent)

The old findings of this part were judged in the first pilot by two agents. Use those files again, for the behaviour findings alone, because this pilot does not run the gap hunt or the problem list.

```bash
cp ~/Documents/zi-out/pilot/old-judged-1.json ~/Documents/zi-out/pilot/old-judged-2.json ~/Documents/zi-out/pilot-2/
node tools/audit.js old     --project OLD  --out OUT --parts AREA-bookmarks-views --only BEH
node tools/audit.js kept    --project COPY --out OUT
# one fresh Codex agent, as Agent 3 of MEANING.md, writes OUT/meaning-judged.json
node tools/audit.js meaning --project COPY --out OUT
```

## How it is read

Set on 2026-12-21, before any result. The old skill scored 86.7% on two whole projects.

| `score`, all claims | `meaning` | What it means |
|---|---|---|
| 95% or more | PASS | It works on this part. Next: Checkpoint 4 on Flaskbb, if the owner agrees |
| 87% to 94% | PASS | Better than the old skill, with its meaning. The wrong claims show what is left |
| Under 87% | PASS | No better than the old skill |
| Any | FAIL | Stop changing the writing rules. Go back to the old ones and keep just the new Verifier |

## The report

Commit all of OUT and `RUN-LOG.md` to `zi-runs`. Leave on screen:

1. The `score` line, and each wrong claim with its failing words and reason.
2. The full output of `meaning`.
3. Step 2's result.
4. Findings at each importance; claims corrected, shortened and removed.
5. **Five new findings in full,** the first five by id, statement and consequence, so the owner can judge the meaning.
6. Agents, tokens and dollars for each kind.
7. What went differently from this file, and what was not checked.

Then stop.
