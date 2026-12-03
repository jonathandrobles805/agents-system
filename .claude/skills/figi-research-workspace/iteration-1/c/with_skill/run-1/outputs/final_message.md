This question was already answered and indexed at the current commit, ff3d12a. `install.sh` hasn't changed since, so I reused that answer without starting a new worker, and its file passed the check again.

**What `research/install-sh-folders-kit-skills-skip.md` says:**
- **What it does with each folder:** `install.sh` goes through every folder directly under `kit/skills/` and puts each one at `$CLAUDE_HOME/skills/<name>` (`install.sh:45-48`).
  - **By default** it creates a symlink with `ln -sfn` (`install.sh:36`). If something that isn't a symlink is already at that spot, it stops with "refusing to replace non-symlink" (`install.sh:33-34`).
  - **With `--copy` as the first argument**, it deletes whatever is at the destination and copies the folder over (`install.sh:12-13`, `30-31`).
- **What it skips:** exactly two folders, `domains` and `workflows` (`install.sh:47`). A comment in the script explains that these hold skills that `/kit-setup` copies into individual projects, so they are never installed for the whole machine (`install.sh:43-44`). The skill count printed at the end also leaves these two out (`install.sh:104`).

One thing is still open: the research couldn't see which skill folders actually exist under `kit/skills` at this commit.

The `demo` row already had the lane keyword, so I didn't change the index. The roadmap already showed the lane as `researching`.

```
Research: demo
Reused: install-sh-folders-kit-skills-skip · Re-verified: none · New: none
Recovered: none
Registered: none
Failed: none
Unknowns: install-sh-folders-kit-skills-skip U1: Which skill folders currently exist under kit/skills at this commit. A Glob for kit/skills/*/ found nothing in this checkout. Resolve by: list kit/skills in a full checkout of ff3d12a (e.g. `git ls-tree ff3d12a kit/skills/`).
Roadmap: researching
Next: /figi-plan demo
```