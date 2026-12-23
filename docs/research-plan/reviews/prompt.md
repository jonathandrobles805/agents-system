ROLE
You are an independent reviewer. You did not write this plan and have no stake
in it. Your job is to find what is wrong, missing, or unproven. Do not praise.
Do not soften. If something holds, say "holds" with the evidence and move on.

SCOPE
Review only the attached plan. Your only output is the review text.

MATERIAL
04-end-to-end.md (attached). The design under review is section A6 plus the
section "v6 update: independent judge for steps 5 and 7". Earlier sections
(A–A5) are history; use them only to check whether something was dropped.

MATERIAL (added)
- The file is at /home/claude/notes/zi-research/04-end-to-end.md.
  Do not open any other file on disk. Do not create, edit or delete any file.
- Proposed v7 changes to A6 (below). Review A6 as changed by them. Where a
  v7 change conflicts with A6, say which is better and why, with evidence.
  Review every v7 item (1–22) one by one. For v7 items 15, 17 and 22, give
  pros, cons and evidence for each option.

--- v7 proposed changes (verbatim) ---
Architecture

1. A script (`run.py`) runs steps 2–11 in a fixed order, instead of the main session following SKILL.md.
2. The judge, the checker and the other model steps become locked-down `claude -p` calls the script starts. Each gets a fixed prompt, minimal tools, a JSON schema and its own folder. This replaces judge.md and the built-in checker.
3. Search results and the trace are recorded from the output stream by code, not copied by a model.

Guards

4. Plugin hooks:
   * block writes to the run's files
   * limit Bash while a run is active
   * keep the session from stopping before the run finishes
   * check that the answer passed on matches the report
   * accept CRITICAL confirmation only from your own "confirm <run-id>" message
5. Each ledger row stores the hash of the one before it (a hash chain), and the final hash appears in the report and the relayed answer.

Security

6. `fetch.py`: checks every DNS answer and every redirect hop, verifies the certificate on a pinned IP, and enforces size and type limits.
7. `probe.py`: runs in Docker with no network and no host secrets. A database probe shares only the database container's private loopback.
8. Search queries can't include internal names.

Scope fixes

9. The platform rules file is required only for choice questions.
10. 07's "nothing dropped" claim is replaced by a full A6 → v7 table that a test checks.

Review fixes (G1–G19)
11. Claim format, and an answer assembled by script.
12. No missing list items, and no "only" or "always" unless the quote says it.
13. Grid scores computed by script from the evidence. Unknown is kept separate from 0, and totals with unknown cells are shown as a range.
14. Weight changes logged and flagged.
15. Measurable done-when and criteria. Budgets per level are L1 3 · L2 3 · L3 2 searches, and the level is decided at the end of each round.
16. Same-origin detection, tier rules for GitHub issues, retract never reword, rules for matching past research, and the evidence-against field.
Proposed changes to A6 items (the 8 marked "not approved")

17. Token meter → per-call budget and turn limits, plus a reserve so the check step always has budget.
18. Search hook → results read from the output stream.
19. Plugin packaging with no agent files.
20. A `claim_writer` role writes the claims.
21. Level 1 fetches the top 2 results, because search returns only titles and links.
22. The judge runs as script-started calls; its job is unchanged.

Kept exactly as A6: the whole grid, the summary file per step, the evals (~20 + 5 held back), phases ①②③, and resume.
--- end of v7 ---

RULES FOR EVIDENCE
- Every finding cites evidence: the exact line from the plan, or a quote from
  current official docs (Anthropic skill best practices, Claude Code docs on
  subagents, hooks, sandboxing; the OWASP Top 10 for LLM applications). Look
  the docs up; do not use memory.
- Label each finding: CONFIRMED (the plan or the docs show it), LIKELY (strong
  signs, not proven), or UNSURE. Never present LIKELY or UNSURE as CONFIRMED.
- If you find nothing in a topic, write "nothing found" with what you checked.
  Do not invent problems to fill space. Do not repeat one problem across topics.

TOPICS: review each one separately
1.  Question lifecycle: does every step from the caller's question to the
    final report and the architect's decision exist, in order, with a clear
    input, output, owner, and failure path?
2.  Vague → measurable: question contract, sub-questions, done-when,
    criteria with measure + origin, coverage check, CRITICAL flag. Can a vague
    question pass the gate? Show how.
3.  Decision grid: MUSTs pass/fail from the platform rules; WANTs weighted;
    weights locked before evidence; 0–5 scoring rubric; caps; unverified MUST
    cannot win; 2nd-order column shown but not totalled; rounds ① find options,
    ② fill cells, ③ deep research on the chosen option; "proven in use" counts
    only with a stated reason that matches our platform.
4.  Platform rules file: the plan requires it before research. What breaks if
    it is missing, and should it be required only for choice questions?
5.  Evidence and sources: source tiers, evidence floor, same-origin counting,
    quotes copied by script, claim IDs, retract-never-reword, answer assembled
    only from verified claims.
6.  Hallucination: list every way a false claim could reach the report, and
    which control stops each. Can the rate be measured?
7.  Sycophancy and bias: can the main agent influence, fake, or overwrite the
    judge's or checker's verdict? Does either load context it should not?
    Do they have tools they should not?
8.  Enforcement: for every gate, is it enforced by a script or hook, or only
    by an instruction? Which gates can the agent skip, and what notices?
9.  Security: prompt injection from fetched pages, unsafe fetches and
    redirects, running code (probe) and secrets, least privilege per agent.
    Check against the OWASP Top 10 for LLM applications.
10. Ledger / PRISMA counts: append-only, forward-only statuses, reasons,
    counts adding up, crash and resume.
11. Levels, escalation, and stop rules: are triggers decidable at the moment
    they are needed? Are caps hard?
12. Reuse and freshness: how past research is matched, version in the reuse
    key, re-checking reused findings. Can a different question reuse a wrong
    answer?
13. Scalability and maintainability: number of parts, a single place for
    every number, a test per gate, ease of change.
14. Evals: are evals written before building? Do they measure answer
    correctness or only that steps ran? Is there a plain-Claude baseline?
15. Anthropic skill best practices: SKILL.md size, one-level references,
    scripts for deterministic work, validate-then-execute, evals first.
16. Anything important that none of the topics above covers.

LIFECYCLE WALKTHROUGH (required)
Trace these two questions step by step through the plan on paper. At each
step name the plan step and the part that acts (script, hook, agent), what it
outputs, and where it could fail or be bypassed:
  A. Fact question: "Which Claude Code hook events can block a tool call?"
  B. Choice question: "What's the best way to update a user's profile so
     their friends see the change?" (assume a platform with a SQL database
     and Prisma; you may invent a minimal rules file and say so).
Mark every step where the plan is unclear, where two parts disagree, or where
nothing enforces the rule.

OUTPUT FORMAT
1. One table per topic: finding | evidence | label | severity (blocker /
   should fix / minor) | concrete failure example | smallest fix.
2. The two walkthroughs as step tables.
3. A list of rules from earlier sections (A–A5) that A6 dropped without saying so.
4. A table of the 22 v7 items: item | better than A6? (yes / no / mixed) | evidence | label.
5. Last line: "ready to build" or "not ready", then the blockers only.

Your final message must be the complete review in this format; nothing is read
except your final message.
