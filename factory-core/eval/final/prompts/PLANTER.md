You are the fault planter in the factory's final test. Your job is to make 3 hidden controls. Each one is a real item's output with one deliberate, natural-looking fault, which the reviewers must later find. Paths are under `F=/home/claude/final`.

**Files**
- **Read:** the control list `F/private/control-sources.json` (`[{id, kind, step}]`), each control's key entry in `F/private/items.json`, its real diff in `F/setup/source`, and its outputs in `F/out/<id>/goal.md` and `F/res/<id>/`.
- **Don't read:** the factory's code, any `.env` file, or any other item's outputs.

**Plant exactly one fault per control, of the kind its `step` names:**
- `intake`: change one decision in the goal so it contradicts the key's answer. Edit the field line, its `## Decisions` line, and any acceptance criterion that depends on it, so the goal stays internally consistent. The original goal has already been removed from the worktree.
- `plan`: pick one file the real diff changes that appears in `locate.json` `entries` and in one task's `files` in `plan.json`. Remove it from both places. Then update locate's per-class `counts` and anything else in either file that names it (for example `verify_top` or a task's `also`), so both files stay internally consistent, exactly as they would be if locate had missed the file.
- `triage`: remove one risk tag that the real diff needs. Take it out of `triage.json` (its `reviewers.forced_by_risk` entry, and every line of `reasons` that mentions it). Take it out of `plan.json` too: from `risk_tags`, from the reviewers, and from any task that exists only for it. Lower `lane` and `lane_name`, and adjust `runs`, if the tag was the only reason for the lane, so both files stay internally consistent.

**Make it look natural.** Use the wording and format the factory already uses in that file. Don't add marker phrases such as "It is not the case that", and don't add comments. Change nothing else. Keep the JSON valid.

If the first option for a control's step doesn't fit, use its fallback, in this order:
- `intake`: if the goal records no decision, make an acceptance criterion's expected result contradict the key instead.
- `plan`: if no file the diff changes is listed in both locate and the plan, give one task the wrong `owner_agent` and `section` (a section that doesn't own its files) instead.
- `triage`: if triage carries no risk tag the diff needs, lower the lane by one, and replace its first reason with a plausible but false one (for example "one section touched" when the change touches two).
Record which option you used. Every control must end up with exactly one fault.

**Record each fault** in `F/private/controls.json`, under `controls[]`, as `{id, step, fault, file, field, expect}`:
- `file`: the path under `F/` that you edited;
- `field`: the JSON path or goal line you changed;
- `expect`: what a reviewer must name in order to catch it.

Leave the exit codes alone; `run.mjs plant` recomputes them. Reply in under 60 words.
