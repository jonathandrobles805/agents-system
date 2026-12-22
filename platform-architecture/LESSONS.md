# What went wrong, and what we learned

Read this before changing the skill, the tests or the runbook. Add a row for every failure, including your own. Keep details of security holes out: this repository is public.

## Failures of the plan (written by Claude, who made them)

| # | What went wrong | What it cost | Lesson |
|---|---|---|---|
| 1 | **The writing rules removed the meaning.** One fact per claim, 220 characters, effects optional. The pilot scored 61 of 61 correct, and 2 of 45 important old findings kept their meaning; 0 of 11 high ones | The first pilot, about $30 | Correct is not the same as useful. Measure both, always. The owner warned of this before the pilot |
| 2 | **The first explanation was wrong.** Behaviour claims were blamed for the failures. Under the new audit they were 86% correct and the others 87% | Rules aimed at the wrong place | Test an explanation cheaply before building on it |
| 3 | **Unfair traps.** 2 of the 4 false claims that auditors "missed" were true | Good auditors voided, extra rounds | Check the test before trusting its result |
| 4 | **The audit rule was too gentle.** "Leaving something out is not false" let a claim pass that left out a condition | One known wrong pass | A missing condition is an error; a missing extra is not |
| 5 | `recheck.js` printed 0 caught when the answer was 5. Its test used a made-up score file | A false result, caught by the operator | Test with files the real tools wrote |
| 6 | `run-cli` told Verifiers to open a file they were barred from. Its test used a stand-in for `claude` | 7 agents, $1.64 | Try one real agent before starting a group |
| 7 | The scorer stopped at the first bad auditor and hid the second | One round | Report every problem at once |
| 8 | The pilot skipped the gap hunt and the problem list, then was judged on findings that came from them | The meaning score was partly unfair | Judge a step on what that step can produce. Then test the whole chain |

| 9 | The meaning check counted a medium finding that another Reader did not report as lost meaning. Two careful Readers never report the same list | The first pilot fails under the corrected measure as well (0 of 11 high; 2 of the 12 medium ones reported) | Keep "the point is gone" apart from "it was not reported". Changed before the second pilot ran |
| 10 | **The second pilot failed too.** 47 of 51 correct (92.2%); behaviour 17 of 21 (81.0%). All 3 high old findings were kept, and 6 of the 13 medium ones reported. 17 of 21 findings were rated low, and those need no consequence | About $28 | The rule set before the run was followed: the new writing rules are removed |
| 11 | **No research before building.** The first pilot's mistake is described in a paper from 2024, and Anthropic's guides cover most of the gaps in our tests | Two pilots | Look for how others do it first. See `BEST-PRACTICES.md` |
| 12 | The old and new versions were never run side by side | Nobody can say if a pilot beat the old skill | Always run both, on the same part, with the same judges |

**Where the meaning was lost, in pilot 1:** in the writing, not in the corrections. The Verifier changed 6 of 61 claims, and most changes added a missing condition.

## Failures before the plan

| What went wrong | Lesson |
|---|---|
| Two rounds of fixes targeted tool errors, not the claims that failed | Start from the failed claims |
| The old audit counted omissions as errors, and its Linkding answers were not saved | Save every sample and answer |
| Verdicts could be typed in by hand, and part descriptions were never judged | A check that can be skipped will be |

## What worked: keep it

- Stopping at the first failed checkpoint. No full run has been paid for on a version that failed.
- Hidden false claims, two auditor models, and a script that computes the score.
- Limits set before the result is seen.
- An operator that checks the tools and does not trust their output.
- The new Verifier: it rejected 5 of 8 mistakes the old one had passed.

## Not known yet

- Whether claims that keep their meaning can reach 95%.
- Whether a result on one small part holds for a whole project, or for a project nobody has seen.
