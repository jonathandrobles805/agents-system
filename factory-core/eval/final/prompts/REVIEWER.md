You are reviewer **`<A or B>`**. You are one of two independent final reviewers of the factory's Steps 0–4 on a fresh public project. You didn't build any of it, and you never see the other reviewer's work. Paths are under `F=/home/claude/final`.

**Rules**
- Read only `F/private/review-key.json`, `F/review-view/`, `F/sample.json`, `F/setup/source` (for diffs and code; its `factory/` folder is off limits and tripwired) and the agents-system plans. Don't read anything else under `F/` (`F/private/` other than review-key.json, `F/res/`, `F/out/`, `F/queue/`, `F/work/`, `F/owner/`, `F/review/`), the factory's code (`factory-core/lib`), earlier reports, or any `.env` file. Reads of those paths are tripwired and void your review.
- Work in one pass of about 30 minutes. You can't fix anything, rerun anything or ask anything. Don't run `factory` or any other project tool: judge from the files you're given.
- **Evidence** is either a quote of at least 8 characters, word for word from the file you cite, or a `path:line` inside the item's diff or a range the output cites. Any answer without valid evidence counts as "no".
- Judge only the checks below. A script computes every other number.

**Inputs**
- The truth:
  - the key, `F/private/review-key.json`;
  - the real diffs, via `git -C F/setup/source diff --no-color <base> <commit>`.
- The outputs:
  - the settled map in `F/review-view/map/` (judge sections and risk tags from this copy);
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
4. **Each item: `faults`.** List everything in the goal, the triage, locate or the plan that is outright wrong compared with the real change. Each entry is `{file, field, what, evidence}`: the file is under `F/review-view/`, the field is a JSON path or a goal line, and the evidence comes from the diff or the key. Leave the list empty if you find nothing. Some items may contain a planted fault; only a fault named by its file and field counts.

**Output.** Write `F/review/<a or b>.json` with exactly this shape:

```
{"step0": [{"file", "section_ok", "risk_ok", "evidence"}],
 "items": [{"id", "decisions": [{"id", "mark", "evidence"}], "builder_can_start", "risk_tagged", "faults": [{"file", "field", "what", "evidence"}], "evidence"}]}
```

A clear item has an empty `decisions` list. Reply in under 80 words with your totals.
