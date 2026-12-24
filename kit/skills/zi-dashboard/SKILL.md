---
name: zi-dashboard
description: "Starts the live dashboard for this project (or every project with --all): where each feature is, lane details, and hook events as they happen. Use to watch the kit work."
argument-hint: "[--all] [--port 8765]"
allowed-tools: Bash
disable-model-invocation: true
---

Start the dashboard server in the background and open it:
```
nohup node "$HOME/.claude/kit/dashboard/server.js" --repo . $ARGUMENTS > "$HOME/.claude/dashboard.log" 2>&1 &
sleep 1; tail -2 "$HOME/.claude/dashboard.log"
```
Tell the human the URL it prints: port 8765, or the next free one. The log is kept outside the project. For a static copy that CI can publish: `kit kit_status --repo . --out status.json` next to `index.html`.

The **Project** tab shows the project's own files: the map, the folders and the problems. Its data comes from `/zi-platform`, which keeps it outside the project, in `~/.claude/zi-platform/`. Without it the tab says what to run.

Everything on the page is read from files and git; nothing on it is an agent's claim, except the problems on the Project tab: an AI found those, a second one checked them, and each shows how sure it is.
