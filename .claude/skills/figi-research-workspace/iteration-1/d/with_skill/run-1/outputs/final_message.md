The saved answer to "What does install.sh do with the folders in kit/skills, and which does it skip?" was out of date, because `install.sh` changed in commit 7f539c4 (a one-line comment was added above the skills loop). I had it re-checked against 7f539c4 and its answer hasn't changed. `install.sh` puts every folder under `kit/skills/` into `$CLAUDE_HOME/skills/<name>` and skips only `domains` and `workflows`. Four findings now cite lines one lower than before, with the same quotes. The file passed `check` and was registered at 7f539c4.

One thing to fix: the file's one open item (U1 below) is probably out of date. It says no skill folders were found under `kit/skills`. The re-check reported finding 22 folders there, all named `zi-*`, and none called `domains` or `workflows`. It left U1 word for word because a re-check only touches findings that cite changed lines. That count is the re-check's own report and no script has confirmed it. A fresh run of this question would turn it into a checked finding.

```
Research: demo
Reused: none · Re-verified: install-sh-folders-kit-skills-skip · New: none
Recovered: none
Registered: install-sh-folders-kit-skills-skip
Failed: none
Unknowns: install-sh-folders-kit-skills-skip U1: Which skill folders currently exist under kit/skills at this commit. A Glob for kit/skills/*/ found nothing in this checkout. Resolve by: list kit/skills in a full checkout of ff3d12a (e.g. `git ls-tree ff3d12a kit/skills/`).
Roadmap: researching
Next: /figi-plan demo
```