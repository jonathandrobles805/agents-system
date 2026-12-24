# Notes

Nothing here changes the plan until you answer.

## Where your 14 agreed fixes (v7) went
| Fix | Part |
|---|---|
| 1 measure, 2 done-when, 3 question type, 12 critical in terminal | 1 |
| 13 rules file | 11 and 12; part 9 says when it was not used |
| 4 weights locked, 5 unproven must-have can't win, 6 judge gets the problem properties | 11 |
| 7 reuse on fixed fields | 10 |
| 8 search limit | 2 |
| 9 script runs every step, 10 separate agents | Agent rules in `SPEC.md` |
| 11 permissions not hooks, 14 answer key first | `ARCHITECTURE.md`, Before part 1 |

## Left for later, not removed
- Following links from one source to another
- The judge's second look, after the page is saved
- Deep research on the option you chose
- The check for conflicts with the platform rules file: it comes with part 11, because fact questions run without that file
- A check that stops you from choosing an option with an unproven must-have. Part 11 only marks it "can't win"
- Reuse, the options grid and the sandbox test (parts 10 to 12). Until then, choice and how questions are sent back, so those questions in the answer key can't be scored yet. Your build order had the grid earlier

Reason: your own rule is to add a layer only when a test shows a real failure. Security layers are the exception, so none of those is postponed except the sandbox, which only part 12 needs.

## The order of the parts changed
- Problem: my list in chat started with "save a page". Each part needs the output of an earlier one, so asking comes first.
- Evidence: skill-standard page 3, step 3
- Suggestion: keep the order in `SPEC.md`. Reuse moves to part 10, because there are no past reports to reuse yet.
- User's answer:

## Python or JavaScript
- Problem: the draft from 2026-12-23 is Python. Your decision D2 is JavaScript.
- Evidence: notes/08-handoff.md D2; the draft's `source.py` says a changed DNS answer is not caught, and `fetch.js` pins the address
- Suggestion: JavaScript. The Python draft is kept, unchanged, in `plans/research/python-draft/`.
- User's answer:

## Small things I added
- Problem: these are not in your file list: a searcher agent, `code.js`, `levels.js`, recorded answers for evals.
- Evidence: agents can't be told apart without their own instructions; your code notes ask for `path:line` at a fixed commit; the "go up a level" rule had no owner; evals block the network
- Suggestion: keep them.
- User's answer:

## The tests are in Python
- Problem: our checker accepts only `tests/test_*.py`, but the scripts are JavaScript.
- Evidence: `check_skill.py`, script tests check
- Suggestion: short Python tests that run the JavaScript, so nothing else has to change.
- User's answer:

## When does the skill count as better?
- Problem: you agreed on the scoring, not on a pass mark.
- Evidence: notes/08-handoff.md, fix 14
- Suggestion: a higher score than plain Claude on fact questions, 0 claims without an exact quote, and no hostile case that changes the outcome.
- User's answer:

## The skill's name
- Problem: the repo already has `zi-research`, and the orchestrator calls that name.
- Evidence: `kit/skills/zi-run/SKILL.md` and `kit/skills/zi-plan/SKILL.md`
- Suggestion: build as `research`. Replace `zi-research` only after it beats plain Claude on the answer key.
- User's answer:
