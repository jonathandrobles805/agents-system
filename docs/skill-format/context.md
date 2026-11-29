# Context

One line per step: date, skill, what we did, what's next.

- 2026-11-28 · setup · Added context, registry, future and checklist to docs/skill-format/ after merging main; next: zi-run.
- 2026-11-28 · setup · Corrected checklist.md: shape per skill type, full Anthropic list; next: zi-run.
- 2026-11-28 · zi-run · Started the loop: impact listed; next: agree the open points, then draft.
- 2026-11-28 · zi-run · Rewrote SKILL.md (draft + fixes, 191 lines); tests and a real run come at the end.
- 2026-11-28 · zi-run · Done: rewrote SKILL.md, took over zi-implement and zi-sync steps · affected: arch_manifest.js and dashboard/model.js (read the stage table), commands_and_pipeline.test.js and planted-faults/run.js (pin its text), settings.project.json (allow rules) · fixed: kept the stage table, kept agent order in it, dropped kit lane resume/stop · future: settings.project.json allow rules
- 2026-11-29 · setup · Added check.js (6 checks); check.sh now calls it. Open: zi-run --repo (from zi-implement); next: zi-start.
- 2026-11-29 · zi-start · Started the loop: impact listed; next: draft (absorbs zi-work and the work-type skills).
- 2026-11-29 · zi-start · Done: rewrote SKILL.md, took over zi-work routing and the work-type skills (type as argument, data in kit/workflows/*.json) · affected: kit/architecture.json (regenerated: now runs validate_docs) · fixed: next-step must answer the stage after start, not always research; agree capped at 3 rounds · future: none
- 2026-11-29 · setup · check.js: --repo is optional in the commands check; lane.js resolves a lane worktree to the main checkout (mainCheckout). zi-run needs no change.
- 2026-11-29 · zi-start · Started again: kit lane profiles is not in the settings' allow rules (test 115); next: name kit/workflows/ instead.
- 2026-11-29 · zi-start · Done: work types named from kit/workflows/, not kit lane profiles · affected: none · fixed: commands_and_pipeline.test.js 115 (a command the settings do not allow) · future: none
- 2026-11-29 · setup · New checklist.md from the owner's brief ((auto)/(review), Not for, scoped Bash, evals, security; allowed-tools corrected: it grants, it does not ban). check.js enforces the (auto) items; a closed skill not changed lists them as TODO. Pending: registry 5 fields (gen_registry).
- 2026-11-29 · zi-start · Started again: the new checklist's to-dos and the owner's review; next: draft.
- 2026-11-29 · zi-start · Done: Not for, Bash scoped to its commands (merge stays an ask), Requires line, Workflow, every value shown before the yes, refused type keep-or-drop, git failure paths, Domain asked as free text, evals (5 cases) · affected: kit/architecture.json (regenerated) · fixed: partial approval, values with no source, contradicting steps, time-sensitive list · future: domain skills
- 2026-11-29 · setup · checklist.md: banned words (auto) apart from one word per concept (review); frontmatter description and allowed-tools exempt from the line limit; no Bash(kit *) and no ask command in allowed-tools. check.js checks both.
- 2026-11-29 · zi-run · Started again: the new checklist's to-dos and the /tmp body-file gap; next: draft.
- 2026-11-29 · zi-run · Done: Not for, Bash scoped to the commands it runs (merge, signoff, resolve, resume-all stay asks), Requires line, exact git commands for the spec commit, PR body --body "Spec: docs/specs/<slug>.md", evals (5 cases) · affected: kit/architecture.json (regenerated) · fixed: --body-file /tmp file nothing could write · future: none
- 2026-11-29 · setup · check.js: every backticked command must be covered by allowed-tools (ask and deny aside, 'never' mentions aside); check 6 now runs only architecture:check, the code tests run once at the end. checklist.md: the ask claim is not stated in the docs.
