# Research skill: end-to-end pipeline + enforcement trace (PLAN, nothing written yet)

## A. The pipeline, version 1 (strongest part so far)

```
 caller (you or the planning skill) hands over a GAP:
 "the code must do X; we don't know HOW"
              │
 ┌────────────▼─────────────┐
 │ 1 BRIEF  [agent + script]│ restate gap → what is known (index + code map)
 │   question ≤200 chars    │ → what's unknown → 2–4 sub-questions,
 │   context ≤3 lines       │ each with done-when + eligibility criteria
 └────────────┬─────────────┘ script rejects a bad brief → fix, max 2 tries
              │ unclear? ask the caller once
 ┌────────────▼─────────────┐
 │ 2 PREVIOUS [script]      │ index lookup → carry valid findings forward
 └────────────┬─────────────┘ sub-questions already answered drop out
              │ 0 left → stop, reuse
 ┌────────────▼────────────────────────── one ledger, rows tagged by sub-question ──┐
 │ 3 IDENTIFY  arm A: web, docs, code search     arm B: citation chasing [script]    │
 │ 4 REMOVE    dedupe + rule filters [script]                                         │
 │ 5 SCREEN    snippet vs criteria, reason code [cheap agent]                         │
 │ 6 RETRIEVE  fetch, save, hash [script]                                             │
 │ 7 ELIGIBLE  full text vs criteria, reason [agent]                                  │
 │ 8 EXTRACT   form by location; script copies text [cheap agent + script]            │
 │ 9 PROVE     "how" questions: run a small probe in a sandbox [agent + script]       │
 └────────────┬─────────────────────────────────────────────────────────────────────┘
              │ sub-question with 0 included → back to 3, once, new queries
 ┌────────────▼─────────────┐
 │10 CHECK [hook + script]  │ counts add up, quotes exist, every sub-question
 │        [checker agent]   │ answered or "unknown"; then one strong review
 └────────────┬─────────────┘ fails → back to the owner, max 2, then report
 ┌────────────▼─────────────┐
 │11 RECORD [script]        │ total = previous + new, flow diagram, index,
 └────────────┬─────────────┘ answer + unknowns → back to the caller
```

Defaults to test in step 3: question ≤200 chars + ≤3 lines context · 2–4 sub-questions, one level only ·
retries max 2 · one loop back to identify.

## A2. The pipeline, version 2 (version 1 + SIFT; `+` lines are new)

```diff
  caller hands over a GAP: "the code must do X; we don't know HOW"
               │
  ┌────────────▼──────────────┐
  │ 1 BRIEF  [agent + script] │ restate gap → what is known (index + code map)
  │   question ≤200 chars     │ → what's unknown → 2–4 sub-questions,
  │   context ≤3 lines        │ each with done-when + eligibility criteria
+ │   SIFT: STOP              │ + each sub-question lists the tiers it needs (0–3)
  └────────────┬──────────────┘ script rejects a bad brief → fix, max 2 tries
               │ unclear? ask the caller once
  ┌────────────▼──────────────┐
  │ 2 PREVIOUS [script]       │ index lookup → carry valid findings forward
+ │   L0 settled              │ + "settled" = in index + fresh → reuse, no search
  └────────────┬──────────────┘ sub-questions already answered drop out
               │ 0 left → stop, reuse
  ┌────────────▼──────────── one ledger, rows tagged by sub-question ──────────────────┐
+ │              + new ledger fields: tier · origin_id · rung                           │
  │ 3 IDENTIFY   arm A: web, docs, code search     arm B: citation chasing [script]   │
+ │              SIFT: FIND COVERAGE    + chase also follows links out to repo/docs/spec│
  │ 4 REMOVE     dedupe + rule filters [script]                                        │
+ │              + tier tag from tiers.json (SIFT: INVESTIGATE; tier 3 tagged, kept)   │
  │ 5 SCREEN     snippet vs criteria, reason code [cheap agent]                        │
+ │              + L1: all snippets of a sub-question in one batch                     │
+ │              + marks agree / conflict / missing number or version                  │
+ │              + ledger route [script] picks the rung from those signals:            │
+ │              ┌─────────┬──────────────────────┬─────────────────────────┐          │
+ │              ▼         ▼                      ▼                         ▼          │
+ │         L1 agree    L2 conflict /         L3 sole unknown source /   L4 budget     │
+ │         ≥2 tier 0–1 missing number/ver.   still conflicting / how    spent         │
  │ 6 RETRIEVE   fetch, save, hash [script]                                            │
+ │              + L1 fetches only the cited source · L2/L3 fetch full text            │
  │ 7 ELIGIBLE   full text vs criteria, reason [agent]                                 │
+ │              + L2: trace to origin; same origin_id = counts as 1 source            │
+ │              + L3: lateral check when the only source is an unknown domain         │
  │ 8 EXTRACT    form by location; script copies text [cheap agent + script]           │
+ │              + extract --window: matching paragraph ±1 only                        │
  │ 9 PROVE      "how" questions: run a small probe in a sandbox [agent + script]      │
+ │              + L3 also: ACH table (evidence for / against)                         │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
                                      │ sub-question with 0 included → back to 3, once, new queries
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │10 CHECK [hook + script]  counts add up · quotes exist ·                             │
  │         [checker agent]  every sub-question answered or "unknown"; one strong review│
+ │          + FLOOR = the only hard gate: cited source is tier 0–2, saved + hashed,    │
+ │            never a snippet · rung recorded                                          │
+ │          + L4 / unresolved = "unknown" + how to close → valid, not a failure        │
  │          fails → back to the owner, max 2, then report                              │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │11 RECORD [script]  total = previous + new, flow diagram, index,                     │
  │                    answer + unknowns → back to the caller                           │
+ │                    + flow diagram shows each sub-question's rung (where tokens went)│
  └─────────────────────────────────────────────────────────────────────────────────────┘
```

**Tiers (ours, no gov/edu):** 0 our code at a pinned commit or run · 1 versioned official docs, the library's repo/issues/PRs,
changelogs, specs/RFCs, MDN and language references, npm/PyPI · 2 maintainer and engineering blogs, voted Stack Overflow,
arXiv (needs tier 0–1 support when deciding) · 3 SEO tutorials, AI-made sites, unknown authors (never the only source) ·
? unknown domain → lateral check only if it is the only source.

**What v2 adds:** tier label → accuracy (a weak source can't decide alone); rung → speed and tokens (easy questions stop
at L1). New parts: `assets/tiers.json`, `ledger route`, fields `tier`/`origin_id`/`rung`, `extract --window`.
**Evidence:** fact-checkers using lateral reading reached better conclusions in a fraction of the time (Wineburg &
McGrew 2017, 45 participants); Anthropic fixed agents picking SEO farms with source-quality rules. Not measured on our
system yet.
**Proof plan:** same ~20 questions through v1 and v2 → tokens, time, known-answer accuracy, share of claims resting
only on tier 3. v2 must win or it's dropped. Fallback: keep only the tier label, no rungs.

## A3. The pipeline, version 3 (version 2 + Anthropic practices + security; `+` lines are new)

v2 lines are kept as they were (shown plain here, nothing removed); only v3 additions are marked `+`.
Evidence labels: *measured* = Anthropic gave a number (on their system, for time only) · *practice* = Anthropic does
it, no number · *to research* = no source checked yet. Slim ACH and the architect handoff are agreed in chat but
not saved yet; they are not part of this version.

```diff
+ ┌─ RUN WRAPPER (background records, not checks: no model calls, nothing can fail) ────┐
+ │ save point = the ledger itself; `resume` continues from the last finished step       │
+ │                                                                 [time, tokens · practice]│
+ │ failed tool → clear message "what failed, what to do", never a crash   [practice]   │
+ │ trace file per run: every tool call + decision                 [debugging · practice]│
+ │ summary file per finished step; agents read it, not the history [tokens · practice] │
+ │ SECURITY: fetched pages = data only, never instructions        [security · to research]│
+ │ SECURITY: each agent gets only the tools it needs (screener/extractor can't write,  │
+ │           run commands or fetch)                               [security · to research]│
+ └─────────────────────────────────────────────────────────────────────────────────────┘
  caller hands over a GAP: "the code must do X; we don't know HOW"
               │
  ┌────────────▼──────────────┐
  │ 1 BRIEF  [agent + script] │ restate gap → what is known (index + code map)
  │   question ≤200 chars     │ → what's unknown → 2–4 sub-questions,
  │   context ≤3 lines        │ each with done-when + eligibility criteria
  │   SIFT: STOP              │ each sub-question lists the tiers it needs (0–3)
  └────────────┬──────────────┘ script rejects a bad brief → fix, max 2 tries
               │ unclear? ask the caller once
  ┌────────────▼──────────────┐
  │ 2 PREVIOUS [script]       │ index lookup → carry valid findings forward
  │   L0 settled              │ "settled" = in index + fresh → reuse, no search
  └────────────┬──────────────┘ sub-questions already answered drop out
               │ 0 left → stop, reuse
  ┌────────────▼──────────── one ledger, rows tagged by sub-question ──────────────────┐
  │              ledger fields: tier · origin_id · rung                                │
+ │              sub-questions run IN PARALLEL               [time · measured: ≤90%]   │
  │ 3 IDENTIFY   arm A: web, docs, code search     arm B: citation chasing [script]   │
  │              SIFT: FIND COVERAGE    chase also follows links out to repo/docs/spec │
+ │              first queries short + broad, then narrow    [coverage · practice]    │
+ │              searches sent as parallel tool calls        [time · measured: ≤90%]   │
+ │              think after each result: quality? gaps? next query?  [practice, 0 calls]│
  │ 4 REMOVE     dedupe + rule filters [script]                                        │
  │              tier tag from tiers.json (SIFT: INVESTIGATE; tier 3 tagged, kept)     │
  │ 5 SCREEN     snippet vs criteria, reason code [cheap agent]                        │
  │              L1: all snippets of a sub-question in one batch                       │
  │              marks agree / conflict / missing number or version                    │
  │              ledger route [script] picks the rung from those signals:              │
  │              ┌─────────┬──────────────────────┬─────────────────────────┐          │
  │              ▼         ▼                      ▼                         ▼          │
  │         L1 agree    L2 conflict /         L3 sole unknown source /   L4 budget     │
  │         ≥2 tier 0–1 missing number/ver.   still conflicting / how    spent         │
  │ 6 RETRIEVE   fetch, save, hash [script]                                            │
  │              L1 fetches only the cited source · L2/L3 fetch full text              │
  │ 7 ELIGIBLE   full text vs criteria, reason [agent]                                 │
  │              L2: trace to origin; same origin_id = counts as 1 source              │
  │              L3: lateral check when the only source is an unknown domain           │
  │ 8 EXTRACT    form by location; script copies text [cheap agent + script]           │
  │              extract --window: matching paragraph ±1 only                          │
  │ 9 PROVE      "how" questions: run a small probe in a sandbox [agent + script]      │
+ │              SECURITY: sandbox has no network and no secrets   [to research]       │
  │              L3 also: ACH table (evidence for / against)                           │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
                                      │ sub-question with 0 included → back to 3, once, new queries
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │10 CHECK [hook + script]  counts add up · quotes exist ·                             │
  │         [checker agent]  every sub-question answered or "unknown"; one strong review│
  │          FLOOR = the only hard gate: cited source is tier 0–2, saved + hashed,      │
  │            never a snippet · rung recorded                                          │
  │          L4 / unresolved = "unknown" + how to close → valid, not a failure          │
  │          fails → back to the owner, max 2, then report                              │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │11 RECORD [script]  total = previous + new, flow diagram, index,                     │
  │                    answer + unknowns → back to the caller                           │
  │                    flow diagram shows each sub-question's rung (where tokens went)  │
  └─────────────────────────────────────────────────────────────────────────────────────┘
+ ┌─ SCRIPTS = the agents' tools (applies to all scripts above) ────────────────────────┐
+ │ few tools, grouped (`ledger` with subcommands, not 10 small tools)  [tokens · practice]│
+ │ output truncated / paged by default                                 [tokens · practice]│
+ │ errors say what's wrong + what to do                                [time · practice]│
+ │ each description tested by an agent, rewritten from failures [time · measured: 40%]│
+ └─────────────────────────────────────────────────────────────────────────────────────┘
+ ┌─ EVAL (outside the run; proves the rest) ───────────────────────────────────────────┐
+ │ 20 real questions + a held-out set · one judge call per run: 0–1 + pass/fail ·      │
+ │ a human reads a sample · judges the end result, not each step   [method · practice] │
+ └─────────────────────────────────────────────────────────────────────────────────────┘
```

**The wrapper is not a set of checks.** It runs in the background and nothing in it can stop a run:

| Item | What it really is | Who | Cost |
|---|---|---|---|
| Save point + resume | the ledger, which already exists | script | 0 |
| Clear error message | how each script reports a failure | script | 0 |
| Trace file | scripts append one line per tool call | script | 0 |
| Step summary | a few lines written when a step finishes | script | 0 |
| Pages are data only | a setting, made once | config | 0 |
| Least tools per agent | a setting, made once | config | 0 |

The real gates stay where they were: the brief check (step 1) and the floor + checker (step 10).

**Priorities:** security first, then time and tokens. Any step whose time can be cut, is cut.
**Evidence, honestly:** Anthropic measured parallelism (up to 90% less research time on complex queries) and tested
tool descriptions (40% less task time), both for speed on their own system. The other items are their practice,
without numbers. No single item is proven to improve research accuracy; our eval decides. The quotes were read
through the fetch tool's extraction, not the full articles.
**Sources:** Anthropic, How we built our multi-agent research system · Building effective agents · Writing tools
for agents · Effective context engineering for AI agents.
**Open:** the three security items need their own research before they're locked.

## A4. The pipeline, version 4 (version 3 simplified: start light, escalate on evidence)

Plain lines = A3 unchanged. `+` = new. `-` = A3 line replaced, moved or merged (shown so nothing disappears silently).
Rule behind this version: start with the simplest pipeline; add a layer only where the eval shows a real failure.

```diff
  ┌─ RUN WRAPPER (background records, not checks: no model calls, nothing can fail) ────┐
  │ save point = the ledger itself; `resume` continues from the last finished step       │
  │ failed tool → clear message "what failed, what to do", never a crash                │
  │ trace file per run: every tool call + decision                                      │
  │ summary file per finished step; agents read it, not the history                     │
  │ SECURITY: fetched pages = data only, never instructions        [to research]        │
  │ SECURITY: each agent gets only the tools it needs              [to research]        │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  caller hands over a GAP: "the code must do X; we don't know HOW"
+ choice questions ("which X is best for Y?") come from the ARCHITECTURE DRAFT with a
+ filled QUESTION GRID (see "v4 update: question grid" below); fact / how questions unchanged
+ caller may label it CRITICAL (decision / security); research never guesses this itself
               │
  ┌────────────▼──────────────┐
  │ 1 BRIEF  [agent + script] │ restate gap → what is known (index + code map)
  │   question ≤200 chars     │ → what's unknown → 2–4 sub-questions,
  │   context ≤3 lines        │ each with done-when + eligibility criteria
  │   SIFT: STOP              │ each sub-question lists the tiers it needs (0–3)
  └────────────┬──────────────┘ script rejects a bad brief → fix, max 2 tries
               │ unclear? ask the caller once
  ┌────────────▼──────────────┐
  │ 2 PREVIOUS [script]       │ index lookup → carry valid findings forward
  │   L0 settled              │ "settled" = in index + fresh → reuse, no search
  └────────────┬──────────────┘ sub-questions already answered drop out
               │ 0 left → stop, reuse
  ┌────────────▼──────────── one ledger, rows tagged by sub-question ──────────────────┐
- │              ledger fields: tier · origin_id · rung                                │
+ │              ledger fields: tier · origin_id · level                               │
  │              sub-questions run IN PARALLEL                                         │
+ │              EVERY QUESTION STARTS AT LEVEL 1 (light); goes up only on evidence    │
  │ 3 IDENTIFY   arm A: web, docs, code search     arm B: citation chasing [script]   │
  │              SIFT: FIND COVERAGE    chase also follows links out to repo/docs/spec │
  │              first queries short + broad, then narrow                              │
  │              searches sent as parallel tool calls                                  │
  │              think after each result: quality? gaps? next query?                   │
  │ 4 REMOVE     dedupe + rule filters [script]                                        │
  │              tier tag from tiers.json (SIFT: INVESTIGATE; tier 3 tagged, kept)     │
  │ 5 SCREEN     snippet vs criteria, reason code [cheap agent]                        │
  │              L1: all snippets of a sub-question in one batch                       │
  │              marks agree / conflict / missing number or version                    │
- │              ledger route [script] picks the rung from those signals:              │
- │              ┌─────────┬──────────────────────┬─────────────────────────┐          │
- │              ▼         ▼                      ▼                         ▼          │
- │         L1 agree    L2 conflict /         L3 sole unknown source /   L4 budget     │
- │         ≥2 tier 0–1 missing number/ver.   still conflicting / how    spent         │
+ │              ledger route [script] decides the LEVEL, with hard caps:              │
+ │              ┌──────────────────┬──────────────────────┬──────────────────────┐    │
+ │              ▼                  ▼                      ▼                      │    │
+ │        LEVEL 1 light      LEVEL 2 wider          LEVEL 3 deep                 │    │
+ │        1 round,           +1 round, +5 searches, +1 round: check against      │    │
+ │        ≤3 searches,       follow links from best primary source / probe       │    │
+ │        best tier 0–1      result, needs 2        (top level, nothing above)   │    │
+ │        source quoted      independent origins                                 │    │
+ │              │                  ▲                      ▲                      │    │
+ │              └─ goes up ONLY IF: no tier 0–1 source · sources disagree ·      │    │
+ │                 only one source for a CRITICAL claim                          │    │
+ │              HARD CAP per question: 3 levels · 3 rounds · ~8 searches         │    │
  │ 6 RETRIEVE   fetch, save, hash [script]                                            │
- │              L1 fetches only the cited source · L2/L3 fetch full text              │
+ │              level 1 fetches only the cited source · levels 2–3 fetch full text    │
  │ 7 ELIGIBLE   full text vs criteria, reason [agent]                                 │
- │              L2: trace to origin; same origin_id = counts as 1 source              │
- │              L3: lateral check when the only source is an unknown domain           │
+ │              same origin_id = counts as 1 source                                   │
+ │              LEVEL 3: answer-like source vs PRIMARY source (merges trace-to-origin │
+ │                       + lateral check); primary decides; none found → unsettled    │
  │ 8 EXTRACT    form by location; script copies text [cheap agent + script]           │
  │              extract --window: matching paragraph ±1 only                          │
  │ 9 PROVE      "how" questions: run a small probe in a sandbox [agent + script]      │
  │              SECURITY: sandbox has no network and no secrets   [to research]       │
- │              L3 also: ACH table (evidence for / against)                           │
+ │              (ACH moved to the BACKLOG: added only if the eval shows a need)        │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
-                                     │ sub-question with 0 included → back to 3, once, new queries
+                                     │ STOP after each round, whichever comes first:
+                                     │  answered · nothing new found · budget spent · level 3 done
+                                     │ (the old "back to 3, once" loop is now LEVEL 2)
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │10 CHECK [hook + script]  counts add up · quotes exist ·                             │
  │         [checker agent]  every sub-question answered or "unknown"; one strong review│
  │          FLOOR = the only hard gate: cited source is tier 0–2, saved + hashed,      │
- │            never a snippet · rung recorded                                          │
+ │            never a snippet · level recorded                                         │
- │          L4 / unresolved = "unknown" + how to close → valid, not a failure          │
+ │          stopped without answer = "unknown" or "conflicting" + what would settle it │
+ │            → valid, not a failure                                                   │
+ │          CLOSE EVERYTHING CLOSABLE: every question evidence can close is closed,   │
+ │            incl. new in-scope ones (added as sub-questions, within the cap).       │
+ │          left open ONLY if: no evidence exists (→ describe the spike that would    │
+ │            settle it) · a value choice (→ owner / human) · the finding changes    │
+ │            the decision (new option or criterion → architect)                     │
+ │          "unknown" without a reason + what would settle it → FAILS the check       │
+ │          CRITICAL question still unresolved → ask the human                         │
- │          fails → back to the owner, max 2, then report                              │
+ │          fails → RETRACT the claim or RE-SOURCE it, NEVER reword it; max 2, then report│
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │11 RECORD [script]  total = previous + new, flow diagram, index,                     │
  │                    answer + unknowns → back to the caller                           │
- │                    flow diagram shows each sub-question's rung (where tokens went)  │
+ │                    flow diagram shows each sub-question's level (where tokens went) │
+ │                    report.md from the ledger, by script (0 tokens), 4 levels:       │
+ │                     1 answer + verdict · 2 per sub-question (counts, level) ·       │
+ │                     3 how each source was graded (tier, kept/dropped + why) ·       │
+ │                     4 each excerpt (quote, location, saved copy + hash)             │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ SCRIPTS = the agents' tools (applies to all scripts above) ────────────────────────┐
  │ few tools, grouped (`ledger` with subcommands, not 10 small tools)                  │
  │ output truncated / paged by default                                                 │
  │ errors say what's wrong + what to do                                                │
  │ each description tested by an agent, rewritten from failures                        │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ EVAL (outside the run; proves the rest) ───────────────────────────────────────────┐
  │ 20 real questions + a held-out set · one judge call per run: 0–1 + pass/fail ·      │
  │ a human reads a sample · judges the end result, not each step                       │
  └─────────────────────────────────────────────────────────────────────────────────────┘
```

**Why each change (evidence):**
- Start light, escalate on evidence → predicting complexity up front proved unreliable (Adaptive-RAG: an always-multi-step
  control beat it in a later test); CRAG scores what was found, then acts.
- Caps (3 searches → +5 → +1 round; ~8 total) → open_deep_research (2–3 simple, ≤5 complex), ClaimCheck code (≤2 actions,
  ≤3 rounds), Anthropic (3–10 calls for a simple fact). Exact numbers are a starting pick; the eval tunes them.
- Stop rules → open_deep_research (stop when answerable or results repeat) + caps.
- Primary-source check on conflict → DRNoise: one conflicting document cut accuracy 66–88 points; giving the underlying
  records reached 91/100, generic verify prompts only 28/100.
- Retract, never reword → Anthropic docs: if no supporting quote is found, retract the claim.
- "Conflicting" as an outcome → ClaimCheck verdict labels.
- report.md → Loki's layered transparency, plus a per-source grading level.

**Backlog (not built; added only when the eval shows a failure it would fix):** stance label per excerpt ·
conflict types (outdated / complementary / opinions / misinformation) · repeat-query rule · ACH (alternatives +
fragility script) · source track record · miss catcher · scheduled eval alerts · NLI ranker.
- **Level-1 fast path (speed candidate, decided by the eval):** at level 1 only, merge 1 brief + 3 search plan
  into one call, and 5 screen + 7 vet + 8 extract into one call. Each part still comes back as its own field and the
  script writes it to the ledger, so counts and reason codes are unchanged. The checker agent runs only for CRITICAL
  claims or level ≥2; at level 1 the script checks (quote match, tier 0–1, counts) stand alone. All scripts and gates
  stay. Effect: ~6 model calls in a row → ~2 on a simple question (rough guess ~30–90 s → ~10–30 s; not measured).
  Cost: steps lose independence (one line of reasoning does all three), and there is no second opinion at level 1.
  Test: run the same ~20 eval questions both ways; adopt only if accuracy holds. Until then v4 runs every step separately.
**Open decisions:** which search engine (built-in tool vs search API) · NLI ranker yes/no · the three security items.

**v4 update: question grid + close-everything rule (approved 2026-12-09).** Fixes the gap "vague question in,
vague research out". A word list or the model's own "is this vague?" judgment is not enough (CLAMBER: LLMs identify
ambiguity poorly even with CoT/few-shot; Su & Cardie 2026: models rarely ask to clarify, and retrieved context makes
them ask even less). So questions are not chosen freely by a model; they are generated from a grid.
```
  WHO DOES WHAT (lab vs doctor)
  ARCHITECTURE DRAFT (separate skill; spec later)   RESEARCH (this skill) = the lab
    internal sources only: code map, ARCHITECTURE.md,  fills the grid with evidence,
    ADRs, CLAUDE.md / house rules, fitness functions,  never picks the winner
    research index; model knowledge = hypotheses only  ARCHITECT = the doctor: reads the grid,
    (its own internal research = the codebase arm)     decides, writes the ADR

  A  Decision + purpose          from the draft (purpose + platform facts, internal)
  B  Criteria = what "best" means, two kinds, each with a MEASURE and an ORIGIN:
       B1 HARD REQUIREMENTS from the codebase / internal rules (must-pass):
          e.g. DB engine, ORM, conventions, ADRs, house rules, fitness functions.
          An option that fails one is marked FAILS, whatever else it scores.
       B2 QUALITY CRITERIA from a fixed checklist (ATAM utility tree): performance ·
          availability · security · modifiability · usability · cost · … — EVERY item
          marked "relevant, because…" or "not relevant, because…" (none skipped silently)
       origin = file + line / ADR / caller's words. No origin → rejected → ask the caller.
       + one extra column always: 2nd ORDER = "what does this cause later?"
  C  Options (rows)              research ROUND ① finds them, with sources;
                                 the draft's candidates are rows to verify, not evidence
  D  Questions                   SCRIPT generates one question per cell (option × criterion)
                                 e.g. row "SQL scripts" × column "rollback path" →
                                 "Do SQL scripts give us a rollback path, and how?"

  QUESTION CONTRACT (brief gate, script): decision · purpose · criteria (measure + origin) ·
  answer type (option list / fact / number / yes-no / how-to) · done-when (script-testable) ·
  boundaries (budget, stop rule). Any empty field → rejected; never guessed → ask the caller.
  COVERAGE (script): every cell has a question · every question maps to a cell ·
  every criterion has ≥1 question · checklist fully marked.

  ROUNDS for choice questions (each cell runs through steps 2–11; every rule unchanged)
  ① options: what exists, who uses it in systems like ours ("proven in use" evidence)
  ② fill the grid: each cell = ✓ / ✗ / value + quote ID, or unknown + why + what would settle it
  ③ after the architect decides: the exact chosen topic, in depth
  OUTPUT: the filled grid + evidence → architect → ADR
```
Evidence: GQM (goal → quantifiable questions → metrics; Basili) · ATAM utility tree + quality-attribute scenarios
with a response measure (SEI) · Anthropic multi-agent research (lead decomposes, refines strategy, delegates with
objective / output / tools / boundaries) · ADR "unresolved questions" + spikes validate assumptions · OpenAI 2025
(some questions are inherently unanswerable; rewarding guesses causes hallucination → close everything closable,
never force an answer).

## A5. The pipeline, version 5 (version 4 + platform rules + MUST/WANT grid + answer guards)

Plain lines = A4 unchanged (including A4's "v4 update: question grid"). `+` = new in v5. `-` = A4 line replaced,
moved or merged (shown so nothing disappears silently).
Rule behind this version: same as A4: start with the simplest pipeline; add a layer only where the eval shows a real failure.

```diff
+ ┌─ SKILL 1 · PLATFORM  (runs once · re-run only by the user) ─────────────────────────┐
+ │ interview the user → read codebase · database · infra · ADRs                        │
+ │ PROBLEM PROPERTIES ("what sport are we playing?"): consistency needed ·             │
+ │   read vs write · fan-out · data size + growth · speed needed · cost of a failure   │
+ │   each from an origin (code, metrics, caller) or measured or asked; never guessed   │
+ │ FIT CHECK: does the current architecture fit those properties?                      │
+ │   tier 0–1 sources (e.g. DDIA) + proven-in-use WITH reasons                         │
+ │ user approves → PLATFORM RULES file: inventory (DB, ORM, queue, auth …) · rules ·   │
+ │   why (the property each rule serves) · snapshot (schema, packages, infra)          │
+ │ each rule enforced by a script / hook (text alone is context, not enforcement)      │
+ │ re-run: script diffs the snapshot → may SUGGEST changes with evidence →             │
+ │   rules change only if the user approves; otherwise every agent follows them        │
+ │ NO RULES FILE YET → the platform skill must run first and create one; no work      │
+ │   (choice, fact or how) starts without it  (dry run 2026-12-12, gap 1)             │
+ └───────────────────────────────────────────┬─────────────────────────────────────────┘
+                                             │ platform rules = MUSTs for every agent
  ┌─ ARCHITECTURE DRAFT (separate skill; per feature) ────────▼─────────────────────────┐
  │ internal sources only: code map, ARCHITECTURE.md, ADRs, CLAUDE.md / house rules,    │
  │ fitness functions, research index; model knowledge = hypotheses only                │
  │ (its own internal research = the codebase arm)                                      │
  │ A  decision + purpose (purpose + platform facts, internal)                          │
  │ B  criteria = what "best" means, each with a MEASURE and an ORIGIN:                 │
- │    B1 HARD REQUIREMENTS from the codebase / internal rules (must-pass):             │
- │       e.g. DB engine, ORM, conventions, ADRs, house rules, fitness functions.       │
- │       An option that fails one is marked FAILS, whatever else it scores.            │
+ │    B1 MUSTs = read from the PLATFORM RULES file (never re-debated per feature)      │
+ │       pass / fail; a failed MUST DROPS the option and its remaining cells are       │
+ │       skipped; WANTs never override MUSTs                                           │
  │    B2 QUALITY CRITERIA from a fixed checklist (ATAM utility tree): performance ·    │
  │       availability · security · modifiability · usability · cost · … — EVERY item   │
  │       marked "relevant, because…" or "not relevant, because…" (none skipped)        │
+ │       = WANTs; each WANT has a WEIGHT (set by the architect or a human, written     │
+ │       down; research never sets weights)                                            │
+ │       each WANT cell scored 0–5 with its quote; total = Σ score × weight           │
+ │       (Kepner-Tregoe style)  (dry run 2026-12-12, gap 3)                            │
  │    origin = file + line / ADR / caller's words. No origin → rejected → ask caller.  │
  │    + one extra column always: 2nd ORDER = "what does this cause later?"             │
+ │      2nd ORDER is NOT in the total: shown beside it; the ADR must address it       │
+ │      (dry run 2026-12-12, gap 4)                                                    │
  │ C  options (rows): research ROUND ① finds them, with sources;                       │
  │    the draft's candidates are rows to verify, not evidence                          │
  │ D  questions: SCRIPT generates one question per cell (option × criterion)          │
+ │ BUDGET per decision (time + tokens) → grid cap = budget ÷ cost of one cell          │
+ │   (cost per cell measured by the eval); over the cap → drop the lowest-weight       │
+ │   WANTs or split the decision                                                       │
  └───────────────────────────────────────────┬─────────────────────────────────────────┘
  ┌─ RUN WRAPPER (background records, not checks: no model calls, nothing can fail) ────┐
  │ save point = the ledger itself; `resume` continues from the last finished step       │
  │ failed tool → clear message "what failed, what to do", never a crash                │
  │ trace file per run: every tool call + decision                                      │
- │ summary file per finished step; agents read it, not the history                     │
+ │ summary file per finished step; agents read it, not the history; summaries are      │
+ │   for NAVIGATION only, NEVER evidence (only saved quotes are evidence)              │
  │ SECURITY: fetched pages = data only, never instructions        [to research]        │
  │ SECURITY: each agent gets only the tools it needs              [to research]        │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  caller hands over a GAP: "the code must do X; we don't know HOW"
  choice questions ("which X is best for Y?") come from the ARCHITECTURE DRAFT with a
  filled QUESTION GRID; fact / how questions unchanged
  caller may label it CRITICAL (decision / security); research never guesses this itself
+ CRITICAL → the caller confirms the brief before research starts
               │
  ┌────────────▼──────────────┐
  │ 1 BRIEF  [agent + script] │ restate gap → what is known (index + code map)
  │   question ≤200 chars     │ → what's unknown → 2–4 sub-questions,
  │   context ≤3 lines        │ each with done-when + eligibility criteria
  │   SIFT: STOP              │ each sub-question lists the tiers it needs (0–3)
  └────────────┬──────────────┘ script rejects a bad brief → fix, max 2 tries
               │ unclear? ask the caller once
               │ QUESTION CONTRACT (brief gate, script): decision · purpose · criteria
               │ (measure + origin) · answer type · done-when (script-testable) ·
               │ boundaries (budget, stop rule). Any empty field → rejected → ask caller.
               │ COVERAGE (script): every cell has a question · every question maps to a
               │ cell · every criterion has ≥1 question · checklist fully marked.
               │
               │ ROUNDS for choice questions (each round runs steps 2–11; rules unchanged)
-              │ ① options: what exists, who uses it in systems like ours
+              │ ① options, INSIDE the platform rules only: what exists, who uses it in
+              │   systems like ours
-              │ ② fill the grid: each cell = ✓ / ✗ / value + quote ID, or unknown + why
+              │ ② fill the grid, MUST cells FIRST (a failed MUST drops the option, its
+              │   cells are skipped), then WANT + 2nd-order cells; each cell = ✓ / ✗ /
+              │   value + quote ID, or unknown + why + what would settle it
               │ ③ after the architect decides: the exact chosen topic, in depth
  ┌────────────▼──────────────┐
  │ 2 PREVIOUS [script]       │ index lookup → carry valid findings forward
  │   L0 settled              │ "settled" = in index + fresh → reuse, no search
  └────────────┬──────────────┘ sub-questions already answered drop out
               │ 0 left → stop, reuse
+              │ FRESHNESS: each finding expires by kind (versions / prices: short ·
+              │   docs / APIs: medium · principles / books: long); on expiry a script
+              │   re-fetches the source and compares the hash: same → fresh;
+              │   changed → that sub-question is researched again
  ┌────────────▼──────────── one ledger, rows tagged by sub-question ──────────────────┐
  │              ledger fields: tier · origin_id · level                               │
+ │              agents never write it directly: ONE ledger script appends rows under  │
+ │              a LOCK, each with a unique ID; nothing is edited in place             │
  │              sub-questions run IN PARALLEL                                         │
  │              EVERY QUESTION STARTS AT LEVEL 1 (light); goes up only on evidence    │
  │ 3 IDENTIFY   arm A: web, docs, code search     arm B: citation chasing [script]   │
+ │              web search = the built-in web search (decided 2026-12-12)            │
  │              SIFT: FIND COVERAGE    chase also follows links out to repo/docs/spec │
  │              first queries short + broad, then narrow                              │
  │              searches sent as parallel tool calls                                  │
  │              think after each result: quality? gaps? next query?                   │
  │ 4 REMOVE     dedupe + rule filters [script]                                        │
  │              tier tag from tiers.json (SIFT: INVESTIGATE; tier 3 tagged, kept)     │
  │ 5 SCREEN     snippet vs criteria, reason code [cheap agent]                        │
  │              L1: all snippets of a sub-question in one batch                       │
  │              marks agree / conflict / missing number or version                    │
+ │              SCREENER GATES [script]: reason codes from a FIXED list (anything     │
+ │              else rejected) · "keep if unsure": agent gives a confidence, low      │
+ │              confidence → kept · a tier 0–1 source cannot be dropped without a     │
+ │              specific code · drop-rate alarm: drops nearly all or none → batch     │
+ │              re-screened · dropped records saved, never deleted                    │
  │              ledger route [script] decides the LEVEL, with hard caps:              │
  │              LEVEL 1 light: 1 round, ≤3 searches, best tier 0–1 source quoted     │
  │              LEVEL 2 wider: +1 round, +5 searches, follow links from best result, │
  │                             needs 2 independent origins                            │
  │              LEVEL 3 deep:  +1 round: check against primary source / probe        │
  │                             (top level, nothing above)                             │
  │              goes up ONLY IF: no tier 0–1 source · sources disagree ·              │
  │                 only one source for a CRITICAL claim                               │
  │              HARD CAP per question: 3 levels · 3 rounds · ~8 searches              │
  │ 6 RETRIEVE   fetch, save, hash [script]                                            │
  │              level 1 fetches only the cited source · levels 2–3 fetch full text    │
  │ 7 ELIGIBLE   full text vs criteria, reason [agent]                                 │
  │              same origin_id = counts as 1 source                                   │
  │              LEVEL 3: answer-like source vs PRIMARY source (merges trace-to-origin │
  │                       + lateral check); primary decides; none found → unsettled    │
+ │              "PROVEN IN USE" counts only if a source states WHY (the property that │
+ │              drove the choice) and that property matches ours; no reason → not     │
+ │              evidence → look for other options or sources                          │
  │ 8 EXTRACT    form by location; script copies text [cheap agent + script]           │
  │              extract --window: matching paragraph ±1 only                          │
  │ 9 PROVE      "how" questions: run a small probe in a sandbox [agent + script]      │
  │              SECURITY: sandbox has no network and no secrets   [to research]       │
+ │              PROBE LIMIT: one small file · short time limit · no network;          │
+ │              anything bigger → "spike needed" (handed to architect / implementer)  │
  │              (ACH moved to the BACKLOG: added only if the eval shows a need)        │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
                                      │ STOP after each round, whichever comes first:
                                      │  answered · nothing new found · budget spent · level 3 done
                                      │ (the old "back to 3, once" loop is now LEVEL 2)
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │10 CHECK [hook + script]  counts add up · quotes exist ·                             │
  │         [checker agent]  every sub-question answered or "unknown"; one strong review│
+ │         checker agent is ISOLATED: sees only the claim + its quote, not the         │
+ │           agent's reasoning (decided 2026-12-12: the A4 checker agent, no new       │
+ │           model; a small checker model only if the eval shows a need)               │
+ │         CHECKER GATES [script]: fixed format = "supported" / "not supported" +      │
+ │           the exact words in the quote that support it; script confirms those       │
+ │           words exist in the quote · the SCRIPT WINS: a number / name mismatch      │
+ │           fails the claim even if the checker said "supported"                      │
+ │         ANSWER GUARDS [script]: every answer sentence carries a claim ID from the   │
+ │           ledger (no ID → rejected) · the quote exists in the saved copy · every    │
+ │           number / name / version in the sentence matches its quote exactly         │
+ │         RULE CONFLICT [script]: an option or claim naming a tech outside the        │
+ │           platform inventory → reported with evidence, never "change the rule"      │
  │          FLOOR = the only hard gate: cited source is tier 0–2, saved + hashed,      │
  │            never a snippet · level recorded                                         │
  │          stopped without answer = "unknown" or "conflicting" + what would settle it │
  │            → valid, not a failure                                                   │
  │          CLOSE EVERYTHING CLOSABLE: every question evidence can close is closed,   │
  │            incl. new in-scope ones (added as sub-questions, within the cap).       │
  │          left open ONLY if: no evidence exists (→ describe the spike that would    │
  │            settle it) · a value choice (→ owner / human) · the finding changes    │
  │            the decision (new option or criterion → architect)                     │
  │          "unknown" without a reason + what would settle it → FAILS the check       │
  │          CRITICAL question still unresolved → ask the human                         │
- │          fails → RETRACT the claim or RE-SOURCE it, NEVER reword it; max 2, then report│
+ │          fails → RETRACT the claim (marked [ ]) or RE-SOURCE it, NEVER reword it;   │
+ │            max 2, then report                                                       │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │11 RECORD [script]  total = previous + new, flow diagram, index,                     │
  │                    answer + unknowns → back to the caller                           │
  │                    flow diagram shows each sub-question's level (where tokens went) │
  │                    report.md from the ledger, by script (0 tokens), 4 levels:       │
  │                     1 answer + verdict · 2 per sub-question (counts, level) ·       │
  │                     3 how each source was graded (tier, kept/dropped + why) ·       │
  │                     4 each excerpt (quote, location, saved copy + hash)             │
+ │                    + the SCORED GRID + HALLUCINATION COUNTS (sentences without a    │
+ │                      claim ID · quotes not found · number / name / version          │
+ │                      mismatches · claims the checker did not support · retracted)   │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌─ ARCHITECT DECIDES (the doctor) ──▼─────────────────────────────────────────────────┐
  │ research = the lab: fills the grid with evidence, never picks the winner           │
  │ architect reads the grid, decides, writes the ADR                                   │
+ │ within the platform rules; script totals weighted WANT scores (MUSTs already        │
+ │   filtered); the ADR must list the rules it follows; one that breaks a rule is      │
+ │   blocked unless the platform skill approved the change; may ask for round ③        │
  └─────────────────────────────────────────────────────────────────────────────────────┘
+ ┌─ RULE ENFORCEMENT at three points ──────────────────────────────────────────────────┐
+ │ (a) research output: RULE CONFLICT script at step 10                                │
+ │ (b) code: before commit + in CI, fitness-function scripts                          │
+ │     (e.g. "DB access only through Prisma")                                          │
+ │ (c) decisions: ADR must list the rules it follows                                   │
+ └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ SCRIPTS = the agents' tools (applies to all scripts above) ────────────────────────┐
  │ few tools, grouped (`ledger` with subcommands, not 10 small tools)                  │
  │ output truncated / paged by default                                                 │
  │ errors say what's wrong + what to do                                                │
  │ each description tested by an agent, rewritten from failures                        │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ EVAL (outside the run; proves the rest) ───────────────────────────────────────────┐
  │ 20 real questions + a held-out set · one judge call per run: 0–1 + pass/fail ·      │
  │ a human reads a sample · judges the end result, not each step                       │
+ │ answer key: question · type · known answer · source of that answer · what it       │
+ │   tests · pass rule; 5 held back, never used while tuning                           │
+ │ mix: fact · choice · how · conflicting sources · no answer exists · vague ·         │
+ │   breaks a platform rule                                                            │
+ │ known answers confirmed by the user or a trusted source, never by the system        │
+ │ a script checks the exact parts; a WRONG answer scores worse than "UNKNOWN"         │
+ │ BASELINE: the 3–5 dry-run questions run once through plain Claude (same model,      │
+ │   web search on, no skill, no scripts), graded by the same grader (script checks    │
+ │   first, judge only for the rest); scores saved; every later score is compared     │
+ │   to it; plain Claude is never re-run                                               │
+ │ run: before first use · after every change · on model upgrade ·                     │
+ │   when the search tool changes                                                      │
+ └─────────────────────────────────────────────────────────────────────────────────────┘
+ BEFORE ANY CODE: paper dry run, 3–5 real questions walked through v5 by hand
+ then BASELINE: the same 3–5 questions through plain Claude, once, scores saved
```

**What changed from A4, item by item:**
1. ★ **Platform skill (new, before everything).** The "what sport / does the current design fit?" thinking runs
   once here, not on every feature. Output = platform rules file, approved by the user, enforced by scripts/hooks.
   Re-run only by the user; changes to rules only with user approval.
2. ★ **MUSTs come from the platform rules file** and the architecture it sets (changed: A4's B1 read hard
   requirements from the codebase on each decision). The per-feature draft no longer re-checks the platform.
3. ★ **MUST / WANT (Kepner-Tregoe):** MUSTs are pass/fail screens; WANTs are weighted and scored. A failed MUST
   drops the option (changed: A4 said "marked FAILS, whatever else it scores"); its remaining cells are skipped,
   so no tokens go to options that cannot be used. WANTs never override MUSTs: MUSTs decide which options may play,
   WANTs decide which wins. MUST cells are answered first. The script totals weighted WANT scores; the architect
   decides.
4. ★ **Research stays inside the rules:** round ① only finds options that fit the platform rules (never "use SQL
   instead" when the rules say Prisma). A finding that conflicts with a rule is reported with evidence; only the
   platform skill, run by the user, can change a rule.
5. ★ **"Proven in use" needs the reason:** a platform using X counts as evidence only if a source states WHY (the
   property that drove the choice) and that property matches ours. No stated reason → not evidence → look for
   other options or sources (close everything closable), never a guess.
6. ★ **Step 9 probe limit:** one small file, short time limit, no network. Anything bigger → "spike needed",
   handed to the architect / implementer.
7. ★ **Step 10 answer guards:** every sentence of the answer carries a claim ID from the ledger; a script rejects
   any sentence without one, checks the quote exists in the saved copy, and checks that every number, name and
   version in the sentence appears in its quote. The A4 checker agent, seeing only the claim and its quote, judges
   whether the quote means what the claim says; a small checker model is added only if the eval shows the checker
   misses claims or costs too much. A failed claim is retracted and marked [ ], never reworded.
8. ★ **Step 11:** report.md also carries the scored grid and the hallucination counts the scripts can measure
   (sentences without a claim ID · quotes not found · number / name / version mismatches · claims the checker
   did not support · claims retracted).

**Build order (each step proven before the next):**
0. Before code: paper dry run (3–5 real questions by hand) → baseline: the same 3–5 questions through plain
   Claude, once, graded the same way, scores saved (added 2026-12-12).
1. Research core: A4 steps 1–11 + the step 10 answer guards → eval on ~20 questions.
2. Platform skill → rules file + enforcement hooks.
3. Architecture draft + grid → eval with deliberately vague questions.
4. Backlog items (e.g. level-1 fast path) only if the eval shows they are needed.

**Why (evidence):**
- MUST / WANT → Kepner-Tregoe decision analysis: musts are pass/fail and an option that fails one is eliminated;
  "the musts decide who gets to play, the wants decide who wins"; objectives are set before looking at
  alternatives (the opposite of picking an option and building a case for it).
- Problem properties decide the architecture → DDIA (Kleppmann), Twitter home timeline: the followers-per-user
  distribution is the key load parameter; fan-out on write for most users, celebrities excepted; "your
  application may have very different characteristics, but you can apply similar principles".
- Answer guards → Anthropic "reduce hallucinations" docs: quotes first; cite a quote for each claim; if no
  supporting quote, retract it (example marks removals with empty [] brackets); these reduce but do not
  eliminate hallucinations. Loki (code read): split the answer into claims, map each to its exact span, verify
  each claim–evidence pair, score by script. MiniCheck (EMNLP 2024): a 770M checker reaches GPT-4-level
  fact-checking at ~400× lower cost. ALCE: automatic NLI checking agrees with humans 85.1% (citation recall) /
  77.6% (precision) and misses partial support → numbers/names checked exactly by script, a human reads a sample.
  Endex (Anthropic customer case, vendor-reported): Citations cut source hallucinations 10% → 0%.
- Unknown is allowed → OpenAI 2025: some questions are inherently unanswerable; rewarding guesses causes
  hallucination.

**Decided 2026-12-12:** search engine = the built-in web search (no new service; ranking bias is handled by
tiers.json, 2 independent origins and arm B, not by the engine; the evals show if it falls short) · checker = the
A4 checker agent, isolated, plus the script checks (a small checker model only if the eval shows a need).
**Still open (not decided):** grid cap (proposed: ≤4 options × ≤8 criteria; to be set by the eval) · the three
security items. The A4 backlog (incl. the level-1 fast path) is unchanged. The PRISMA count extras (per query / per engine, script vs
model split, tier breakdown) were not approved and are not part of v5.

**v5 additions (approved 2026-12-12):**
1. **Eval set** (outside the run; tests the system, never answers real questions): ~20 questions with known
   answers + 5 held back (never used while tuning). Mix: fact · choice · how · conflicting sources · no answer
   exists · vague · breaks a platform rule. Answer key file: question · type · known answer · source of that
   answer · what it tests · pass rule. Questions may come from real runs (incl. platform / architecture skills),
   but every known answer is confirmed by the user or a trusted source, never by the system itself. A script
   checks the exact parts; one judge call scores the rest 0–1 + pass/fail; the user reads a sample.
   Run: once before first use · after every change (prompt, script, rule, cap) · when the model is upgraded ·
   when the search tool changes.
2. **Paper dry run first:** walk 3–5 real questions through v5 by hand, before any code.
3. **Rule enforcement at three points:** (a) research output: a script flags any option or claim naming a
   tech not in the platform inventory → "rule conflict"; (b) before commit + in CI: fitness-function scripts
   (e.g. "DB access only through Prisma"); (c) ADR: must list the rules it follows; one that breaks a rule is
   blocked unless the platform skill approved the change.
4. **Freshness:** every finding has an expiry by kind (versions / prices: short · docs / APIs: medium ·
   principles / books: long). On expiry a script re-fetches the source and compares the hash: same → still
   fresh; changed → that sub-question is researched again.
5. **Ledger writes:** agents never write the ledger directly; one ledger script appends rows under a lock,
   each with a unique ID and its sub-question tag; nothing is edited in place.
6. **Budget per decision:** time + tokens, set per decision. Grid cap = budget ÷ cost of one cell (cost per
   cell measured by the eval). Over the cap → the architect drops the lowest-weight WANTs or splits the decision.
7. **CRITICAL questions:** the caller confirms the brief before research starts.
8. **Summaries are never evidence:** only saved quotes are; summary files are for navigation only.
9. **Checker isolation:** the checker sees only the claim and its quote, not the agent's reasoning.
10. **Eval scoring:** a wrong answer scores worse than "unknown" (rewarding guesses causes hallucination).
11. **Screener gates [script]** (added 2026-12-12): reason codes from a fixed list, anything else rejected ·
    "keep if unsure": the agent gives a confidence, low confidence → kept automatically · a tier 0–1 source cannot
    be dropped without a specific code · drop-rate alarm: if a batch drops nearly everything or nothing, it is
    re-screened · dropped records are saved, never deleted. (Design choice, not from Anthropic; the eval proves it.)
12. **Checker gates [script]** (added 2026-12-12): the checker answers in a fixed format, "supported" or "not
    supported" + the exact words in the quote that support it; a script confirms those words exist in the quote ·
    the script wins: a number or name mismatch fails the claim even if the checker said "supported". (Anthropic:
    plan-validate-execute, validate structured output with a script; prefer scripts for deterministic checks.)
13. **Baseline** (added 2026-12-12): the 3–5 dry-run questions run once through plain Claude (same model, web
    search on, no skill, no scripts), graded by the same grader, script checks first; scores saved; every later
    eval score is compared to it; plain Claude is never re-run. If the system does not beat the baseline on
    accuracy and unsupported claims, the extra parts are not earning their cost. (Anthropic evaluation-driven
    development: establish a baseline by measuring Claude's performance without the Skill.)

**Paper dry run 1 (2026-12-12), question "What's the best way to update a user's profile so their friends see
the change?":** the flow held end to end; four gaps found. Fixes approved:
14. **No rules file → platform skill first** (gap 1): if no platform rules file exists, the platform skill must run
    and create one before any work starts (choice, fact or how).
15. **WANT scoring scale** (gap 3): each WANT cell is scored 0–5 with its quote; total = Σ score × weight
    (Kepner-Tregoe style).
16. **2nd-order column** (gap 4): not counted in the total; shown beside it; the ADR must address it.
17. **Cost (gap 2) is left OPEN, to design later.** Direction from the user: a set amount per run, not one shared
    amount that several runs draw from, and a mechanism that always tries to spend the least. The budget / cap
    lines above (A5 diagram + addition 6) stay as written until this is designed.

## A6. The pipeline, version 6 (version 5 + the fixes from the independent review, approved 2026-12-13)

Plain lines = A5 unchanged (including its additions 1–17). `+` = new in v6. `-` = A5 line replaced (kept visible).
Source of the changes: the independent review of A5 (28 findings, all checked against the file; 26 confirmed,
2 partly) + the user's decisions of 2026-12-13 (grid max 20 cells, MUSTs larger and outside that cap, all other
review fixes approved). Rule behind this version: same as A4/A5.

```diff
  ┌─ SKILL 1 · PLATFORM  (runs once · re-run only by the user) ─────────────────────────┐
  │ interview the user → read codebase · database · infra · ADRs                        │
  │ PROBLEM PROPERTIES ("what sport are we playing?"): consistency needed ·             │
  │   read vs write · fan-out · data size + growth · speed needed · cost of a failure   │
  │   each from an origin (code, metrics, caller) or measured or asked; never guessed   │
  │ FIT CHECK: does the current architecture fit those properties?                      │
  │   tier 0–1 sources (e.g. DDIA) + proven-in-use WITH reasons                         │
  │ user approves → PLATFORM RULES file: inventory (DB, ORM, queue, auth …) · rules ·   │
  │   why (the property each rule serves) · snapshot (schema, packages, infra)          │
  │ each rule enforced by a script / hook (text alone is context, not enforcement)      │
  │ re-run: script diffs the snapshot → may SUGGEST changes with evidence →             │
  │   rules change only if the user approves; otherwise every agent follows them        │
  │ NO RULES FILE YET → the platform skill must run first and create one; no work      │
  │   (choice, fact or how) starts without it  (dry run 2026-12-12, gap 1)             │
  └───────────────────────────────────────────┬─────────────────────────────────────────┘
                                              │ platform rules = MUSTs for every agent
  ┌─ ARCHITECTURE DRAFT (separate skill; per feature) ────────▼─────────────────────────┐
  │ internal sources only: code map, ARCHITECTURE.md, ADRs, CLAUDE.md / house rules,    │
  │ fitness functions, research index; model knowledge = hypotheses only                │
  │ (its own internal research = the codebase arm)                                      │
  │ A  decision + purpose (purpose + platform facts, internal)                          │
  │ B  criteria = what "best" means, each with a MEASURE and an ORIGIN:                 │
  │    B1 MUSTs = read from the PLATFORM RULES file (never re-debated per feature)      │
  │       pass / fail; a failed MUST DROPS the option and its remaining cells are       │
  │       skipped; WANTs never override MUSTs                                           │
+ │    a MUST nobody can answer = UNVERIFIED: the option cannot win while it is         │
+ │    unverified; the architect may order a spike                                      │
+ │    MUSTs are pass/fail, not weighted → the 7-item weighting limit does not          │
+ │    apply; they are checked first and mostly from our own code/rules (cheap)         │
  │    B2 QUALITY CRITERIA from a fixed checklist (ATAM utility tree): performance ·    │
  │       availability · security · modifiability · usability · cost · … — EVERY item   │
  │       marked "relevant, because…" or "not relevant, because…" (none skipped)        │
  │       = WANTs; each WANT has a WEIGHT (set by the architect or a human, written     │
  │       down; research never sets weights)                                            │
+ │    WEIGHTS LOCKED by script before round ② (like registering a review protocol      │
+ │    before data extraction); a later change is logged and flagged                    │
  │       each WANT cell scored 0–5 with its quote; total = Σ score × weight           │
  │       (Kepner-Tregoe style)  (dry run 2026-12-12, gap 3)                            │
+ │    SCORE RUBRIC (GRADE-style): start from the best source tier, downgrade for       │
+ │    conflict / indirect / single source → 5 yes, tier 0–1 quote · 3–4 yes with       │
+ │    limits · 1–2 partly / weak · 0 the evidence says no                              │
  │    origin = file + line / ADR / caller's words. No origin → rejected → ask caller.  │
  │    + one extra column always: 2nd ORDER = "what does this cause later?"             │
  │      2nd ORDER is NOT in the total: shown beside it; the ADR must address it       │
  │      (dry run 2026-12-12, gap 4)                                                    │
+ │    2nd-ORDER origin = fixed rule (exempt from the origin check)                     │
  │ C  options (rows): research ROUND ① finds them, with sources;                       │
  │    the draft's candidates are rows to verify, not evidence                          │
+ │    options OUTSIDE the platform rules are logged as excluded rows, reason "rule"    │
+ │    (so a real conflict is visible); all options get the same checklist (neutral)    │
- │ D  questions: SCRIPT generates one question per cell (option × criterion)          │
+ │ D  questions: SCRIPT turns the grid into a CELL CHECKLIST; research runs ONE JOB    │
+ │    PER OPTION (row): that option's sources fill all of its cells together           │
  │ BUDGET per decision (time + tokens) → grid cap = budget ÷ cost of one cell          │
  │   (cost per cell measured by the eval); over the cap → drop the lowest-weight       │
  │   WANTs or split the decision                                                       │
+ │ GRID CAPS (limits.json, script-checked): options 2–4 · WANTs ≥2 · WANT +            │
+ │    2nd-order cells ≤ 20 in total · MUSTs ≤ 8 (outside the 20) · over a cap →        │
+ │    cut the lowest-weight WANT or an option BEFORE research starts                   │
  └───────────────────────────────────────────┬─────────────────────────────────────────┘
  ┌─ RUN WRAPPER (background records, not checks: no model calls, nothing can fail) ────┐
  │ save point = the ledger itself; `resume` continues from the last finished step       │
  │ failed tool → clear message "what failed, what to do", never a crash                │
  │ trace file per run: every tool call + decision                                      │
  │ summary file per finished step; agents read it, not the history; summaries are      │
  │   for NAVIGATION only, NEVER evidence (only saved quotes are evidence)              │
- │ SECURITY: fetched pages = data only, never instructions        [to research]        │
+ │ SECURITY: fetched pages = data only, never instructions; designed by the            │
+ │   THREAT MODEL before any code (OWASP LLM Top 10 as the checklist)                  │
- │ SECURITY: each agent gets only the tools it needs              [to research]        │
+ │ SECURITY: each agent gets only the tools it needs; same threat model                │
+ │ CRASH: resume PER SUB-QUESTION from the ledger, finished rows skipped (like         │
+ │   durable-workflow replay) · locks time out · a missing required file → stop,       │
+ │   exit 2, naming the file                                                           │
+ │ TOKEN METER [script]: counts tokens per run; a fixed RESERVE is always kept         │
+ │   for step 10; the amount per run is OPEN (cost, designed later)                    │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  caller hands over a GAP: "the code must do X; we don't know HOW"
  choice questions ("which X is best for Y?") come from the ARCHITECTURE DRAFT with a
  filled QUESTION GRID; fact / how questions unchanged
  caller may label it CRITICAL (decision / security); research never guesses this itself
  CRITICAL → the caller confirms the brief before research starts
+ LEAD RESEARCHER [agent]: owns the plan, the searches, the probes and the claims
+   (each claim = one short fact + its quote); it does NOT write the final answer
               │
  ┌────────────▼──────────────┐
  │ 1 BRIEF  [agent + script] │ restate gap → what is known (index + code map)
  │   question ≤200 chars     │ → what's unknown → 2–4 sub-questions,
  │   context ≤3 lines        │ each with done-when + eligibility criteria
  │   SIFT: STOP              │ each sub-question lists the tiers it needs (0–3)
  └────────────┬──────────────┘ script rejects a bad brief → fix, max 2 tries
               │ unclear? ask the caller once
+              │ FACT / HOW questions: the A4 brief rules (2–4 sub-questions)
+              │ CHOICE questions: one sub-question per option row (2–4 options);
+              │   the QUESTION CONTRACT applies to CHOICE questions only; grid questions
+              │   are exempt from any opinion-word filter
               │ QUESTION CONTRACT (brief gate, script): decision · purpose · criteria
               │ (measure + origin) · answer type · done-when (script-testable) ·
               │ boundaries (budget, stop rule). Any empty field → rejected → ask caller.
               │ COVERAGE (script): every cell has a question · every question maps to a
               │ cell · every criterion has ≥1 question · checklist fully marked.
               │
               │ ROUNDS for choice questions (each round runs steps 2–11; rules unchanged)
               │ ① options, INSIDE the platform rules only: what exists, who uses it in
               │   systems like ours
               │ ② fill the grid, MUST cells FIRST (a failed MUST drops the option, its
               │   cells are skipped), then WANT + 2nd-order cells; each cell = ✓ / ✗ /
               │   value + quote ID, or unknown + why + what would settle it
+              │   a job may not stop until every cell of its row is ✓ / ✗ / value or
+              │   "unknown + why"
               │ ③ after the architect decides: the exact chosen topic, in depth
  ┌────────────▼──────────────┐
  │ 2 PREVIOUS [script]       │ index lookup → carry valid findings forward
  │   L0 settled              │ "settled" = in index + fresh → reuse, no search
  └────────────┬──────────────┘ sub-questions already answered drop out
               │ 0 left → stop, reuse
+              │ REUSE KEY includes the VERSION (like a lockfile); reused findings still
+              │   go through step 10
-              │ FRESHNESS: each finding expires by kind (versions / prices: short ·
+              │ FRESHNESS: expiry by kind (limits.json defaults: versions / prices 7 days ·
-              │   docs / APIs: medium · principles / books: long); on expiry a script
+              │   docs / APIs 90 days · principles / books 365 days); on expiry a script
-              │   re-fetches the source and compares the hash: same → fresh;
+              │   re-fetches and hashes the QUOTED EXCERPT, not the whole page: same → fresh;
               │   changed → that sub-question is researched again
  ┌────────────▼──────────── one ledger, rows tagged by sub-question ──────────────────┐
  │              ledger fields: tier · origin_id · level                               │
+ │              origin_id = the original publisher: the same original document or      │
+ │                the same owning org counts as ONE origin; mirrors / copies point to it│
+ │              status not_needed = screened in, not fetched at level 1 (counts add up)│
  │              agents never write it directly: ONE ledger script appends rows under  │
  │              a LOCK, each with a unique ID; nothing is edited in place             │
  │              sub-questions run IN PARALLEL                                         │
  │              EVERY QUESTION STARTS AT LEVEL 1 (light); goes up only on evidence    │
  │ 3 IDENTIFY   arm A: web, docs, code search     arm B: citation chasing [script]   │
+ │              search results are written to the ledger by a HOOK on the search       │
+ │                tool, never copied by the agent                                      │
  │              web search = the built-in web search (decided 2026-12-12)            │
  │              SIFT: FIND COVERAGE    chase also follows links out to repo/docs/spec │
+ │              chase limit: depth 1 · max 10 links (limits.json)                      │
  │              first queries short + broad, then narrow                              │
  │              searches sent as parallel tool calls                                  │
  │              think after each result: quality? gaps? next query?                   │
  │ 4 REMOVE     dedupe + rule filters [script]                                        │
  │              tier tag from tiers.json (SIFT: INVESTIGATE; tier 3 tagged, kept)     │
+ │              TIER 1 only for text written by the project's maintainers; other       │
+ │                issues / comments / PRs by others → tier 2–3                         │
  │ 5 SCREEN     snippet vs criteria, reason code [cheap agent]                        │
  │              L1: all snippets of a sub-question in one batch                       │
  │              marks agree / conflict / missing number or version                    │
  │              SCREENER GATES [script]: reason codes from a FIXED list (anything     │
  │              else rejected) · "keep if unsure": agent gives a confidence, low      │
  │              confidence → kept · a tier 0–1 source cannot be dropped without a     │
  │              specific code · drop-rate alarm: drops nearly all or none → batch     │
  │              re-screened · dropped records saved, never deleted                    │
+ │              thresholds (limits.json): confidence < 0.7 → kept · drop rate          │
+ │                > 90% or 0% → re-screened                                            │
  │              ledger route [script] decides the LEVEL, with hard caps:              │
  │              LEVEL 1 light: 1 round, ≤3 searches, best tier 0–1 source quoted     │
  │              LEVEL 2 wider: +1 round, +5 searches, follow links from best result, │
  │                             needs 2 independent origins                            │
  │              LEVEL 3 deep:  +1 round: check against primary source / probe        │
  │                             (top level, nothing above)                             │
  │              goes up ONLY IF: no tier 0–1 source · sources disagree ·              │
  │                 only one source for a CRITICAL claim                               │
+ │              CONFLICT TRIGGER [script]: two included quotes give different          │
+ │                numbers / versions → level up (not left to the screener)             │
- │              HARD CAP per question: 3 levels · 3 rounds · ~8 searches              │
+ │              HARD CAP per question: 3 levels · 3 rounds · exactly 8 searches        │
+ │                (limits.json)                                                        │
  │ 6 RETRIEVE   fetch, save, hash [script]                                            │
  │              level 1 fetches only the cited source · levels 2–3 fetch full text    │
+ │              FETCH GUARD [script]: https only · resolve the host once and fetch     │
+ │                that IP · block loopback, private, link-local and cloud-metadata     │
+ │                addresses (OWASP SSRF) · allowlist preferred over denylist           │
  │ 7 ELIGIBLE   full text vs criteria, reason [agent]                                 │
  │              same origin_id = counts as 1 source                                   │
  │              LEVEL 3: answer-like source vs PRIMARY source (merges trace-to-origin │
  │                       + lateral check); primary decides; none found → unsettled    │
  │              "PROVEN IN USE" counts only if a source states WHY (the property that │
  │              drove the choice) and that property matches ours; no reason → not     │
  │              evidence → look for other options or sources                          │
  │ 8 EXTRACT    form by location; script copies text [cheap agent + script]           │
  │              extract --window: matching paragraph ±1 only                          │
  │ 9 PROVE      "how" questions: run a small probe in a sandbox [agent + script]      │
- │              SECURITY: sandbox has no network and no secrets   [to research]       │
+ │              SECURITY: sandbox has no network and no secrets; designed by the       │
+ │                threat model before any code                                         │
  │              PROBE LIMIT: one small file · short time limit · no network;          │
  │              anything bigger → "spike needed" (handed to architect / implementer)  │
+ │              probe re-run compares exit code + the key output line, not the whole   │
+ │                output (runs are not byte-identical)                                 │
  │              (ACH moved to the BACKLOG: added only if the eval shows a need)        │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
                                      │ STOP after each round, whichever comes first:
                                      │  answered · nothing new found · budget spent · level 3 done
                                      │ (the old "back to 3, once" loop is now LEVEL 2)
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │10 CHECK [hook + script]  counts add up · quotes exist ·                             │
  │         [checker agent]  every sub-question answered or "unknown"; one strong review│
  │         checker agent is ISOLATED: sees only the claim + its quote, not the         │
  │           agent's reasoning (decided 2026-12-12: the A4 checker agent, no new       │
  │           model; a small checker model only if the eval shows a need)               │
+ │         the checker checks the FINAL SENTENCES (= the assembled claims), so what    │
+ │           was checked is exactly what the reader sees                               │
  │         CHECKER GATES [script]: fixed format = "supported" / "not supported" +      │
  │           the exact words in the quote that support it; script confirms those       │
  │           words exist in the quote · the SCRIPT WINS: a number / name mismatch      │
  │           fails the claim even if the checker said "supported"                      │
  │         ANSWER GUARDS [script]: every answer sentence carries a claim ID from the   │
  │           ledger (no ID → rejected) · the quote exists in the saved copy · every    │
  │           number / name / version in the sentence matches its quote exactly         │
+ │         ANSWER ASSEMBLY [script]: the answer is assembled from verified claims,     │
+ │           copied word for word; no free-written prose                               │
+ │         quote match = the exact bytes of the saved copy at the recorded offsets ·   │
+ │           name / version match = case-insensitive exact token match after           │
+ │           trimming punctuation                                                      │
  │         RULE CONFLICT [script]: an option or claim naming a tech outside the        │
  │           platform inventory → reported with evidence, never "change the rule"      │
- │          FLOOR = the only hard gate: cited source is tier 0–2, saved + hashed,      │
+ │         FLOOR (one of the blocking gates, see GATE TABLE): cited source is tier     │
+ │           0–1, or tier 2 WITH tier 0–1 support; saved + hashed, never a snippet     │
  │            never a snippet · level recorded                                         │
  │          stopped without answer = "unknown" or "conflicting" + what would settle it │
  │            → valid, not a failure                                                   │
  │          CLOSE EVERYTHING CLOSABLE: every question evidence can close is closed,   │
  │            incl. new in-scope ones (added as sub-questions, within the cap).       │
+ │         new in-scope sub-questions: max 2 per run (limits.json); more → architect   │
  │          left open ONLY if: no evidence exists (→ describe the spike that would    │
  │            settle it) · a value choice (→ owner / human) · the finding changes    │
  │            the decision (new option or criterion → architect)                     │
  │          "unknown" without a reason + what would settle it → FAILS the check       │
  │          CRITICAL question still unresolved → ask the human                         │
  │          fails → RETRACT the claim (marked [ ]) or RE-SOURCE it, NEVER reword it;   │
  │            max 2, then report                                                       │
+ │         after max 2 the run ENDS with the report (status reported_failed); stop     │
+ │           hooks allow this exit                                                     │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌───────────────────────────────────▼─────────────────────────────────────────────────┐
  │11 RECORD [script]  total = previous + new, flow diagram, index,                     │
  │                    answer + unknowns → back to the caller                           │
  │                    flow diagram shows each sub-question's level (where tokens went) │
  │                    report.md from the ledger, by script (0 tokens), 4 levels:       │
  │                     1 answer + verdict · 2 per sub-question (counts, level) ·       │
  │                     3 how each source was graded (tier, kept/dropped + why) ·       │
  │                     4 each excerpt (quote, location, saved copy + hash)             │
  │                    + the SCORED GRID + HALLUCINATION COUNTS (sentences without a    │
  │                      claim ID · quotes not found · number / name / version          │
  │                      mismatches · claims the checker did not support · retracted)   │
  └───────────────────────────────────┬─────────────────────────────────────────────────┘
  ┌─ ARCHITECT DECIDES (the doctor) ──▼─────────────────────────────────────────────────┐
  │ research = the lab: fills the grid with evidence, never picks the winner           │
  │ architect reads the grid, decides, writes the ADR                                   │
  │ within the platform rules; script totals weighted WANT scores (MUSTs already        │
  │   filtered); the ADR must list the rules it follows; one that breaks a rule is      │
  │   blocked unless the platform skill approved the change; may ask for round ③        │
+ │ ADR rule check enforced by a CI script (rule enforcement point c)                   │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ RULE ENFORCEMENT at three points ──────────────────────────────────────────────────┐
  │ (a) research output: RULE CONFLICT script at step 10                                │
  │ (b) code: before commit + in CI, fitness-function scripts                          │
  │     (e.g. "DB access only through Prisma")                                          │
- │ (c) decisions: ADR must list the rules it follows                                   │
+ │ (c) decisions: ADR must list the rules it follows; checked by a CI script           │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ SCRIPTS = the agents' tools (applies to all scripts above) ────────────────────────┐
  │ few tools, grouped (`ledger` with subcommands, not 10 small tools)                  │
  │ output truncated / paged by default                                                 │
  │ errors say what's wrong + what to do                                                │
  │ each description tested by an agent, rewritten from failures                        │
+ │ ALL numbers live in ONE file, limits.json; scripts read it, no number is            │
+ │   written inside a script; change one line → the evals rerun                        │
  └─────────────────────────────────────────────────────────────────────────────────────┘
+ ┌─ GATE TABLE (every gate that can block a run) ─────────────────────────────────────┐
+ │ rules file present · brief_check · grid caps · weights locked · screener gates ·    │
+ │ fetch guard · floor · answer guards · checker gates · rule conflict · token meter   │
+ │ · CI fitness functions · ADR rule check                                             │
+ └─────────────────────────────────────────────────────────────────────────────────────┘
+ ┌─ PACKAGING ─────────────────────────────────────────────────────────────────────────┐
+ │ research skill + its agents + hooks packaged as a Claude Code PLUGIN (a skill       │
+ │ folder alone does not load agents / hooks; confirm in the docs at build time)       │
+ └─────────────────────────────────────────────────────────────────────────────────────┘
  ┌─ EVAL (outside the run; proves the rest) ───────────────────────────────────────────┐
  │ 20 real questions + a held-out set · one judge call per run: 0–1 + pass/fail ·      │
  │ a human reads a sample · judges the end result, not each step                       │
  │ answer key: question · type · known answer · source of that answer · what it       │
  │   tests · pass rule; 5 held back, never used while tuning                           │
  │ mix: fact · choice · how · conflicting sources · no answer exists · vague ·         │
  │   breaks a platform rule                                                            │
  │ known answers confirmed by the user or a trusted source, never by the system        │
  │ a script checks the exact parts; a WRONG answer scores worse than "UNKNOWN"         │
  │ BASELINE: the 3–5 dry-run questions run once through plain Claude (same model,      │
  │   web search on, no skill, no scripts), graded by the same grader (script checks    │
  │   first, judge only for the rest); scores saved; every later score is compared     │
- │   to it; plain Claude is never re-run                                               │
+ │   to it; re-run (same 3–5 questions) only on a model upgrade                        │
  │ run: before first use · after every change · on model upgrade ·                     │
  │   when the search tool changes                                                      │
+ │ ATTACK TESTS: a page with hidden instructions · a URL to an internal address ·      │
+ │   a poisoned GitHub issue · a crash halfway · a missing rules file → each stopped   │
  └─────────────────────────────────────────────────────────────────────────────────────┘
  BEFORE ANY CODE: paper dry run, 3–5 real questions walked through v5 by hand
  then BASELINE: the same 3–5 questions through plain Claude, once, scores saved
+ then GAP REGISTER: every item closed with a script, gate or eval test as proof
+ then THREAT MODEL (OWASP LLM Top 10) → security design, BEFORE the research core
+ then SECOND INDEPENDENT REVIEW (same prompt): no blockers → build
```
**What changed from A5, in short:**
1. **Choice path** (review #1, 2, 7, 9, 21, 22, 23): research runs one job per option (its sources fill all of
   its cells); grid caps 2–4 options, ≥2 WANTs, WANT + 2nd-order cells ≤ 20, MUSTs ≤ 8 outside the 20 (MUSTs are
   pass/fail, so the 7-item weighting limit does not apply, and they are checked first, mostly from our own code);
   question contract for choice questions only; grid questions exempt from opinion filters; GRADE-style 0–5 rubric;
   an unanswerable MUST = unverified, the option cannot win; weights locked before round ②; out-of-rule options
   logged as excluded "rule"; 2nd-order origin = fixed rule.
2. **Answer** (#3, 4, 19): a named LEAD RESEARCHER owns plan, searches, probes and claims; a SCRIPT assembles the
   answer from verified claims word for word, so the checked text is the text the reader sees; a hook writes search
   results to the ledger.
3. **Hard numbers** (#5, 12, 20): all limits in ONE file, limits.json (exactly 8 searches, max 2 new
   sub-questions, chase depth 1 / 10 links, confidence < 0.7 kept, drop rate > 90% or 0% → re-screen, expiries
   7 / 90 / 365 days); a script flags conflicts (different numbers / versions); changing a limit = one line + evals.
4. **Security first** (#8, 18): threat model (OWASP LLM Top 10) before the research core; fetch guard blocks
   loopback / private / link-local / metadata addresses (OWASP SSRF, allowlist preferred); tier 1 only for text by
   the project's maintainers; attack tests in the eval.
5. **Consistency** (#10, 11, 13, 16, 17, 26): one gate table; floor = tier 0–1, or tier 2 with tier 0–1 support;
   run may end "reported_failed" after max 2; status not_needed; origin_id, quote match and name match defined;
   sections B and C regenerated as B5 / C5 (their OPEN markers are closed by the gap register below).
6. **Reuse and robustness** (#14, 15, 25): version in the reuse key; reused findings still checked; excerpt hash;
   resume per sub-question; lock timeout; missing file → exit 2 naming it.
7. **Cost** (#6): token meter + a fixed reserve for step 10; the amount per run stays OPEN (designed later).
8. **Packaging, evals, minor** (#24, 27, 28): plugin packaging (confirm in docs at build); baseline re-run only on a
   model upgrade; probe re-run compares exit code + key output line; ADR rule check by CI script.

**limits.json defaults (every one tuned by the eval; change one line → evals rerun):**
| Limit | Default |
|---|---|
| options per grid | 2–4 |
| WANTs | ≥ 2 |
| WANT + 2nd-order cells | ≤ 20 |
| MUSTs | ≤ 8 (outside the 20) |
| searches per question | exactly 8 |
| levels / rounds per question | 3 / 3 |
| new in-scope sub-questions per run | ≤ 2 (more → architect) |
| citation chasing | depth 1, ≤ 10 links |
| screener "keep if unsure" | confidence < 0.7 |
| drop-rate alarm | > 90% or 0% dropped |
| freshness expiry | versions / prices 7 days · docs / APIs 90 days · principles / books 365 days |
| retries after a failed check | 2, then report |
| tokens per run | OPEN (cost, designed later) · reserve for step 10: always kept |

**GAP REGISTER (review of A5 → v6 fix → what enforces it → what proves it):**
| # | Finding | v6 fix | Enforced by | Proven by |
|---|---|---|---|---|
| 1 | grid vs 2–4 sub-questions | one job per option; cell caps | brief_check, grid | eval: choice questions |
| 2 | contract rejects fact / how | contract for choice only | brief_check | eval: fact questions pass |
| 3 | no owner for search / answer | lead researcher; script assembles answer | agent definition, report script | eval + trace |
| 4 | checker sees claim, not sentence | answer = assembled verified claims | report script, checker gates | eval: paraphrase-drift test |
| 5 | "~8", unlimited sub-questions | exactly 8; max 2 new | limits.json, ledger route | eval: counts in report |
| 6 | budget unmetered, no reserve | token meter + reserve | meter script | eval: budget-hit test · amount OPEN |
| 7 | no score rule / unknown MUST | GRADE-style rubric; unverified can't win | grid script | eval: choice questions |
| 8 | security unresolved; SSRF | threat model first; fetch guard | fetch script, threat model | attack tests |
| 9 | opinion filter blocks choice | grid questions exempt | brief_check | eval: choice questions |
| 10 | "only hard gate" wording | gate table | the plan + check script | review 2 |
| 11 | tier 2 alone passes floor | tier 0–1, or tier 2 with tier 0–1 support | check script | eval: conflict questions |
| 12 | chase unlimited | depth 1, ≤ 10 links | chase script, limits.json | eval counts |
| 13 | stop hook blocks the exit | reported_failed exit allowed | stop hook | eval: failing run ends |
| 14 | reuse ignores version | version in key; reused still checked | index script, check | eval: stale-reuse test |
| 15 | whole-page hash, no expiries | excerpt hash; 7 / 90 / 365 days | index script, limits.json | eval |
| 16 | counts break at level 1 | status not_needed | ledger schema, check | eval: level-1 counts |
| 17 | B and C still v1 | B5 / C5 regenerated; this register closes their OPEN marks | the plan | review 2 |
| 18 | anyone's issue = tier 1 | tier 1 = maintainers only | tiers.json, tier tag | attack test: poisoned issue |
| 19 | agent copies results by hand | hook writes results | search hook | trace vs ledger diff |
| 20 | model-only escalation, vague thresholds | script conflict trigger; numeric thresholds | ledger route, screen_gate | eval: conflict questions |
| 21 | rule conflicts never surface | out-of-rule options logged "rule" | grid, rule_conflict | eval: breaks-a-rule question |
| 22 | weights set after evidence | locked before round ② | grid script | eval + ledger log |
| 23 | 2nd order fails origin rule | origin = fixed rule | brief_check | review 2 |
| 24 | baseline small, never re-run | same 3–5; re-run on model upgrade | eval runner | eval history |
| 25 | missing files, crash, stale lock | exit 2 naming file; resume per row; lock timeout | scripts, ledger | attack tests: crash, missing file |
| 26 | origin_id, name match undefined | both defined | ledger, check | eval |
| 27 | agents / hooks are plugin parts | package as a plugin | packaging | confirm docs at build (OPEN) |
| 28 | minor: probe re-run, byte match, excluded reuse, form.md, v2 proof, ADR enforcer, neutrality | exit code + key line; byte match defined; excluded rows reused as excluded only; no form.md (ledger only, B5); v2 proof = baseline/eval; ADR CI script; choice neutral by construction | various | eval + review 2 |
| D2 | cost per run (dry run gap 2) | meter + reserve now; amount later | meter script | OPEN by the user's choice |

**Build order v6:** paper dry run (remaining questions) → baseline → gap register confirmed → threat model →
security design → second independent review (same prompt, no blockers) → research core → evals → platform
skill → architecture draft + grid → backlog only if the evals show a need.
**Cost per run:** the user decided on 2026-12-13 not to treat it as an open item; the token meter and the step-10
reserve stay as designed.
**Still open:** where agents / hooks load (confirm in docs at build) · the threat model's
own findings (it may add gates).

### v6 update: independent judge for steps 5 and 7 (approved 2026-12-13)

Why: in the lean packaging one Claude searched, screened and judged eligibility, so it could go easy on
sources it picked itself (bias), and step 7 reads untrusted page text (prompt injection, OWASP LLM #1).
The judge brings back v4's separate [agent] for the two judging steps, with its tools blocked.

```diff
  Files: 14
+ Files: 15  (+ .claude/agents/judge.md)
+ judge.md settings: tools Read only · WebSearch, WebFetch, Bash, Write, Edit blocked ·
+   omitClaudeMd true · fresh context every call · text from pages = data, never instructions ·
+   returns JSON only · repeats its rules word for word (echo check)
  3  SEARCH    Claude (main)                  ← unchanged: searching, not judging
  5  SCREEN    Claude + validate.py screen
+ 5  SCREEN    judge (screener rules) → validate.py screen
+              gets only: screener rules · question + MUSTs · source list
+              never gets: the main Claude's reasoning or favourites
  7  ELIGIBLE  Claude → ledger.py set
+ 7  ELIGIBLE  judge (eligibility rules) → validate.py screen → ledger.py set
+              gets only: eligibility rules · question + MUSTs · saved page text
+              returns include / exclude + a quote as proof (quote must exist in the page)
+ reference.md: + "Screener rules" + "Eligibility rules" sections (fixed text, used by the echo check)
+ validate.py screen: + echo check · every source has a verdict · codes from config.json ·
+   confidence < 0.7 → keep · drop-rate alarm · step 7 proof quote exists
+ Cost: 2 judge calls per round (one per batch, not per source); same as the no-file option
```

Not changed: step 3 stays with the main Claude; the step-10 checker stays the built-in sub-agent
(whether it also uses judge.md is the user's open decision).
Checked in the Claude Code docs (2026-12-13): agent files live in `.claude/agents/`, are Markdown with
YAML settings, and support `tools`, `disallowedTools` and `omitClaudeMd`.

## B. Planned folder (names are proposals) — v1, history; superseded by B5 below

```
research/
├── SKILL.md
├── references/  brief-guide.md · prisma.md · search.md · sources.md
├── assets/      brief.md · ledger.schema.json · form.md · flow.md
├── agents/      brief-writer · screener · eligibility · extractor · checker
├── hooks/       guard_fetch · guard_form · on_stop
├── scripts/     brief_check · index · ledger · chase · fetch · extract · probe · check · verdict_check · flow
└── evals/       evals.json · known_answers.json
```

## C. Enforcement trace: every claim → the file that enforces it — v1, history; superseded by C5 below

Format: `SKILL.md step` → reads `reference` → fills `asset` → `script:check` enforces → on fail.
Exit codes for every script: 0 pass · 1 violations (listed, one per line: what's wrong, what's allowed) · 2 usage error.

```
SKILL.md
│
├─ 1 BRIEF ── agent brief-writer ── reads references/brief-guide.md ── fills assets/brief.md
│   └─ scripts/brief_check  <brief.md>
│        ├─ question: one line, ≤200 chars, ends with "?"
│        ├─ context: ≤3 lines
│        ├─ sub_questions: 2–4 entries, no nested list (one level only)
│        ├─ each sub-question has: done_when, eligibility (include/exclude), source_types, kind (what|how)
│        ├─ rejects opinion questions (pattern list: "should we", "is it a good idea", "best way")
│        └─ budget field present (searches per sub-question)
│        on 1 → brief-writer fixes, max 2 → else stop and report the list
│
├─ 2 PREVIOUS ── scripts/index lookup <brief.md>
│        ├─ per sub-question: reuse | recheck | new   (match on keywords + freshness of cited files/sources)
│        └─ writes carried-forward rows into the ledger as stage=previous
│        all reuse → skip to 11
│
├─ 3–8 PRISMA ── one ledger: scripts/ledger (schema assets/ledger.schema.json)
│   │   every row: id, sub_question, arm (A|B|previous), stage, status, reason_code, source_id
│   │   ledger enforces on every write:
│   │     ├─ stages only move forward: identified → screened → retrieved → eligible → included
│   │     ├─ any exclusion needs a reason_code from references/prisma.md's list
│   │     └─ exclusions record who: rule | model
│   │
│   ├─ 3 IDENTIFY A ── agent searches (references/search.md) ── every result → ledger add --arm A
│   ├─ 3 IDENTIFY B ── scripts/chase <included sources> ── links + references → ledger add --arm B
│   ├─ 4 REMOVE ───── scripts/ledger dedupe (normalized URL + content hash)
│   │                 scripts/ledger filter (rules from brief eligibility: version, date, domain)
│   ├─ 5 SCREEN ───── agent screener (cheap) reads snippets ── ledger screen <id> pass|exclude <reason>
│   ├─ 6 RETRIEVE ─── scripts/fetch <id>   ← the ONLY way to fetch
│   │                 ├─ https only, size/time caps, saves copy + sha256, ledger status=retrieved
│   │                 └─ failure → status=not_retrieved (counted)
│   │                 hooks/guard_fetch: blocks WebFetch/curl/wget not called through scripts/fetch
│   ├─ 7 ELIGIBLE ─── agent eligibility reads saved copy (references/sources.md, SIFT checks)
│   │                 ledger judge <id> include|exclude <reason>
│   └─ 8 EXTRACT ──── agent extractor (cheap) gives: claim, source_id, location (lines / selector)
│                     scripts/extract <source_id> <location>  ← copies the excerpt into assets/form.md row
│                     ├─ rejects a location outside the saved copy
│                     └─ hooks/guard_form: blocks direct writes to the excerpt column
│
├─ 9 PROVE ── for kind=how ── scripts/probe <command>
│        ├─ runs in sandbox, time cap, records command + output + sha256 in the form
│        └─ check later re-runs it and compares output
│
├─ 10 CHECK
│   ├─ hooks/on_stop: no researcher agent can finish while scripts/check fails
│   ├─ scripts/check <run>
│   │    ├─ brief_check passes
│   │    ├─ ledger counts add up per sub-question: identified − removed − excluded − not_retrieved = included
│   │    ├─ every exclusion has a reason_code
│   │    ├─ every form excerpt == saved copy at its location (byte match)
│   │    ├─ every sub-question: ≥1 included row OR "unknown" + how to close it
│   │    ├─ kind=how: probe output present and re-run matches
│   │    ├─ evidence-against field filled or "searched, none found" + its queries
│   │    └─ searches per sub-question ≤ brief budget
│   │    on 1 → back to the owning agent with the list, max 2, then report
│   └─ agent checker (strong) sees claim + its excerpts only → verdicts file
│        scripts/verdict_check: every claim has supported|not; any "not" → fail → owner fixes, max 2
│
└─ 11 RECORD
         scripts/flow <run> → PRISMA diagram from ledger counts (assets/flow.md)
         scripts/index add <run> → included AND excluded rows saved for reuse
         output to caller: answer per sub-question + unknowns + flow counts
```

## B5. Planned folder, version 5 (generated from A5; names are proposals)
Replaces section B (v1) for building. Anything A5 has not decided is marked OPEN with the review finding number.
```
research/                      ← the skill folder
├── SKILL.md                   workflow only (<500 lines): steps 1–11 as a checklist, gates, levels,
│                              stop rules, close everything closable; points to references
├── scripts/                   deterministic work, no judgment
│   ├── brief_check            brief rules (A4) + question contract + coverage (choice questions)
│   ├── ledger                 ONE locked, append-only writer · unique row IDs · route → level
│   ├── index                  previous research + freshness (expiry by kind + hash re-check)
│   ├── fetch                  the only way to fetch: fetch · save · hash
│   ├── chase                  arm B citation chasing
│   ├── extract                copies the quote ±1 paragraph from the saved copy
│   ├── screen_gate            fixed reason codes · keep if unsure · tier 0–1 protected · drop-rate alarm
│   ├── grid                   cells → questions · MUST cells first · drop rows · Σ score × weight
│   ├── check                  counts · quotes exist · floor · answer guards · checker gates (script wins)
│   ├── rule_conflict          tech outside the platform inventory → flagged
│   ├── probe                  sandbox runner with the probe limit
│   ├── flow                   flow diagram from ledger counts
│   └── report                 report.md: 4 levels + scored grid + hallucination counts
├── references/                read only when a step needs it (one level deep)
│   ├── levels.md              levels 1–3, triggers, hard cap
│   ├── tiers.md               what each tier means
│   ├── contract.md            the question contract, field by field
│   ├── grid.md                MUST / WANT, 0–5 × weight, 2nd order
│   └── security.md            the three security rules            OPEN (security items to research)
├── assets/
│   ├── tiers.json             source tiers (read by scripts)
│   ├── reason_codes.json      fixed screener codes
│   ├── ledger.schema.json     ledger row format
│   ├── brief.md               brief template
│   └── report.md              report template
└── evals/
    ├── evals.json             answer key: ~20 + 5 held back · type · known answer · source · pass rule
    ├── files/                 inputs the questions need
    └── baseline.json          plain-Claude scores, saved once

research-workspace/            NEXT to the skill folder: runs, ledgers, traces, saved pages

agents (screener · eligibility · extractor · checker · brief writer · search owner) and hooks:
  not part of the skill folder; packaged at plugin / project level      OPEN (review #27)
  search / answer owner                                                 OPEN (review #3)
platform/ · architecture-draft/: same structure, built later (build order).
platform rules file: lives in the project, not in a skill (every agent reads it).
```

## C5. Enforcement trace, version 5 (generated from A5): every rule → what enforces it
Replaces section C (v1) for building. Exit codes for every script: 0 pass · 1 violations (listed: what's wrong,
what's allowed) · 2 usage error / missing input.
```
0  PLATFORM RULES ── no rules file → platform skill first; nothing starts       [script: file present]
   ARCHITECTURE DRAFT ── MUSTs from rules file · WANTs with origin + weight · checklist fully marked
                         · 2nd-order column · budget / cap                      [script: brief_check, grid]
1  BRIEF ── brief_check <brief>
     ├─ A4 rules: question ≤200 chars · context ≤3 lines · 2–4 sub-questions · done-when ·
     │  eligibility · tiers needed                                               (fact / how questions)
     ├─ choice questions: question contract (decision · purpose · criteria with measure + origin ·
     │  answer type · done-when · boundaries) + coverage (every cell ↔ a question)
     │  how grid cells map to sub-questions and their cap                       OPEN (review #1, #2)
     ├─ CRITICAL → caller confirmation recorded
     └─ on 1 → fix, max 2 → ask the caller once
2  PREVIOUS ── index lookup · freshness (expiry by kind + hash) · reuse / recheck / new
     reuse key (version) and whether reused findings pass step 10               OPEN (review #14, #15)
3–8 one ledger ── ledger <cmd>   (only writer · lock · append-only · unique IDs)
     ├─ 3 IDENTIFY A  built-in web search · every result → ledger
     │                how results reach the ledger (agent vs hook)              OPEN (review #19)
     ├─ 3 IDENTIFY B  chase <included sources> → ledger            limit       OPEN (review #12)
     ├─ 4 REMOVE      ledger dedupe · ledger filter · tier tag from tiers.json
     ├─ 5 SCREEN      cheap agent → screen_gate: fixed codes · keep if unsure · tier 0–1 protected ·
     │                drop-rate alarm · dropped rows saved             numbers  OPEN (review #20)
     │                ledger route → LEVEL 1 / 2 / 3 · hard cap per question
     ├─ 6 RETRIEVE    fetch <id> (the only fetch) · level 1 cited only, levels 2–3 full text
     │                status for screened rows not fetched at level 1          OPEN (review #16)
     │                internal / private address block                         OPEN (review #8)
     ├─ 7 ELIGIBLE    agent judges full text · same origin_id = 1 source · level 3 primary check ·
     │                "proven in use" only with a matching reason      origin_id OPEN (review #26)
     └─ 8 EXTRACT     cheap agent gives location → extract copies quote ±1 paragraph
9  PROVE ── probe <cmd>: "how" only · sandbox (no network, no secrets) · probe limit → bigger = "spike needed"
     sandbox design                                                             OPEN (security items)
   STOP (script) after each round: answered · nothing new · budget spent · level 3 done
10 CHECK ── check <run>
     ├─ counts add up · every exclusion has a reason code · quotes exist in the saved copy
     ├─ FLOOR: cited source tier 0–2, saved + hashed, never a snippet · level recorded
     │  tier 2 alone vs "needs tier 0–1 support"                                OPEN (review #11)
     ├─ ANSWER GUARDS: every sentence → claim ID → saved quote · numbers / names / versions match
     ├─ CHECKER (isolated: claim + quote only) → fixed format + supporting words → script confirms ·
     │  script wins on mismatches
     │  checker sees claim, reader sees sentence                                OPEN (review #4)
     ├─ RULE CONFLICT: tech outside the inventory → reported
     ├─ close everything closable · open only with reason + what would settle it
     └─ fail → retract [ ] or re-source, never reword · max 2 → then REPORT (the run may end here;
        a stop hook must allow this exit, unlike v1's on_stop)
11 RECORD ── flow · index add · report: 4 levels + scored grid + hallucination counts → caller
ARCHITECT ── script totals Σ score × weight (MUSTs filtered; 2nd order shown, not totalled) ·
             ADR lists the rules it follows · may ask round ③
             when weights are locked                                            OPEN (review #22)
CODE ── commit / CI fitness-function scripts (rule enforcement point b)
```
**Not carried over from C (v1):** the opinion-question filter ("best way" rejected) blocks every choice
question (review #9); on_stop blocking every exit contradicts "max 2, then report" (review #13). The v1 probe
re-run match and evidence-against field are kept as v1 rules until the review fixes are decided (review #28).

## D. What no script can enforce (and what covers it instead)

| Claim | Why a script can't | Covered by |
|---|---|---|
| Sub-questions are the *right* ones | Quality, not form | checker reviews brief vs gap · evals (recall on known answers) |
| Screening / eligibility judgments are correct | Judgment | sample re-judged by checker · evals: exclusion accuracy |
| Evidence against is honest, not token | Judgment | checker · evals |
| Web researchers stay unbiased | Context control, not checkable after | brief-writer passes only neutral sub-questions (agent input, not the goal) |
| Searches were wide enough | Recall unknown at runtime | arm B + zero-count loop back · evals recall |
