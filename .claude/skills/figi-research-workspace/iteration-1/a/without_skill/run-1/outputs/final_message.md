There's no `figi-research` skill in this clone; this is the without-skill copy. So I answered the demo lane's two open questions myself by reading the code, and wrote the findings into `specs/demo.md`. Each finding cites the lines it comes from. I haven't committed anything.

**Q1: Which backticked commands in a skill does `docs/skill-format/check.js` require in allowed-tools?**
- **Where it looks:** only the body of each `SKILL.md`, and only for skills that changed in the diff or are already marked closed in `docs/skill-format/context.md`.
- **What counts as a command:** backticked text starting with `kit `, `git `, `gh `, `cd ` or `bash `, or with `"${CLAUDE_SKILL_DIR}/` (`check.js:163`).
- **Exceptions:** a command right after the word "never" is skipped, because it's forbidden rather than run. A span joined with `&&` is split and each part checked on its own (`check.js:162-164`).
- **What covers a command:** either an `ask` or `deny` rule in `kit/hooks/settings.project.json`, or a `Bash(...)` entry in the skill's own `allowed-tools`. A pattern ending in ` *` matches that prefix, and anything else must match exactly (`check.js:155-166`).
- **What happens if it isn't covered:** a skill that changed in this diff fails the check; a skill closed earlier only gets a `TODO` line.

**Q2: What does `install.sh` do with the folders in `kit/skills`, and which does it skip?**
- **What it does:** it puts every top-level folder in `kit/skills` into `~/.claude/skills/<name>`. By default that's a symlink; with `--copy` it deletes the old copy and copies fresh (`install.sh:43-48`).
- **What it skips:** only folders named `domains` and `workflows`. Neither exists right now, so all 22 `zi-*` folders get installed, including the old ones that `check.js` treats as absorbed into other skills.
- **When it stops:** in symlink mode, the whole install stops with an error if something that isn't a symlink is already at the destination (`install.sh:33-35`).

I wasn't approved to run `install.sh` against a temporary home folder, so the installer findings come from reading the code, not from a run. The spec lists that as the one open item, with the command that would confirm it.