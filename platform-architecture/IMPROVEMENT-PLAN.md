# Plans 1.8 and 1.9: claims that say only what was proven, and keep their meaning

Written 2026-12-21. The other agent follows `RUNBOOK.md`. Approved to start by the owner the same day ("we can start implementing"). Goes with PLAN.md, stage 2.

**Status, 2026-12-22: stopped.** The second pilot failed its meaning check, so the writing rules of plans 1.8 to 2.0 are removed and the old Reader is back. The new Verifier, the checks on verdicts and the audit tools stay. Do not run `PILOT-2.md` again, and do not start another test, until the gates in `BEST-PRACTICES.md` are built.

**Read `LESSONS.md` first.** The first pilot failed: its claims were correct, but their meaning was lost. The rules changed on 2026-12-21: one finding now holds what happens, when, how bad it is and its consequence, in several sentences if needed. The 220-character limit, the one-sentence rule and the need for separate effects are gone. Scope, searches and the stricter Verifier stay. Where the text below speaks of short facts and effects, it describes the first pilot. Effects remain in the code, unused, until the second pilot is judged.

## The problem

| Run | Random claims correct | Behaviour claims in the record |
|---|---|---|
| Umami run 2 | 35 of 36 (97.2%) | None: the four questions did not exist yet |
| Flaskbb | 22 of 30 (73.3%) | Yes: 4 of the 8 failures |
| Linkding | 22 of 30 (73.3%) | Yes: 5 of the 8 failures |

The Linkding numbers come from PRE-TEST-ADVERSARIAL.md and the owner. The run folders are in the private `zi-runs` repository; Checkpoint 1b is the first time these tools read them.

Behaviour claims arrived with plan 1.5, after Umami run 2. That lines up with the drop but does not prove the cause: the projects and auditors also differ.

Four causes were found in the skill itself:

1. **The Reader was invited to overstate.** It reads one part, is asked about "every" case, and its example claim said "every later event is dropped". The Umami audit (row 31) shows revenue and error events do not go through that path.
2. **A sentence could pass with no Verifier.** A part's job was accepted when its quote was on its line. A false "hashes passwords with bcrypt" passed.
3. **A verdict could be invented.** Two typed verdicts naming a file that does not exist gave "Every claim is verified as supported".
4. **The Verifier's test cases held almost none of the mistakes that fail audits**, so 28 of 28 said little about them.

## What the adversarial pre-test changed

It caught 2 of 8 failures and upheld 18 of 22 controls: refuted by its own rule. That result stands. Its later analysis found that the audit was itself wrong on some claims, in both directions. So:

- The adversarial wording is not adopted.
- The audit is fixed before another Verifier change is measured.
- **The 22 of 30 is not regraded.** The builder deciding that failures were really passes is how a false pass would happen. Only fresh, blind auditors may re-judge those claims (step 3).

## The steps

| # | Step | State |
|---|---|---|
| 0 | Test the changed Verifier instructions: 42 cases, 3 runs | **Not run.** An earlier version got 36 of 38: one badly written case, since corrected, and T5, whose label varied |
| 1 | Close the holes: every written sentence is judged; a verdict needs a real line, its quote and searches that are run again; it must match a saved answer; one agent counts once | Built |
| 2b | Keep the meaning: effects and the meaning check (plan 1.9) | Built |
| 2 | Fix the writing: one fact per claim, a stated scope, and a search behind "only", "every" and "never", run again by `scope.js` | Built |
| 3 | Fix the audit: the rules below, then re-judge the 60 Flaskbb and Linkding claims | Ready: the run folders are in the private `zi-runs` repository |
| 4 | Test cheaply: new Readers rewrite the same parts of Linkding, then Flaskbb; the fixed audit scores them | After 3 |
| 5 | One frozen run on a new project | Only if 4 passes |

**Stop rule for step 4:** if behaviour claims score under 95% on Flaskbb, there is no frozen run. Linkding is for tuning; Flaskbb is the test and is looked at once.

## Plan 1.9: keeping the meaning

Plan 1.8 makes each claim one short fact. The owner saw the cost of that: "messages are lost until the restart" had become "`producer` is set to null". So:

- A **fact** is the proof. An **effect** says what its facts add up to and why it matters. It names its facts, reaches no further than they do, and is verified, audited and shown first.
- Effects are written for high and medium consequences only. The first draft wanted one for every fact; an independent reviewer showed that this would produce filler.
- The **meaning check** (`MEANING.md`) compares the old findings with the new record. Losing one that is true and high fails the checkpoint, and so does keeping fewer than 80% of the medium ones. The 80% is a starting value; the owner can change it before Checkpoint 4.

The same review found faults in the first runbook, now fixed: `prepare` could say every claim had a verdict while some were rejected; an audit could pass with nothing scored, or with "owner" given as proof about code; planted claims could be recognised; new Readers could see the old findings; and two steps could not be carried out.

Not covered: effects across parts. They are left to the problems at step 1.8, and Checkpoint 4 does not test them.

## The three gaps closed before the first run

1. **Every kind of claim is tested.** 7 of the 16 failures were not behaviour claims. With perfect behaviour claims, those 7 alone would leave 53 of 60, or 88%. Connections, data, hosting, parts, web research, answer clarity and gap findings now have a group of their own, drawn in turns so an easy kind cannot fill it. Web and gap claims may use an absolute word only when their quote does.
2. **Missed problems are tested** with two Miss Hunters, the misses the old audit already found, and two judges.
3. **The audit uses another model.** The names are given by the operator, so this rests on an honest log.

**Checkpoint 3, first try (2026-12-21).** Three of four auditors were voided. Reading the public code showed that 2 of the 4 traps they missed were unfair: "the topic search matches topic titles" and "the SQL search backend searches post content" are both true, because neither says only. Without them, both second auditors are valid, and each first auditor missed one real trap. This was settled before any score was computed. So traps are now checked by an agent that does not see their labels, the scorer names every voided auditor at once, and the two auditors are two different models.

**Checkpoint 3, result.** Flaskbb 24 of 30 (80.0%), Linkding 28 of 30 (93.3%), together 52 of 60 (86.7%). What it changes:

- **The first explanation was too narrow.** Behaviour claims were 12 of 14 correct (86%) and the others 40 of 46 (87%). Behaviour claims are not worse than the rest under this audit.
- **11 of the 16 old failures were overturned.** The new audit does not count an omission as an error, so the numbers are not comparable with 22 of 30, which stays on record.
- **The audit is still noisy.** The two auditors split on 21 of 60 claims.
- **The audit may now be too gentle in one place.** ACT-003.3 passed, although the code calculates the order only when none was sent. "Leaving something out is not false" was read as covering conditions. `AUDITOR.md` now says a missing condition is an error. The scores above are not changed for it.

The 8 wrong claims are the best test there is of the new Verifier: Checkpoint 3b.

**Checkpoint 3b, result.** The new Verifier rejected 5 of the 8, and 10 of the other 52. By the table set before, it helps but is not enough alone. `recheck.js` first printed 0 of 8: it compared packet ids with claim ids, and its test used a made-up score file. The operator found the fault and recounted by hand; the tool is fixed. Two things the numbers do not show:

- One miss, REF-discourse-W2.10, may be the audit's error: the Verifier reports the disputed dates on the cited page.
- Some of the 10 are real errors the audit passed. The public code confirms the point made against ACT-003.3 (the order is calculated only when none is sent), the SQLite connection (PostgreSQL when it is set) and the uploads connection (that module deletes files; `forum/utils.py` writes them). So 86.7% may be a little high.

Still not tested before the frozen run: facts, catalog and coverage entries from the workflow Reader, and the summary.

## Audit rules (step 3)

1. **Two blind auditors** judge each claim. A third settles a disagreement without knowing it is one.
2. **A failure quotes the exact words that fail** and the code that contradicts them. No quote, no failure.
3. **Judge the claim at its stated scope.** "Broader than the cited lines" is a failure only if the claim reaches further than its scope.
4. **The auditors are tested.** Ten claims known to be false and ten known to be true are mixed in, unmarked. One missed false claim, or two true ones called wrong, voids that auditor's work. `tools/audit.js` draws the sample and computes the score.
5. **A claim that says nothing counts as wrong,** so the score cannot rise by blurring.
6. **Behaviour claims and effects each get their own score,** next to the total.
7. The builder and the operator never judge, and never regrade.

## Waiting for the owner

**The size of the test.** The rule stays at 30 claims and 95% until the owner changes it. What it proves:

| True accuracy | Chance of passing 30 claims (at most 1 wrong) |
|---|---|
| 90% | 18% |
| 95% | 55% |
| 98% | 88% |

Proposed: 124 claims pooled over several new projects, at most 2 wrong. That gives 95% confidence that accuracy is at least 95%, and is much harder to pass.

## What this cannot do

- Nothing makes a wrong claim impossible. These steps make one harder to write, harder to pass and easier to find.
- A script cannot tell whether a search looked for the right text. The Verifier judges that.
- Someone with a shell can still write a whole false answer file under an invented agent id. `run-cli`, which starts each Verifier itself, is the safer path. The planted claims in the audit are the last defence.
- An independent agent attacked steps 1 and 2 and found 10 problems, now fixed except these:
  - "Orders are not deleted" and facts joined with "and" pass the word rules. The Verifier has to catch them.
  - Searches skip the root `vendor/` and `build/` folders, files over 1 MB, and UTF-16 files. Files in a language the map does not know, such as Kotlin, belong to no part, so a `part` search misses them. Use `project` scope there.
  - Deleting both the record and the saved answers removes a "no".
- Facts and problems in `phase-1.json` have no scope rule yet. On Flaskbb all 43 problems passed the audit.
- Records made before plan 1.8 must be verified again: their verdicts have no saved answers.
- Cost: shorter claims mean more claims, and part jobs now go to the Verifier. Step 4 measures it.
