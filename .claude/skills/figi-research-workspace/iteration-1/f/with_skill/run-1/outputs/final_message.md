The research file was written and passed `check`. It wasn't registered because the only file it cites, `docs/skill-format/check.js`, has uncommitted changes: `git status --porcelain` printed ` M docs/skill-format/check.js`. Without a commit that matches the cited lines, there's nothing to tell later when the answer goes stale. Commit or stash that change, then run the command again. The file `research/docs-skill-format-check-js-decide.md` is still on disk, so the next run will pick it up without spawning a new researcher.

This was a topic run, so the roadmap step was skipped.

```
Research: uncommitted-check
Reused: none · Re-verified: none · New: docs-skill-format-check-js-decide
Recovered: none
Registered: none
Failed: docs-skill-format-check-js-decide: cites uncommitted changes
Unknowns: docs-skill-format-check-js-decide U1: The cited lines come from the working tree, where git status shows docs/skill-format/check.js as modified, so they may differ from commit ff3d12a. Resolve by: run git diff ff3d12a -- docs/skill-format/check.js and compare lines 146-166.; docs-skill-format-check-js-decide U2: Whether the uncommitted change to docs/skill-format/check.js touches the command-check lines (146-166). Resolve by: run git diff ff3d12a -- docs/skill-format/check.js.
Roadmap: skipped: topic
Next: fix Failed first: /figi-research uncommitted-check; 'How does docs/skill-format/check.js decide which backticked commands in a skill must be granted in allowed-tools?'
```