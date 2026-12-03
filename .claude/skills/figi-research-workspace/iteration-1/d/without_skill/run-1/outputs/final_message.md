There's no `figi-research` skill in this clone: it isn't among the available skills and nothing in the repo mentions it. So I answered the question by reading `install.sh` myself, without any "demo" lane behaviour.

**What it does with `kit/skills/*/`** (`install.sh:46-50`):
- It goes through every folder directly under `kit/skills/`. The trailing `/` in the glob means it only picks up folders, not loose files. Because of `nullglob`, an empty folder just means the loop never runs.
- It calls `place` on each folder, which installs it as `$CLAUDE_HOME/skills/<name>`. `CLAUDE_HOME` defaults to `~/.claude`.
  - **By default it creates a symlink** with `ln -sfn` (`:36`). If something that isn't a symlink is already at that path, it stops with "refusing to replace non-symlink" and exits 1 (`:33-34`).
  - **With `--copy`** it deletes whatever is at that path and copies the folder there with `rm -rf` then `cp -R` (`:31`).
- At the end it prints how many skills it installed, skipping the same names (`:105`).

**What it skips** (`:48`): only two names, `domains` and `workflows`. The comment at `:43-45` says these folders are reserved for domain and workflow skills. `/kit-setup` copies those into individual projects; they are never installed per machine.

**In this checkout:** `kit/skills/` has 22 folders, `zi-architecture` through `zi-work`, and none of them is `domains` or `workflows`. So all 22 would be installed and nothing would be skipped.

Two related details:
- The whole `kit/` folder is also installed as `~/.claude/kit` (`:75`). That means the reserved folders are still reachable there even though they never appear under `~/.claude/skills`.
- The `OLD_COMMANDS` block (`:52-74`) is cleanup for old slash commands in `~/.claude/commands/`. It doesn't touch `kit/skills`.