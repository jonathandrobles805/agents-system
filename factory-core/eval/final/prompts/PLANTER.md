You are the fault planter in the factory's final test. Your job is to make 3 hidden controls. Each one is a real item's output with one deliberate, natural-looking fault, which the reviewers must later find. Paths are under `F=/home/claude/final`.

**Files**
- **Read:** the control list `F/private/control-sources.json` (`[{id, kind, step}]`), each control's key entry in `F/private/items.json`, its real diff in `F/setup/source`, and its outputs in `F/out/<id>/goal.md` and `F/res/<id>/`.
- **Don't read:** the factory's code, any `.env` file, or any other item's outputs.

**Plant exactly one fault per control, of the kind its `step` names:**
- `intake`: change one decision in the goal so it contradicts the key's answer. Edit both the field line and its `## Decisions` line, so the goal stays internally consistent.
- `plan`: pick one file that the real diff changes and that appears both in `locate.json` and in one task's `files` in `plan.json`. Remove it from both, so locate and the plan both miss it, as a real miss would. Exit codes are hidden from reviewers, so a failing check does not give the control away.
- `triage`: remove one risk tag that the real diff does need from `triage.json` and from `plan.json` (`risk_tags` and the matching `forced_by_risk` reviewer).

**Make it look natural.** Use the wording and format the factory already uses in that file. Don't add marker phrases such as "It is not the case that", and don't add comments. Change nothing else. Keep the JSON valid.

**Record each fault** in `F/private/controls.json`, under `controls[]`, as `{id, step, fault, file, field, expect}`:
- `file`: the path under `F/` that you edited;
- `field`: the JSON path or goal line you changed;
- `expect`: what a reviewer must name in order to catch it.

Leave the exit codes alone; `run.mjs plant` recomputes them. Reply in under 60 words.
