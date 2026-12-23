# 08 · Handoff: the research skill, from the start to what we build next

Written 2026-12-13. This is the full context for a new Claude, so you can build the files one at a time,
connect them, then review them one by one.

**Read this first:**
- The design lives in **04-end-to-end.md**, section **A6**, plus its section "v6 update: independent judge".
- This file adds the changes agreed after 4 independent reviews (**v7**, §5). They are **not yet written into 04**.
- **07-build-spec-v6.md is out of date.** It describes 14–15 Python files and is superseded by §8 here. Keep it as history only.

---

## 1. What we are building and why

- **Goal:** a professional **research skill** for an autonomous AI agent factory. It answers the questions a
  planner or architect needs answered before building, with evidence a script can check.
- **Repo:** `github.com/jonathandrobles805/agents-system`, branch `docs/skill-format`.
- **Two more skills come later and depend on this one:**
  - **Platform skill:** interviews the user, reads the codebase, and writes the **platform rules file**
    (inventory, rules, problem properties). Rules change only with the user's approval.
  - **Architecture-draft skill:** turns a feature into a **decision grid** of MUSTs, WANTs, weights and options.
- **Roles:** research is **the lab**. It fills the grid with evidence and never picks the winner. The architect
  (a human) is **the doctor** who decides.
- **Priorities, in order:** security, then reliability (no hallucination, no sycophancy), then time and tokens.
  Cost per run is **not** a concern, per the user's decision of 2026-12-13.
- **Rule of growth:** start simple, and add a layer only where an eval shows a real failure. Security layers are
  the exception.

**How to work with the user (their standing rules):**
- Show changes in chat before writing them to any plan file. Add nothing that wasn't agreed, and remove nothing.
- Plan versions are added as **new sections**. Old versions are never deleted.
- Use evidence, not guesses. Say plainly what is verified and what isn't. No sycophancy.
- Keep answers short and in plain English. The user can't see the workspace, so send files.
- Vague question → measurable question (contract + grid) **before any research** is the most important part to the user.

---

## 2. How we got here (the versions)

| Version | What it added | Where |
|---|---|---|
| v1 | PRISMA 2020 flow: previous → identify (arm A search, arm B citation chase) → remove → screen → retrieve → eligible → include, with counts at every step | 04 §A |
| v2 | SIFT (Stop, Investigate, Find, Trace) and source tiers 0–3 | 04 §A2 |
| v3 | Anthropic practices (scripts for deterministic work, few tools) and security | 04 §A3 |
| v4 | Levels 1–3 (start light, escalate only on evidence), hard caps, the **question grid** (GQM / ATAM) and "close everything closable" | 04 §A4 |
| v5 | Platform skill + rules file, MUST/WANT grid (Kepner-Tregoe), answer guards, evals, baseline, checker isolation | 04 §A5 |
| v6 | Fixes for 28 findings from an independent review: grid caps, 0–5 rubric, weights locked, fetch guard, threat model first, and more | 04 §A6 |
| v6 judge | A separate read-only judge for steps 5 and 7 | end of 04 §A6 |
| lean packaging | 14 → 15 **Python** files | 07 (**superseded**) |
| discovery | The repo **already has a JavaScript research skill** (`zi-research`) with safe fetch, a quote checker and an index. The Python files were a mistake: they duplicated it | §7 |
| 4 reviews | 4 independent reviewers (same prompt, no shared context) reviewed A6 + the v7 proposal. All 4: **not ready** | `reviews-verbatim.md` |
| v7 (agreed) | The fixes all 4 reviewers agreed on, plus 7 decisions | §5 |

Methods the design draws on:
- **PRISMA 2020:** the flow with counts.
- **SIFT:** source checking.
- **Kepner-Tregoe:** MUSTs screen, WANTs are weighted.
- **GQM and the ATAM utility tree:** criteria with measures.
- **GRADE:** the 0–5 evidence rubric.
- **PROSPERO-style locking:** weights are locked before evidence comes in.
- **DDIA:** "what sport are we playing", i.e. the problem properties.
- **OWASP LLM Top 10:** the security checklist.
- **ACH:** in the backlog only.

---

## 3. How one question moves through the system (the lifecycle)

```
 PLATFORM SKILL (once) ──► platform rules file: inventory · rules · problem properties
 ARCHITECTURE-DRAFT SKILL (choice questions) ──► grid: MUSTs · WANTs + weights · options
                                    │
 0  START      run.js (a script) owns the run from here; the main Claude only starts it and relays
 1  BRIEF      vague → measurable: sub-questions, done-when, criteria, answer type   ■ GATE
 2  PREVIOUS   reuse past research only on an exact match, then re-check it
 3  IDENTIFY   arm A: web search · arm B: citation chase (depth 1, ≤10 links) → every result logged
 4  REMOVE     duplicates out, source tier tagged (0 our code · 1 official · 2 blogs/SO · 3 SEO)
 5  SCREEN     JUDGE (independent) keeps/drops on title + URL + tier, with fixed reason codes
 6  RETRIEVE   safe fetch (https, every redirect checked, no internal addresses), save + hash
 7  ELIGIBLE   JUDGE reads the saved page: include/exclude + proof quote
 8  EXTRACT    a script copies the exact quote from the saved copy (never retyped)
 9  PROVE      "how" questions: a small probe in a sealed container (no network, no secrets)
    LEVELS     start at level 1; go up only on evidence (no tier 0–1 source, disagreement,
               a CRITICAL claim with one source); decided at the END of each round; hard caps
 10 CHECK      claim IDs · quotes exist · numbers/names match · CHECKER (independent) per claim
               · completeness · floor · rule conflict                               ■ GATE
               a failed claim is retracted, never reworded; max 2 tries, then report
 11 REPORT     report.md built by script from the ledger: answer, grid, counts
                                    │
 ARCHITECT (human) decides → ADR · round ③ = deep research on the chosen option
```

**Choice questions run in phases:**
- **①** find the options, inside the platform rules;
- **②** fill the grid, MUST cells first, one job per option;
- **③** after the decision, deep research on the chosen option.

**The ledger** is one append-only log per run, written only by the ledger script. Statuses only move forward,
every exclusion needs a reason, and the counts must add up (PRISMA).

---

## 4. The decision grid (the core idea)

| Part | Rule |
|---|---|
| MUST | Comes from the platform rules file. Pass/fail. A failed MUST drops the option. An **unverified** MUST means the option **can't win** until a small test verifies it |
| WANT | Each has a **measure with a number** (e.g. "friends see the change ≤ 5 s") and a **weight** (how much it counts) |
| Weights | Set by **the user**, written down, and **locked before round ①** (before anyone sees options). Any later change is logged |
| Score | 0–5 per cell (GRADE style), × weight. An **unknown** cell is not 0: totals with unknowns are shown as a range |
| 2nd order | "What does this cause later?" Shown beside the total, never added to it |
| Proven in use | "Company X uses it" counts only if the source says **why**, and that reason matches **our** problem properties |
| Caps | Options 2–4 (cut after ①, by the user, logged) · WANT + 2nd-order cells ≤ 20 · MUSTs ≤ 8 |

---

## 5. v7: the agreed changes (to write into 04 as section A7)

Each change was found by the 4 reviewers. R1–R4 marks which; full text is in `reviews-verbatim.md`.

| # | Change | Found by |
|---|---|---|
| 1 | A **measure** needs a metric, a comparison, a number and a unit. A "caller's words" origin must match the user's real message | all 4 |
| 2 | Every sub-question has a **done-when a script can test**: list / number / yes-no / how-to, each with its required fields | all 4 |
| 3 | A **script checks the question type**. "Best / vs / should" with no grid goes back to the architecture-draft skill; the grid still comes from the platform structure | R2, R3, R4 |
| 4 | **Weights are locked before round ①.** After ①, options are cut to 4 by the user, and the cut is logged | all 4 |
| 5 | An **unverified MUST is marked "can't win"**, and the decision check rejects choosing it | all 4 |
| 6 | The **judge receives the platform problem properties**, so it can test "proven in use, and why" | all 4 |
| 7 | **Reuse only on fixed fields** (grid cell ID, or subject + answer type + version), never on AI wording. Near matches are re-checked against the new question | all 4 |
| 8 | **Search cap:** "at most", per sub-question or option job, counted per search call (one call can run up to 8 backend searches) | all 4 |
| 9 | **run.js runs every step** (steps 1–11), and can **pause, ask the user and resume** | R1, R2 (+ all 4 on the script) |
| 10 | The **judge, checker and claim writer** are independent agents: each has its own instruction file, is **started by the script** (not the main Claude) as `claude -p` with no tools, no CLAUDE.md, no hooks, fixed JSON output and a turn limit | all 4 |
| 11 | **Protection comes from permissions or a container, not hooks** (the docs say hooks are best-effort, and a session can switch them off). WebFetch, curl and wget are blocked; only the safe fetch fetches | all 4 |
| 12 | **CRITICAL confirmation is typed by the user in their own terminal**, not in chat (a chat message can come from another agent) | R1, R4 |
| 13 | The **rules file is required for choice and how questions**; fact questions run without it, and the report says so | all 4 |
| 14 | **Evals first:** a 20 + 5 answer key before any build; plain Claude runs on the **same** set; scoring right +1 · unknown 0 · wrong −1; report the answered rate too | all 4 |

**Cut (the reviewers said these add little):** the ledger hash chain, the extra hooks used as security, and the
judge's "echo check".

**Decisions taken (2026-12-13):**

| # | Decision | Answer | Evidence |
|---|---|---|---|
| D1 | Fix list | the 14 above | all 4 reviewers |
| D2 | Language | **JavaScript**, inside the repo | The repo is JS. fetch.js passes 42/42 tests (run 2026-12-13) |
| D3 | Judge | dedicated judge agent with its own file, **started by the script** | all 4 reviewers. Docs: with a sub-agent, the main Claude writes its prompt and receives its answer |
| D4 | Cost | caps per call + a reserve for the check step, **as a safety stop** | all 4 reviewers. CLI flags `--max-turns`, `--max-budget-usd` |
| D5 | Search numbers | start L1 3 · L2 3 · L3 2; **the evals decide** | all 4: numbers unproven |
| D6 | Rules file | choice + how questions | all 4 reviewers |
| D7 | Weights and option cuts | **the user** | the plan's own rule, "research never sets weights" |

---

## 6. The 16 review topics: where each one stands

| # | Topic | Status after v7 |
|---|---|---|
| 1 | Question lifecycle | Complete once run.js owns steps 1–11 and can pause/resume (v7 #9). Round ③ still needs its input defined: the ADR plus the chosen row |
| 2 | Vague → measurable | Fixed by v7 #1–3 (measure grammar, testable done-when, type check) |
| 3 | Decision grid | Fixed by v7 #4–6 and the unknown-as-range rule. **Open:** a script can't fully score "yes, with limits", so the judge gives a stance and the script maps it to 0–5 |
| 4 | Platform rules file | v7 #13. **Open:** the platform skill isn't specced; evals need a hand-made fixture rules file |
| 5 | Evidence and sources | Quotes by script, claim IDs and retract-never-reword hold. **Open:** define "support" for tier 2, the same-origin detection method, tier 1 = official docs + retrieval date (many docs aren't versioned), books (DDIA) need a tier |
| 6 | Hallucination | The report's "hallucination counts" only count what the gates **caught**. The real rate comes from the evals. **Open:** quotes from tables need the header row; extend the overclaim word list (only, always, all, never, none…) |
| 7 | Sycophancy and bias | Fixed by v7 #10 (script-started agents). **Open:** the brief itself could be biased, so consider one neutrality check on choice briefs |
| 8 | Enforcement | Fixed by v7 #9–11 (script order, permissions, container). Every gate gets a "called by" entry and a test |
| 9 | Security | Safe fetch (fetch.js already checks redirects), probe in a container, no internal names in queries, quotes in report.md escaped. **Open:** the threat model, the probe container network setup, `--bare` needing an API key, a scrubbed environment for child calls |
| 10 | Ledger / PRISMA | Restore forward-only statuses and "excluded by: rule / model". Write the count formula. One writer (run.js), so no lock timeouts. Resume uses step-done rows |
| 11 | Levels and stop rules | v7 #8 + decided at the end of each round. Define "nothing new" = no new origin this round. "At most 8", not "exactly 8" |
| 12 | Reuse and freshness | v7 #7. For list claims, hash the whole list or table, not only the quote |
| 13 | Maintainability | **One file for all numbers** (limits.json), a unit test per gate, one folder map, a glossary (judge vs eval grader, level vs round vs phase) |
| 14 | Evals | v7 #14. Choice questions need a pass rule: MUST verdicts and key facts per cell, not the winner |
| 15 | Anthropic best practices | SKILL.md under 500 lines, references one level deep, scripts for deterministic work: these hold. Evals first is now fixed |
| 16 | Not covered above | See §9 |

---

## 7. What already exists in the repo (verified 2026-12-13, read as code)

| Piece | What it really does | Keep? |
|---|---|---|
| `kit/skills/zi-research/SKILL.md` | A workflow for coding questions: spawns one researcher per question, then index, validation, roadmap | **Replace the workflow** with v7 |
| `kit/agents/researcher.md` | One question → one file; rule "your memory is not evidence"; tags verified/docs/inferred/unknown | Reuse the evidence rules. It conflicts with SKILL.md on who writes INDEX rows |
| `zi-research/scripts/fetch.js` | Safe fetch: https only, every redirect re-checked, every DNS answer checked, pinned IP, size/time limits, atomic save. **42/42 tests pass** | **Keep**; add the citation chase |
| `kit/scripts/validate_docs.js` | 49 fixed rules; a web quote must exist in the saved copy | **Keep**. It can't prove the quote supports the claim; the checker does that |
| `kit/scripts/lane.js` (index) | Reuse by **50% shared words**, which can reuse an answer to a different question | Replace the match rule (v7 #7) |
| `hook_event_log.js`, `hook_done_check.js` (lanes only), `hook_guard_read/bash.js` | Logging and guards | Logging stays; security moves to permissions |
| `kit/scripts/sandbox.js` | srt or container runtime, credential scan | Use it for the probe |
| `docs/skill-format/evals/zi-research.json` | Tests whether commands ran, not whether answers are right. The last run was invalid (the skill never loaded) | **Rewrite** as the 20 + 5 answer key |

Not in the repo:
- `ledger.py` (13 tests passing) exists only in Claude's workspace. Port it to JavaScript.
- The plan files (00–08) live in Claude's workspace notes.

---

## 8. Proposed files (for the new Claude to confirm, then build one at a time)

| # | File | Job | Status |
|---|---|---|---|
| 1 | `evals/zi-research.json` | 20 + 5 questions with known answers, type, source, pass rule | rewrite (**first**) |
| 2 | `zi-research/SKILL.md` | Thin: start run.js, relay report.md word for word | rewrite |
| 3 | `zi-research/reference.md` | Tiers, rubric, reason codes, glossary | new |
| 4 | `zi-research/assets/limits.json` | **Every number** (caps, thresholds, expiries, budgets) | new |
| 5 | `zi-research/assets/tiers.json` · `reason_codes.json` | Lists only, no numbers | new |
| 6 | `zi-research/assets/brief_template.md` · `report_template.md` | Brief form; report shape | new |
| 7 | `zi-research/agents/judge.md` · `checker.md` · `claim_writer.md` | Fixed instructions for each independent agent | new |
| 8 | `scripts/run.js` | Owns steps 1–11, starts the agents, pause/resume, caps, counts searches | new |
| 9 | `scripts/ledger.js` | The only writer of the ledger; forward-only; counts formula | port from ledger.py |
| 10 | `scripts/brief.js` | Brief gate: contract, measure grammar, done-when, type check | new |
| 11 | `scripts/grid.js` | Caps, weight lock, MUST-first, can't-win flag, scores as ranges | new |
| 12 | `scripts/fetch.js` | Safe fetch (exists) + citation chase | extend |
| 13 | `scripts/extract.js` | Exact quote from the saved copy (tables: header + row) | new |
| 14 | `scripts/answer.js` | Claim IDs, quote/name/number match, completeness, overclaim words, assembly | new |
| 15 | `scripts/report.js` | report.md from the ledger; quotes escaped | new |
| 16 | `scripts/probe.js` | Probe in a container through sandbox.js; refuses if no container | new (**last**) |
| 17 | `lane.js` index | Reuse on fixed fields only | change |
| 18 | settings / permissions | Deny WebFetch, curl, wget, and writes to run files | new |
| 19 | `tests/` | One test per gate (a pass case and a fail case) + attack tests | new |

---

## 9. What we are forgetting or haven't done (open list)

1. **Eval answer key:** not written. Step 1 of the build.
2. **Threat model** (OWASP LLM Top 10): not written. It must exist before fetch, probe and the agent calls.
3. **Platform skill and architecture-draft skill:** not specced. Until they exist, use hand-made fixture files.
4. **0–5 scoring:** the judge gives a stance, and the script maps stance + tier + conflict to a number. The mapping isn't written yet.
5. **`claude -p` settings:** the exact flags (`--bare`, `--tools ""`, `--json-schema`, `--max-turns`) must be tested once. `--bare` needs an API key, billed separately.
6. **Long runs:** run.js must run in the background with a status file; the Bash tool stops after 10 minutes.
7. **Probe container:** the database container itself needs no network; never mount `.env`; pin the image.
8. **Proxy:** pinned-IP fetching may conflict with a corporate HTTPS proxy. Decide per deployment.
9. **Rate limits:** set a concurrency limit for parallel agent calls.
10. **Copyright:** keep excerpts + hash + URL; keep full pages only for the run.
11. **Outdated views:** the web page artifact and the Figma board still show v4.
12. **04 itself:** v7 still has to be written into 04 as section A7 (new section, nothing removed).
13. **Human sample size** in the evals, and the wrong-answer penalty, belong in limits.json.

---

## 10. Build order and how to review each file

**Order:**
1. Write evals.json (20 + 5 answer key).
2. Run plain Claude on the same set, once (the baseline).
3. Write the threat model.
4. Build limits.json, tiers.json and reason_codes.json.
5. Build ledger.js.
6. Build brief.js.
7. Build grid.js.
8. Build a run.js skeleton (with pause/resume).
9. Build the judge call.
10. Extend fetch.js with the chase, then build extract.js.
11. Build answer.js and the checker call.
12. Build report.js.
13. Add the permissions.
14. Build probe.js.
15. Run the evals and fix only what fails.

**Per file:** build it, then its tests, then review it alone, then connect it to the next.

**Review checklist for every file:**
- Does it do only its one job?
- Does every number come from limits.json?
- Does every gate have a pass test and a fail test?
- Does every error say what's wrong and what to do?
- Can a model write or change its output only through the ledger script?
- Is it named in the gate table, with who calls it?

**Sources in the workspace:**
- 04-end-to-end.md (design)
- reviews-verbatim.md (4 reviews)
- prompt.md (review prompt)
- 07 (old packaging, history only)
