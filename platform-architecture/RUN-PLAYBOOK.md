# Run Playbook — lessons from the flaskbb scored run (Dec 18–20, 2026)

Read this before ANY scored run. These lessons cost real hours to learn. Do not relearn them.

## Hard rules — mistakes that must never repeat

1. **Record verdicts BEFORE correcting claims.** `verify_claims.js record` stamps the verdict with the claim's hash at record time. If you correct first, the verdict is stamped onto wording the verifier never saw — integrity hole + prepare/status deadlock. Order: record → correct → re-prepare → re-verify. No exceptions.
2. **Never read a verifier's answer file before its completion notification.** Files are written incrementally; a mid-write read forced a re-recording once (rb-07). Wait for the notification, always.
3. **Never pass hand-built packets with empty answers context.** Owner evidence shows "[missing]" and verdicts judge defective packets — those verdicts must be excluded and the work redone. Use `verify_claims.js prepare` output or replicate it byte-identically via the script's own `collectClaims`.
4. **Never double-verify overlapping batches.** Before launching a wave, check exactly which claims are already in flight; duplicate recordings corrupt verdict ordering. When a batch is regenerated between staging and reading, the stale copy is invalid.
5. **Correct in the real source file.** Behaviour claims live in `architecture/data/areas/AREA-*.json` — today.json is a copy. Correcting only the copy is silently overwritten on re-render.

## Infrastructure lessons

6. **Foreground lanes survive; long background agents die.** 4+ background agents died to connection errors, each burning hours. Critical path (hunters, audit lanes) goes foreground or in short-lived background batches. The foreground round-2 hunter finished in ~30 min vs 4.5 h background death.
7. **Background agents cannot WebFetch** — permission auto-denied. All web verification (reference/research claims) goes to foreground agents.
8. **Background agents may be unable to write output files** — require them to include full JSON verbatim in their final reply as fallback. Parent writes the file.
9. **Rate limits kill parallel waves.** Stagger launches; when a lane dies, relaunch singly. Never assume a dead agent's partial file is usable without validation.
10. **/tmp is wiped on macOS restart.** Backup to ~/Documents/zi-scored-run-backup before any long wait, after every major milestone. rsync -a is enough.
11. **Machine sleep is the single biggest wall-clock cost.** The machine running the session must not sleep during a run — arrange this with the owner up front.

## Verification-loop lessons

12. **Grind everything, not just problems.** THE lesson of the flaskbb run: claims ground through 2–5 dispute rounds passed the audit 100%; claims verified once failed at ~73%. Uniform grinding is fix #1 for the next run.
13. **Every persistent dispute is an enumeration/scope overstatement** — never a fabrication. Correction pattern: find the exact scope word ("only", "every", "never", "no other"), narrow it to what the evidence proves. Do not guess — verify with your own eyes first.
14. **Citation-only partials are cheap** — the record mechanism auto-fixes them. But never cite `.env` files (even `.env.example`) — check_proof rejects them; cite the consuming code instead.
15. **Simplify claims rather than enumerate.** Enumerations invite endless disputes. "No X exists" claims need proof-of-absence and usually lose — prefer positive statements.
16. **Fresh verifiers are not interchangeable rubber stamps** — they find new legitimate angles for several rounds. Budget for 2–4 rounds on contested claims, or simplify the claim.

## Audit lessons

17. **Lane decomposition works**: 4 problem lanes + web/non-web random split + topics/miss-hunt, all blind, operator consolidation. Auditors re-found the same severe bugs independently — that cross-confirmation is valuable evidence; preserve it in the report.
18. **Miss de-duplication is mandatory**: lanes can't see each other or the full record — most reported "misses" are covered problems. Dedup against the problem list before rating.
19. **The auditor's deciding_line is the report's backbone** — every verdict must carry file:line so anyone can re-judge without trusting the chain.

## Cost discipline for the next run

20. Target wall time: single-digit hours, not days. Levers: machine awake, parallel lanes, no operator errors, no re-verification loops caused by ordering mistakes, smaller batches.
21. Log every agent invocation — the verifier-call count is a required report metric vs the Umami baseline (46 calls).
22. Note the clock: run start/end, sleep windows — the report needs honest time accounting.

## Scoring integrity

23. Criteria are pre-registered in SCORED-RUN.md — never adjust them mid-run or post-hoc. 94.9% is a fail, never rounded.
24. Bugs found mid-run are documented, never fixed mid-run (freeze rule) — fix them after scoring, then re-freeze for the next run.
25. The audit sample is drawn by script with a documented fixed seed — no human choice in what gets re-checked.
26. Every adaptation from the ideal protocol gets disclosed in the report — the report is only credible if the deviations are visible.

---

## Post-run updates (after the fix phase, commits 4643adc..0358035)

27. Several rules above are now enforced by the tool itself, not by operator discipline: record() refuses verdicts without the packet-hash echo and re-queues corrected-then-recorded claims automatically (rule 6 is still good practice, but the tool now survives either order). gaps.js list/status cannot deadlock anymore. Env templates are quotable. The m=0 estimate sentence carries its own fragility caveat.
28. Claims now close only after TWO independent supported verdicts (pass-A and pass-B batches, always separate Verifiers). Verification cost roughly doubles versus the flaskbb run — budget verifier calls accordingly, and do not shortcut pass-B; it is the mechanism the audit proved necessary.
29. Data claims go to the Verifier as well as the script gate: the script checks fields exist, the Verifier judges the framing. Expect data packets in batches where there were none before.
