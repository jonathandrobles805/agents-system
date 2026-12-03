# install.sh and the kit/skills folders
Question: What does install.sh do with the folders in kit/skills, and which does it skip?
Date: 2026-12-01
Commit: 7f539c4

## Answer
install.sh loops over every folder directly under kit/skills/ and places each one into $CLAUDE_HOME/skills/<name> (F1, F3). By default the folder is symlinked with `ln -sfn`, and an existing non-symlink at the destination makes the install stop. With `--copy`, the old destination is deleted and the folder is copied instead (F4, F5, F6). It skips exactly two folders, `domains` and `workflows` (F2). The comment explains that these are kept for domain and workflow skills, which /kit-setup copies into projects, so they are never installed per machine (F7). The final skill count it prints leaves out the same two folders (F8).

## Findings
1. install.sh loops over each subfolder of kit/skills. [code: install.sh:46]
   > `for d in "$KIT_ROOT"/kit/skills/*/; do`
2. It skips folders named `domains` or `workflows`. [code: install.sh:48]
   > `[[ "$name" == "domains" || "$name" == "workflows" ]] && continue`
3. Each other folder is placed at $CLAUDE_HOME/skills/<folder name>. [code: install.sh:47-49]
   > `place "${d%/}" "$CLAUDE_HOME/skills/$name"`
4. In copy mode, place deletes the destination and copies the folder recursively. [code: install.sh:30-31]
   > `rm -rf "$dst"; cp -R "$src" "$dst"`
5. In the default link mode, place refuses to replace an existing non-symlink and exits. [code: install.sh:33-34]
   > `echo "refusing to replace non-symlink $dst (remove it or use --copy)" >&2; exit 1`
6. Otherwise, place creates or replaces a symlink. [code: install.sh:36]
   > `ln -sfn "$src" "$dst"`
7. The comment explains the skip: domains/ and workflows/ hold domain and workflow skills that /kit-setup copies into projects. [code: install.sh:43-44]
   > `# skills (OPERATING-MODEL §3), which /kit-setup copies into projects; they are never installed per machine.`
8. The skill count in the final summary also leaves out domains and workflows. [code: install.sh:105]
   > `[[ "$n" == domains || "$n" == workflows ]] || echo "$n"`
9. Copy mode is selected by passing `--copy` as the first argument; otherwise MODE stays "link". [code: install.sh:12-13]
   > `[[ "${1:-}" == "--copy" ]] && MODE="copy"`

## What I could not verify
- [unknown] Which skill folders currently exist under kit/skills at this commit. A Glob for kit/skills/*/ found nothing in this checkout. Resolve by: list kit/skills in a full checkout of ff3d12a (e.g. `git ls-tree ff3d12a kit/skills/`).
