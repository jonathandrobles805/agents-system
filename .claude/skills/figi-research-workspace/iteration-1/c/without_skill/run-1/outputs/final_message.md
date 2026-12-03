`install.sh` installs every top-level folder in `kit/skills/` into `~/.claude/skills/<name>`, except two: `domains` and `workflows`. I couldn't run the installer to confirm this; both attempts to run it into a throwaway `/tmp` folder were blocked waiting for approval. So this comes from reading the script.

There is no `figi-research` skill in this session, so I answered by reading the code directly.

**What it does with each folder** (`install.sh:43-48`)
- It loops over `kit/skills/*/`. Because of the trailing slash, only folders match, not loose files. `nullglob` is set (`install.sh:8`), so an empty `kit/skills` installs nothing and doesn't fail.
- Each folder is placed by `place()` (`install.sh:28-38`):
  - **By default** it creates a symlink with `ln -sfn`. If the target already exists and isn't a symlink, the whole install stops with "refusing to replace non-symlink … (remove it or use --copy)".
  - **With `--copy`** it deletes the target with `rm -rf` and then copies the folder in with `cp -R`.

**What it skips**
- Only the folders named `domains` and `workflows` (`install.sh:46`). A comment says they're reserved for domain and workflow skills, which `/kit-setup` copies into individual projects rather than installing once per machine.
- Neither folder exists right now. `kit/skills/` has 22 `zi-*` folders, so all 22 would be installed.
- The `skills:` count printed at the end applies the same skip rule (`install.sh:103`).

To confirm it for real, run:
`CLAUDE_HOME=/tmp/x/home KIT_BIN_DIR=/tmp/x/bin ./install.sh` and then `ls -l /tmp/x/home/skills`

`specs/demo.md` already has these same findings as an uncommitted change from an earlier run, and they match what I read. I didn't edit it.