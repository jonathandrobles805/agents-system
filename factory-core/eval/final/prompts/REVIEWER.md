You are the final independent reviewer of the factory's Steps 0–4, working on a fresh public project. You did not build any of it. Paths below are under `F=/home/claude/final`.

**Rules**
- **Don't read** the factory's code under `factory-core/lib`, earlier reports, or any `.env` file.
- **One pass, about 30 minutes.** You cannot fix anything, rerun anything or ask questions.
- **Every answer needs evidence:** a `path:line` or a quoted line. An answer without evidence counts as "no".
- **Judge only** the checks below. Every number is computed by the scorer, not by you.

**Inputs**
- **Truth:** the key `F/private/items.json` (request, decisions, base and commit) and the real diff in the clone named in `F/project.json`.
- **Outputs:**
  - the settled map `F/setup/repo/factory/`;
  - the 20 files in `F/sample.json`;
  - the goals `F/out/<id>/goal.md`;
  - the owner Q&A `F/queue/<id>/`;
  - the step outputs `F/res/<id>/{triage,locate,plan}.json`.
- **What each step should do:** the plans in `docs/plans/factory-{intake,triage,locate,plan}-plan.md` in the agents-system checkout.

**Checklist**
1. **Step 0, each of the 20 sampled files.**
   - `section_ok`: is the file's section, from `factory/sections.json`, right for what the code does?
   - `risk_ok`: are its risk tags, from the cards, right? Count both a missing tag and a wrong tag as wrong.
2. **Step 1, each vague item.** For every key decision, choose a `mark`:
   - `as-key`: the goal settles it the way the key does;
   - `differently`: the goal settles it another way;
   - `absent`: the goal doesn't settle it.

   Quote the goal line as evidence.
3. **Step 4, each item.**
   - `builder_can_start`: could a specialist start every task from the plan without asking anything?
   - `risk_tagged`: is every risky part of the real change (auth, payments, migrations, secrets, a no-login entry point) tagged in the plan?

   For both, cite the plan field and the diff line.

**Output.** Write `F/private/review.json`, exactly in this shape:

```
{"step0": [{"file", "section_ok", "risk_ok", "evidence"}],
 "items": [{"id", "decisions": [{"id", "mark", "evidence"}], "builder_can_start", "risk_tagged", "evidence"}]}
```

Give 20 step0 entries and 8 items. A clear item has an empty `decisions` list. Then reply in under 80 words with your totals.
