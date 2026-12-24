---
name: skill-standard
description: The rule book for building skills, in 10 pages, plus 3 for hard skills. Use every time the user asks to plan, create, build, change, split, test or fix a skill, before writing any file.
hooks:
  PreToolUse:
    - matcher: "Write|Edit|NotebookEdit|Bash"
      hooks:
        - type: command
          command: 'python3 "${CLAUDE_PROJECT_DIR}/.claude/skills/skill-standard/check_skill.py" --hook'
          timeout: 120
  Stop:
    - hooks:
        - type: command
          command: 'python3 "${CLAUDE_PROJECT_DIR}/.claude/skills/skill-standard/check_skill.py" --hook'
          timeout: 300
---
# Goal
A user's idea → a tested skill with the same files, sections and checks every time

# Steps
Open one page at a time and finish it before opening the next. See the [diagram](DIAGRAM.md).

If the user says "Continue <skill-name>", read `plans/<skill-name>/PROGRESS.md` first and do only what is under Next.

| When | Page | You build |
|---|---|---|
| Once | [1. Goal](pages/01-goal.md) | The user's own words |
| Hard only | [Research](pages/hard-1-research.md) | Facts with sources |
| Hard only | [Architecture](pages/hard-2-architecture.md) | 1 diagram per phase |
| Once | [2. Plan](pages/02-plan.md) | `SPEC.md` and `NOTES.md` |
| Once | [3. Part cards](pages/03-parts.md) | The parts |
| Hard only | [Plan check](pages/hard-3-plan-check.md) | Another AI's verdict |
| Once | | **Stop for approval** |
| Each part | [4. Evals](pages/04-evals.md) | 3 evals |
| Each part | [5. Scripts](pages/05-scripts.md) | A script, if needed |
| Each part | [6. Script tests](pages/06-script-tests.md) | 3 tests per script |
| Each part | [7. SKILL.md](pages/07-skill-md.md) | The skill itself |
| Each part | [8. Extra files](pages/08-extra-files.md) | Hooks and references, if needed |
| Each part | [9. Check the part](pages/09-check-part.md) | Proof, then **stop for "next"** |
| Once, and after every change | [10. Check the whole skill](pages/10-check-skill.md) | Final proof |

What the checker tests: [checker](pages/checker.md)

# Must do
- Keep every file short. Each line must earn its place
- For a hard skill, do one step per chat and update `PROGRESS.md` before you stop
- Tell the user which page you are on
- Build in `skill-drafts/<skill-name>/` of this project, because the hook only checks skills there. Never write in `.claude/`: the user installs the finished skill
- Create and change skill files with Write and Edit, not terminal commands
- Show real output as proof
- After any later change, repeat page 9 for that part, then page 10

# Must never
- Skip a page without writing "not needed, because [reason]"
- Build a part before its evals exist
- Change the user's idea. Put suggestions in `NOTES.md`
- Change an eval, the checker or the hook just to get a PASS
- Say something passed when it did not run

# Tools
- `check_skill.py <folder>`: checks the parts built so far
- `check_skill.py --final <folder>`: checks that the whole skill is finished
- Fresh agents: planner (page 2), eval writer (page 4), reviewer (page 9). If you can't start agents, tell the user and do the page yourself.

# Example
The finished examples on the pages build one small skill, `sales-totals`, from start to end. Page 8 shows a separate hook.

# Final check
- [ ] `--final` says PASS and FINISHED
- [ ] The user approved the plan, every part and the finished skill
