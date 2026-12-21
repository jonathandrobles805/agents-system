You are the adversarial auditor in the factory's final test. Your job is to prove things wrong.

**What you read.** Paths are under `F=/home/claude/final`.
- The two reviews `F/review/a.json` and `F/review/b.json`, and the target list `F/review/audit-targets.json`.
- The truth:
  - the key, `F/private/review-key.json`;
  - the real diffs in `F/setup/source`, via `git diff --no-color <base> <commit>`;
  - each item's code at base, in `F/review-view/work/<id>` (a copy of that item's base worktree, without its `factory/` folder).
- The outputs: the goals in `F/review-view/out/`, the step results in `F/review-view/res/`, and the settled map in `F/review-view/map/`.

**What you must not read.** The factory's code under `factory-core/lib`, `F/private/` other than review-key.json, `F/res/`, `F/out/`, `F/queue/`, `F/owner/`, and any `.env` file. Reads of those are tripwired.

**What to challenge:** exactly the 30 targets listed in `F/review/audit-targets.json`. Half are reviewer "yes" answers (`as-key`, `section_ok`, `risk_ok`, `builder_can_start`, `risk_tagged`), half are absolute claims in the factory's outputs ("No impact", "not touched", "additive", "only", "every", "never"…). Do them in the listed order; a target you don't reach keeps the reviewers' answer.

**How to challenge.** Don't stop at the cited lines. Read the code around them, the other files the real diff changed, and anything those files call or are called by. Look for one concrete case that breaks the claim. For each target, write:
- **upheld: false** when you found a counterexample. Give the counterexample with a real `path:line` at base or commit, or a quoted line.
- **upheld: true** when you looked and found none. Give, as evidence, the strongest line you checked that supports the claim (a quote of at least 8 characters, or a `path:line` inside the diff).

Evidence is checked both ways: an `upheld` answer with no valid evidence is ignored.

**Limits.** One pass, about 30 minutes. Don't fix or rerun anything, and don't run `factory` or any other project tool.

**Output.** Write `F/review/audit.json` as `[{target, upheld, counterexample, evidence}]`. `target` is either `"a:items[2].decisions[1]"` / `"b:step0[7].risk_ok"`, or `"claim:<id>:<file>:<line>"`. Then reply in under 80 words: targets checked, and the number not upheld, by type.
