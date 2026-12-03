I wrote the plan to `docs/plans/check-json-plan.md`. I haven't committed it or changed any code, and I couldn't run `check.sh` here because that permission was declined. So the plan is based on reading the code, not on the script's real output.

**Main points of the plan:**
- **The work goes in `check.js`, not `check.sh`.** `check.sh` is one line that already passes every flag through to `check.js` (`docs/skill-format/check.sh:4`). It only needs a new usage comment.
- **Output format:** one JSON object on stdout with `ok`, `range`, `inScope`, `notYet`, `fails[]`, `todos[]` and `error`. Each fail or to-do has a check number, the check's name and the same message the text mode prints, so the two modes can't disagree.
- **Exit codes:** 0 when everything passes and 1 when a check fails, as now. A new code, 2, means the script itself broke (for example, a bad base ref). Today those breakages throw a stack trace and exit 1, which looks the same as a check failure. Exit 2 applies only with `--json`.
- **Code changes:**
  - Store results as records instead of preformatted strings.
  - Split the report at `check.js:257-261` into a text branch and a JSON branch.
  - Move the flag parsing to the top of the file so the error handler is in place before the first git call.
- **Text mode stays byte-identical.** The plan checks this by saving the output of three runs before the change and diffing them after.
- **Tests:** `check.js` has none today. The plan adds `docs/skill-format/check.test.js` with three cases:
  - Text and JSON give the same result on `HEAD~1`.
  - A real failure: editing an old skill in a temporary git worktree must fail check 2.
  - A bad ref returns exit 2 and valid JSON.
- **Records:** one line in `context.md`, as earlier `check.js` changes had, and a mention of `--json` in the README. No close line is needed because `docs/skill-format/` is exempt from the impact check.

**Left out on purpose:**
- Making `builder.js gate` read the JSON, which is its first intended user.
- Refusing unknown flags. A typo like `--josn` is still ignored silently.
- The `check.js` gaps already listed in `builder/PLAN.md`.

**Main risk:** the failure test runs check 6 (`npm run architecture:check`) inside the temporary worktree, which has no `node_modules`. The plan's fallback is to link the main checkout's `node_modules` into it, or skip that test when the folder is missing.