# Runbook for the agent that runs plans 1.8 and 1.9

You are the **operator**. Follow this file in order. The reasons are in `IMPROVEMENT-PLAN.md`. Every command runs from `platform-architecture/` unless it says otherwise.

## Rules

1. **Stop at every checkpoint.** Paste the real command output into `RUN-LOG.md` (in `zi-runs`, see rule 12), commit it, then go on only if it passed.
2. **STOP means stop.** Tell the owner the checkpoint, the output and what is missing. Do not work around it.
3. **Never write a verdict, an audit answer or a score yourself.** Verdicts come from Verifiers, answers from Auditors, and scores from `tools/audit.js`.
4. **Never edit** `verification.json`, `verifier-answers/`, `today.json`, `KEY.json`, `score.json` or any answer file. Claims are fixed by their Reader in `architecture/data/areas/`.
5. **Never change a test, a limit or a pass mark to make something pass.**
6. **Every Reader, Verifier and Auditor is a fresh agent with its own context.** Give it only what this file lists. Use its real id for `--agent`.
7. **Never regrade.** A failed score stays failed, even if you think the auditor was wrong.
8. **Never say a step worked without its output.** If you did not run it, write "not run".
9. **Use two models.** One auditor is a different model from the Readers and Verifiers, and the other is the strongest model you have; any third auditor is the different one. The same goes for the two old-finding judges, the two Miss Hunters and the two miss judges. One model tends to make and miss the same mistakes. Always use high effort. Log the real model name of every agent.
10. **Do not raise a budget.** When it is used up, STOP.
11. Never write the owner's yes.
12. **The run folders are private.** Never copy them, or what they say about security holes, into this public repository. Keep `RUN-LOG.md` and every OUT folder in the private `zi-runs` repository, in a folder of its own. Never change the original run folders there.

`RUN-LOG.md` gets one row per action: time, checkpoint, command, exit code, agent id, tokens if known. Paste outputs under the table.

## Budgets

| Checkpoint | Most agents |
|---|---|
| 2 | 6, and 1 replacement |
| 3 | 14: for each project a planter, a checker, 2 auditors, 1 third auditor and 2 replacements |
| 3b | 6 |
| 4a | 40 |
| 4, each project | Readers + 6 × (batches in the first `prepare`) + 22 |

At Checkpoint 4, work the number out after the first `prepare` and log it. **If it is over 80, STOP and give the owner the number before starting any Verifier.**

## Checkpoint 0: can you do this?

```bash
node --version                      # 22 or newer
gitleaks version                    # must print a version; or set ZI_GITLEAKS to its path
git rev-parse HEAD && git status --short     # nothing uncommitted
```

Also confirm that:
- you can start fresh agents that do not see this chat, and files last between commands;
- agents can open web pages (needed for the Researcher and web claims);
- you can use a second model for the audit. **If not, STOP and ask the owner.** Only their written yes allows `--owner-allows-same-model`, and the report must say so.

Clone the private run folders: `git clone https://github.com/jonathandrobles805/zi-runs`

**Pass:** all true. Otherwise STOP.

## Checkpoint 1: the scripts

```bash
node tools/regression/run.js scripts    # want: 105 of 105 script cases passed.
node tools/check_skill.js               # want: 0 problems
```

**Pass:** both, exactly. Otherwise STOP. Do not edit the tests.

## Checkpoint 1b: the saved runs

No agents, no cost. This proves the tools can read the real runs before anything is spent.

```bash
node tools/audit.js doctor --project ZI-RUNS/flaskbb/project --out OUT --ids ZI-RUNS/flaskbb/ids.json \
  --parts AREA-base-github-docker-more,AREA-flaskbb-base-auth-cli-more
node tools/audit.js doctor --project ZI-RUNS/linkding/project --out OUT --ids ZI-RUNS/linkding/ids.json \
  --parts AREA-base-scripts,AREA-bookmarks-views,AREA-bookmarks-base-frontend-management-more
```

**Pass:** both end with `USABLE`. Otherwise STOP and send the output. Do not edit the run folders to make it pass.

## Checkpoint 2: the Verifier

**Why:** `agents/verifier.md` changed after its last test, so its result is unknown. An earlier version got 36 of 38 on fewer cases.

```bash
rm -rf /tmp/blind /tmp/work && cp -r . /tmp/work
(cd /tmp/work && node tools/regression/run.js verifier prepare)      # want: 42 cases, 3 runs, 15 batches
mkdir -p /tmp/blind/projects
cp -r test-projects/shop-api test-projects/verifier-fixtures /tmp/blind/projects/
cp zi-platform/agents/verifier.md /tmp/blind/
(cd /tmp/work/tools/regression/verifier-runs && for f in run-*/*.json; do mkdir -p "/tmp/blind/$(dirname $f)"; sed 's#/tmp/work/test-projects#/tmp/blind/projects#' "$f" > "/tmp/blind/$f"; done)
```

Start 6 fresh agents: one per run (1, 2, 3) and project (`shop-api`, `verifier-fixtures`). Give each this text with N and P filled in:

> Read /tmp/blind/verifier.md and follow it exactly: you are that Verifier. Judge every packet in /tmp/blind/run-N/P-*.json. The project folder is /tmp/blind/projects/P. Read nothing outside those files and that folder. Write one JSON array per batch beside it, as the same name ending in .answer.json. Start no other agents.

When all 15 answer files exist:

```bash
mkdir -p tools/regression/verifier-runs && cp -r /tmp/blind/run-* tools/regression/verifier-runs/
node tools/regression/run.js verifier check
```

**Pass:** 42 of 42. Commit the answers. **Otherwise STOP** and send the owner the FAIL lines. Do not run it again hoping for a better result.

## Checkpoint 3: re-judge the old claims

RUN is `ZI-RUNS/flaskbb/project` or `ZI-RUNS/linkding/project`, and the 30 ids are in `ids.json` beside it. The Linkding sample was redrawn with its original seed, because the first file was never saved. It holds all 8 known failures. Say this in the report.

For each project, with RUN as its folder and OUT as an empty folder outside it:

1. Copy `ids.json` to `OUT/ids.json`.
2. Start one fresh agent, the **planter**. Ask it for `OUT/planted.json`: `{"false": [10], "true": [10]}`. Each item is `{"part": "PART-...", "claim", "evidence": [{"type": "code", "file", "line", "quote"}]}`, with a part id the project uses. The false ones look like the old failures: true of the cited line, but the claim's own words reach further and are false there ("the only", "every", a condition left out). Do not add the scope or the part to the claim's text; the script does that. The planter opens the code for each one and notes the proof in `OUT/planted-why.md`. It audits nothing. **A false claim must be untrue as written, and the planter names the line that makes it untrue. Leaving something out is not enough:** "the search matches titles" is true even if it also matches names.
3. **Check the traps.** A fresh agent of the strongest model, not the planter, gets `AUDITOR.md`, `plant-check.json` and the clean code copy of the next step, and answers as an auditor. It is not told that these are planted.
   ```bash
   node tools/audit.js plants --project RUN --out OUT --old-claims --planted OUT/planted.json
   node tools/audit.js plants-ok --project RUN --out OUT --old-claims --planted OUT/planted.json CHECK.json
   ```
   Want `All planted claims are fair.` For each `REPLACE`, the planter writes a new one, and all are checked again. Two rounds at most, then STOP. Leave out `--old-claims` in Checkpoint 4.
   Then draw the sample:
   ```bash
   node tools/audit.js sample --project RUN --out OUT --ids OUT/ids.json --planted OUT/planted.json
   ```
4. Copy the project without `architecture/`, and without any audit or report files, to a new folder. Start two fresh **Auditors**. Give each `AUDITOR.md`, `packets.json` and that copy. Never give them `KEY.json`, `planted*`, `ids.json` or the old audit.
5. ```bash
   node tools/audit.js score --project RUN --out OUT --writer-model NAME --auditor-model NAME A.json B.json
   ```
   - `INCOMPLETE` naming format problems: send that auditor only the ids and the problem text, never a hint about the verdict.
   - `INCOMPLETE` asking for a third auditor: start one with just those packets, then add its file as the third.
   - A trap that looks unfair after the draw: do not decide it yourself. Send the owner the claim and its proof. Only traps the owner lists go in `OUT/void-plants.json`.
   - `VOID`: replace that auditor once. VOID a second time: STOP.

**Pass:** a score is printed for both projects. Any score passes here: this measures the old claims with the fixed audit. The recorded 22 of 30 stays in the reports; write the new number beside it.

## Checkpoint 3b: does the new Verifier catch the old mistakes?

The old Verifiers passed all 60 audited claims, and the audit found 8 of them wrong. This shows cheaply what the new Verifier would have stopped. RUN and OUT are those of Checkpoint 3.

1. For each project: `node tools/recheck.js batches --project RUN --out OUT`. It writes 3 batches in `OUT/recheck/`.
2. Start 6 fresh Verifiers, one per batch, on the strongest model. Give each `zi-platform/agents/verifier.md`, its batch file and the clean code copy. They must not see any other file in OUT, and are not told that the claims were audited. Each writes `batch-N.answer.json` beside its batch.
3. For each project: `node tools/recheck.js compare --project RUN --out OUT`.

Run it once. Add the two projects together. The rules were set before any result:

| Caught, of 8 | What it means |
|---|---|
| 7 or 8 | The Verifier alone would bring the old claims to about 98%. Ask the owner about Checkpoint 4 |
| 5 or 6 | It helps, but is not enough to be sure of 95%. The writing rules must do the rest |
| 4 or fewer | The Verifier is not the fix. STOP, and send the owner the `MISSED` lines |

If it rejects more than 10 of the other 52, it is too strict: report that as well. In every case STOP here and report.

## Checkpoint 4a: the pilot

One small part, start to finish. It shows whether the new rules write better claims before the full Checkpoint 4 is paid for.

**Part:** `AREA-bookmarks-views` of Linkding. **Most agents: 40, every attempt counted.** STOP and ask at 40.

Do Checkpoint 4 with these changes:
- Steps 1, 2, 5, 6, 7, 8 and 9 for this part only. Skip 3, 4 and 10.
- Verifiers and the trap checker: Claude, strongest model, high effort. Reader: the same. Planter: Codex. Auditors: one Claude and one Codex. Third auditor: Codex. Old-finding judges: one of each. Agent 3 of the meaning check: Codex.
- Step 8 uses `--others 30 --pilot`.
- Before step 5, log the number of batches. If it is over 9, STOP and give the owner the number.

The old claims of both projects scored 52 of 60 (86.7%) under this audit. The rules were set before any result:

| `score`, all claims | What it means |
|---|---|
| 95% or more, and `meaning` prints `PASS` | The rules work on this part. Ask the owner about Checkpoint 4 on Flaskbb |
| 87% to 94%, or `meaning` fails | Better, or not clear. Give the owner the FAIL table of Checkpoint 4 |
| Under 87% | The rules did not help. STOP. Do not propose more rules; give the owner the FAIL table |

In every case STOP here and report, with the cost in tokens and dollars for each kind of agent.

## Checkpoint 4: do the new rules work?

Linkding first. You may improve the instructions after it, once, if the owner agrees. Then run Checkpoints 1 and 2 again. **Flaskbb is the test: run it once and change nothing after it.**

Use the parts whose behaviour claims failed before:

| Project | Parts |
|---|---|
| Linkding | `AREA-base-scripts`, `AREA-bookmarks-views`, `AREA-bookmarks-base-frontend-management-more` |
| Flaskbb | `AREA-base-github-docker-more`, `AREA-flaskbb-base-auth-cli-more` |

1. **Copy the run folder** to COPY. In COPY, delete everything in `architecture/` except `map.json`, `scan.json`, `data/reading-plan.json` and `data/dependency-health.json`. Delete any audit, exchange or report files elsewhere in it. Then run `find COPY/architecture -type f` and paste the output: it lists those files and nothing else. A Reader that can see the old findings spoils the test. If a part in the table is not in `reading-plan.json`, STOP.
2. **Read.** One fresh Reader per part, with `agents/reader.md`, the words "part mode", the part id, COPY and the skill folder. Then for each part:
   `node zi-platform/scripts/parts.js check AREA-ID --project COPY`
   Want `PASS`. Send failures back to that Reader, three tries at most, then STOP.
   **Do not run `parts.js merge`.** It needs every part of the project and will fail here.
3. **Owner answers and a product.** 7 of the 16 failures were not behaviour claims, so the other kinds are tested too.
   ```bash
   node tools/audit.js interview --project OLD --out COPY --product discourse     # Flaskbb. For Linkding: pinboard
   ```
   If it says the name is wrong, use one it lists. Start one fresh agent to fill in `clarity` (and `clarity_reason`) for each answer in `COPY/architecture/data/phase-1.json`, by the rules in step 1.6 of `zi-platform/references/phase-1-discover.md`. It changes nothing else. Start one fresh Researcher with `zi-platform/agents/researcher.md` for that product. Then:
   `node tools/audit.js research --project COPY --out OUT` must print `PASS`.
4. **Hunt for gaps.** `node zi-platform/scripts/gaps.js list --project COPY`. Start two fresh Gap Hunters with `zi-platform/agents/gap-hunter.md`, round 1, letters A and B, apart. Tell each to look only at the files of the parts in the table (give the list from `reading-plan.json`). One round only. Write `decisions.json` as step 1.8b says.
5. **Verify.** `node zi-platform/scripts/verify_claims.js prepare --model strong --project COPY`. One fresh Verifier per batch, with `agents/verifier.md`, the batch and COPY. If the agent is barred from reading `architecture/`, copy the batch file, unchanged, to a folder outside COPY and give it that path. Save each answer outside COPY, then:
   `node zi-platform/scripts/verify_claims.js record FILE --agent REAL-ID --model strong --project COPY`
   A line starting `SKIPPED` means that verdict was not accepted. Send that Verifier the message; it corrects its proof, and you record it again. `ALREADY RECORDED` is fine: ignore it.
6. **Correct.** A claim judged partly or not supported goes back to the agent that wrote it, to be corrected or removed. **Run `parts.js check` for that part (or `audit.js research`) again after every change.** A removed fact is also taken out of every effect that uses it.
7. **Repeat 5 and 6.** Each claim needs two agents. Effects appear in `prepare` only when their facts have closed, so expect more passes. A claim still disputed after three corrections is removed and logged. Go on only when this exits 0 and says `Every claim is verified as supported.`:
   `node zi-platform/scripts/verify_claims.js status --project COPY`
8. **Audit**, as in Checkpoint 3 with a new planter and new Auditors. Here each planted item also has `"scope"`: `cited_lines`, `file`, `part` or `project`. A false one must be false **at that scope**, so give false ones `file`, `part` or `project`. **At least 3 of the false and 3 of the true ones are effects:** they also have `"follows_from"`, a list of 1 to 6 real `BEH-` ids of COPY. A false effect does not follow from those facts, or leaves out a condition. Any planted item may have `"searches"`, as real ones do.
   `node tools/audit.js sample --project COPY --out OUT --kind behaviour --n 30 --all-effects --others 30 --planted OUT/planted.json`
   Log the line `Other kinds:`. If it says there are too few claims, or no effects, STOP and report that.
9. **Check the meaning**, with three fresh agents and `MEANING.md`. OLD is the untouched run folder:
   ```bash
   node tools/audit.js old --project OLD --out OUT --parts AREA-ONE,AREA-TWO
   # agent 1 writes OUT/old-judged-1.json, and agent 2, apart, writes OUT/old-judged-2.json
   node tools/audit.js kept --project COPY --out OUT
   # agent 3 writes OUT/meaning-judged.json
   node tools/audit.js meaning --project COPY --out OUT
   ```

10. **Look for what was missed.** Two fresh Miss Hunters, apart, get the project code without `architecture/` and the list of files in the tested parts. They do not see the record. Each writes `OUT/miss-1.json` or `OUT/miss-2.json`: a list of `{"title", "what", "file", "line", "quote"}`, for every way those files can lose or expose data, give someone access they should not have, get money wrong, or stop the system. `[]` is a real answer.
    Write `OUT/known-missed.json` in the same form, from the table "Genuine new misses" in the old report, for the tested files only. Copy the finding; open the code for the line. Use `[]` if none are in those files, and say so.
    ```bash
    node tools/audit.js misses-list --project COPY --out OUT
    # two fresh judges, apart, get miss-list.json and the code. Each writes miss-judged-1.json or miss-judged-2.json:
    # [{"id", "true": true/false, "importance": "high/medium/low", "covered_by": ["EFF-..."] or [], "reason": "file:line and why"}]
    node tools/audit.js misses --project COPY --out OUT
    ```
    `high` means what `MEANING.md` says. `covered_by` names a claim only if its reader would learn of the problem.

**Pass, on Flaskbb: all three print `PASS`.**

| Command | Needs |
|---|---|
| `score` | 95% in each group: 30 behaviour claims (29 right), about 30 of the other kinds, and every effect. In a group under 20, none may be wrong |
| `meaning` | Every true, high old finding kept, and at least 80% of the medium ones |
| `misses` | No high problem missed |

**FAIL:** STOP. No frozen run. So that the next fix is aimed at the real cause, give the owner this table with one row per wrong claim, lost finding and missed problem:

| Claim id | Kind | The exact words that failed | The code that shows it | Which rule should have stopped it, and why it did not |
|---|---|---|---|---|

Do not propose fixes for tool errors in its place. That is how the last two rounds of fixes missed the cause.

Also report, for each project: claims written, effects written, claims removed, agents used, tokens and hours, and the medium findings that lost meaning.

## Checkpoint 5: the frozen run

Do not start it. Send the owner the results of Checkpoints 1 to 4 and ask for:

1. a yes to run;
2. the new project and its commit;
3. the test size: 30 claims as now, or the proposed 124 with at most 2 wrong;
4. a budget;
5. which model audits.

The frozen run is scored the same way: every group, the missed problems, and a different model for the audit.

Then write the pre-registration as `SCORED-RUN-2.md` does, commit it, and begin.

## The report

Use this shape, with nothing rounded up:

```text
Checkpoint:  passed / failed / not run
Commit:
Command and its real output:
Score:       x of y (from score.json)
Meaning:     x of y kept (from meaning-score.json)
Agents used: n of the budget
Models used: writers, verifiers, auditors
What went differently from this file:
What I could not check:
```
