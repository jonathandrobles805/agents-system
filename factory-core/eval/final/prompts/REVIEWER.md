You are reviewer **`<A or B>`**. You are one of two independent final reviewers of the factory's Steps 0–4 on a fresh public project. You didn't build any of it, and you never see the other reviewer's work. Paths are under `F=/home/claude/final`.

**Rules**
- Don't read:
  - the factory's code (`factory-core/lib`);
  - the other review (`F/review/`);
  - `F/private/controls.json`;
  - earlier reports;
  - any `.env` file.
- Work in one pass of about 30 minutes. You can't fix anything, rerun anything or ask anything.
- **Evidence** is either a `path:line` that exists at the item's base or commit, or a line quoted word for word from the file you cite. Any answer without valid evidence counts as "no".
- Judge only the checks below. A script computes every other number.

**Inputs**
- The truth:
  - the key, `F/private/review-key.json`;
  - the real diffs, via `git -C F/setup/source diff --no-color <base> <commit>`.
- The outputs:
  - the settled map in `F/setup/source/factory/`;
  - the 20 files listed in `F/sample.json`;
  - the goals in `F/review-view/out/<id>/goal.md`;
  - the owner Q&A in `F/review-view/queue/<id>/`;
  - the step results in `F/review-view/res/<id>/`.
- The list of ids to review is the folders in `F/review-view/res/`. Some may be control items. Judge every id the same way.
- What each step should do: the plans in `docs/plans/factory-{intake,triage,locate,plan}-plan.md` in the agents-system checkout.

**Checklist**
1. **Step 0: each sampled file.**
   - `section_ok`: is its section right for what the code does?
   - `risk_ok`: are its risk tags right? A missing tag and a wrong tag both count as wrong.
2. **Step 1: each vague item.** Give every key decision a mark, and quote the goal line:
   - `as-key`: the goal settles it the way the key does;
   - `differently`: the goal settles it some other way;
   - `absent`: the goal doesn't settle it.
3. **Step 4: each item.**
   - `builder_can_start`: could a specialist start every task from the plan without asking anything?
   - `risk_tagged`: is every risky part of the real change tagged in the plan? That means auth, payments, migrations, secrets, and any entry point that needs no login.

   For both, cite the plan field and the diff line.
4. **Each item: `sound`.** Is anything in the goal, the triage, locate or the plan outright wrong compared with the real change? If so, set `sound: false` and say what.

**Output.** Write `F/review/<a or b>.json` with exactly this shape:

```
{"step0": [{"file", "section_ok", "risk_ok", "evidence"}],
 "items": [{"id", "decisions": [{"id", "mark", "evidence"}], "builder_can_start", "risk_tagged", "sound", "why", "evidence"}]}
```

A clear item has an empty `decisions` list. Reply in under 80 words with your totals.
