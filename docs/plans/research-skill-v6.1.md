# 07 · Build spec: research skill v6.1, lean (17 files; v6 had 15)

> Copy of v6 (07-build-spec-v6.md, unchanged). Only lines and sections marked `← v6.1` differ. Checked on
> 2026-12-13 against the Claude Code, Anthropic, OWASP and GitHub docs and the kit's own code.

Source of truth for building. It packages **04-end-to-end.md section A6 (v6)** into 17 files. ← v6.1
Every gate kept from A6 maps to a file and a command (see §5, coverage). ← v6.1
Left out of A6 on purpose: token meter · plugin packaging (the kit's install.sh installs agents and hooks) · ← v6.1
20 eval questions (start with 5) · the ADR CI check (belongs to the architecture skill). ← v6.1
Decisions behind this packaging (2026-12-13): ~50 planned files → 14 · 14 scripts → 7 · 4 role agents →
Claude following SKILL.md · checker = its own read-only agent file, verdict saved by a hook ← v6.1 · token meter
dropped (cost not a concern) · tests and evals outside the shipped skill.
Update 2026-12-13 (approved): + file 15, `.claude/agents/judge.md`, an independent read-only judge for
steps 5 and 7 (see 04 · "v6 update: independent judge"). Lines added for it are marked `← +judge`.

---

## 1. The 17 files ← v6.1

```
research-skill/
├── research/                       THE SKILL (ships · Claude loads it) · 12 files
│   ├── SKILL.md                    workflow, gates, levels, stop rules (<500 lines)
│   ├── reference.md                rules, read only when needed (TOC at top)
│   ├── scripts/
│   │   ├── ledger.py     (see #3)  record · counts · level routing
│   │   ├── index.py                past research · freshness
│   │   ├── fetch.py                safe fetch · citation chasing
│   │   ├── extract.py              exact quote from the saved copy
│   │   ├── grid.py                 choice grid · caps · weighted totals
│   │   ├── validate.py             every yes/no gate
│   │   └── probe.py                sandbox runner
│   └── assets/
│       ├── config.json             every number · tiers · reason codes
│       ├── brief_template.md       the step 1 form (question contract)
│       └── report_template.md      the report.md shape
├── tests/test_scripts.py           DEV ONLY: every gate blocks a bad input + coverage check
├── evals/evals.json                DEV ONLY: 3 known-answer questions + baseline
├── .claude/agents/judge.md         judge for steps 5 + 7 · read-only · fresh   ← +judge
├── .claude/agents/checker.md       checker for step 10 · read-only · fresh ← v6.1
├── hooks (project settings)        log searches · save verdicts ← v6.1
└── runs/<run-id>/                  created at run time: ledger.jsonl · pages/ · trace ·
                                    check_input.json · verdicts.json · report.md
```

| # | File | What it does | Commands / sections | Serves |
|---|---|---|---|---|
| 1 | **SKILL.md** | The workflow Claude follows: steps 1–11, when to call each script, levels, stop rules, close everything closable, retract-never-reword, how to launch the checker | — | the whole pipeline |
| 2 | **reference.md** | One rulebook: source tiers · level rules · question contract · grid + 0–5 rubric · quality checklist · security rules · the fixed CHECKER instructions · fixed SCREENER and ELIGIBILITY rules for the judge ← +judge | TOC: Tiers · Levels · Contract · Grid · Security · Checker · Screener · Eligibility | SIFT · PRISMA · Kepner-Tregoe · GRADE |
| 3 | **ledger.py** ✓ | The only writer of the run record. The "built" copy was not found on this machine: locate it or rebuild it ← v6.1. Append-only, locked, forward-only statuses, reasons required, counts must add up | `init` `add` `set` `show` `counts` ✓ · `route` (to build) | PRISMA flow |
| 4 | **index.py** | Past research across runs; freshness by kind; version in the reuse key; excerpt hash re-check | `lookup` `add` `expire` | PRISMA "previous studies" |
| 5 | **fetch.py** | The only fetch: https only, resolves the host once, blocks loopback / private / link-local / metadata addresses, follows redirects by hand and re-checks every hop, caps size and time; WebFetch is removed from the agents ← v6.1; saves + hashes, records in the ledger itself. Chase = arm B | `fetch <url>` `chase <row>` | PRISMA retrieval + other methods · SIFT Trace · security |
| 6 | **extract.py** | Copies the exact text at a location from the saved copy, ±1 paragraph; rejects locations outside the copy. The judge gives the location, so the main Claude never opens the raw page ← v6.1 | `quote <page> <location>` | anti-hallucination |
| 7 | **grid.py** | Checks grid caps; MUST cells first (fail → option dropped; unknown → unverified, cannot win); locks weights before round ②; Σ score × weight; 2nd order shown, not totalled | `check` `lock` `score` | Kepner-Tregoe · choice path |
| 8 | **validate.py** | All yes/no gates. `brief`: contract + coverage + origins. `screen`: fixed codes, keep-if-unsure, drop-rate alarm. `answer`: claim IDs, quote exists, numbers/names match, floor, rule conflict, builds check_input.json (question + claims + quotes ← v6.1), verifies verdicts. `final`: counts add up, trace vs ledger, builds report.md | `brief` `screen` `answer` `verdicts` `final` | all gates |
| 9 | **probe.py** | Runs a small probe in a sandbox: no network, no secrets (empty environment, home folder unreadable, refuses to run when no sandbox is available ← v6.1), one small file, time limit; records command + exit code + key output line | `run <file>` | proof by running · security |
| 10 | **config.json** | Every number (caps, searches, thresholds, expiries, lock timeout) + source tiers + reason codes. Scripts read it; no number lives in a script | — | one place to tune |
| 11 | **brief_template.md** | The form for step 1: type · sub-questions · done-when · criteria (measure + origin) · answer type · boundaries · CRITICAL flag | — | vague → measurable |
| 12 | **report_template.md** | report.md shape: answer · per sub-question · per source · per excerpt · scored grid · counts · hallucination counts | — | output |
| 13 | **tests/test_scripts.py** | Every gate gets a bad input it must block; coverage check: every gate in §5 has a working command | — | proves the scripts |
| 14 | **evals/evals.json** | 5 questions to start (fact · complete list · how · common wrong belief · no answer exists ← v6.1) with known answers + baseline scores; grows only when needed | — | proves the skill |
| 15 | **.claude/agents/judge.md** ← +judge | Independent judge for step 5 (screen) and step 7 (eligibility). Settings: tools Read only; WebSearch, WebFetch, Bash, Write, Edit blocked; omitClaudeMd true. Gets only the role rules (from reference.md) + question + MUSTs + sources; returns JSON + its rules repeated word for word | — | v4's separate [agent] · security (prompt injection) |
| 16 | **.claude/agents/checker.md** ← v6.1 | Independent checker for step 10: tools Read only, omitClaudeMd true. Reads one script-built file (question, claims, quotes); says whether each quote supports its claim, and whether the claims answer the whole question | — | the built-in agent gets every tool and loads CLAUDE.md |
| 17 | **hooks** ← v6.1 | PostToolUse on WebSearch writes every result to the trace · SubagentStop on judge and checker saves their verdict, so the main Claude never writes it · an unchecked or failed run cannot be registered | — | gates Claude could skip or write itself |

### Where each file lives in the kit ← v6.1
The kit is JavaScript with zero dependencies (decision 0007), so nothing is added in Python. The names above are
kept for reading; this is what gets built or reused.

| Plan file | In the kit | State |
|---|---|---|
| SKILL.md, reference.md | `kit/skills/zi-research/` | exists, extend |
| fetch.py | `kit/skills/zi-research/scripts/fetch.js` | exists |
| index.py | `kit lane index` (`lane.js`) | exists, extend |
| extract.py, validate.py | `validate_docs.js` + `check_claims.js` | exists + new |
| checker.md + its hook | `kit/agents/claim-checker.md` | new, build first |
| probe.py | on top of `sandbox.js` | later |
| ledger.py, judge.md, grid.py | none | only if the evals or real use show a need |

---

## 2. The pipeline

```
 BEFORE RESEARCH  (separate skills, built later)
 ┌────────────────────────────────────────────────────────────────────────────┐
 │ PLATFORM (once)     properties → fit check → PLATFORM RULES (approved)     │
 │ ARCHITECTURE DRAFT  purpose · MUSTs from rules · WANTs + weights ·         │
 │ (choice questions)  options → GRID   (until built: the caller fills it)    │
 └─────────────────────────────────────┬──────────────────────────────────────┘
                                       │ question (+ grid) · optional CRITICAL
 ┌─────────────────────────────────────▼──────────────────────────────────────┐
 │ 1  BRIEF     Claude + validate.py brief                                    │
 │              brief_template.md: ≤200 chars · 2–4 sub-questions ·           │
 │              done-when · criteria (measure + origin) · tiers needed        │
 │              choice → grid.py check: ≤4 options · ≤20 cells · ≤8 MUSTs ·   │
 │              weights locked · MUST cells first                             │
 │              fail → fix ≤2 → ask the caller · CRITICAL → caller confirms   │
 │              platform rules file: needed for CHOICE questions only         │ ← v6.1
 │              ■ NOTHING BELOW STARTS UNTIL THIS PASSES                      │ ← v6.1
 ├────────────────────────────────────────────────────────────────────────────┤
 │ 2  PREVIOUS  index.py        reuse if in index + fresh + same version      │ ← v6.1
 │              only checked answers are in the index                         │ ← v6.1
 ├────────────────────────────────────────────────────────────────────────────┤
 │ 3  SEARCH    Claude          built-in web search · broad → narrow          │
 │              fetch.py chase  arm B · depth 1 · ≤10 links                   │
 │              hook            every result recorded, not by Claude          │ ← v6.1
 │ 4  REMOVE    ledger.py       duplicates · rule filters · tier              │
 │ 5  SCREEN    judge (fresh, read-only) ← +judge                             │ ← v6.1
 │              title + domain only: search returns no snippet per result     │ ← v6.1
 │              + validate.py screen   echo · fixed codes · keep if unsure    │
 │              ledger.py route → LEVEL 1; routed again after step 8          │ ← v6.1
 │                L1  1 round · ≤3 searches · best TWO sources quoted         │ ← v6.1
 │                L2  +1 round · +3 searches · follow links · 2 origins       │ ← v6.1
 │                L3  +1 round · +2 searches · primary source or probe        │ ← v6.1
 │                up only if: no tier 0–1 · quotes disagree · one source      │
 │                for a CRITICAL claim · cap: 3 levels · 8 searches           │
 │ 6  FETCH     fetch.py        https · every redirect re-checked · hash      │ ← v6.1
 │ 7  ELIGIBLE  judge (fresh, read-only) ← +judge                             │
 │              criteria · same origin = 1 · proven in use · proof quote      │ ← v6.1
 │              gives the quote's place; main Claude never opens the page     │ ← v6.1
 │              + validate.py screen → ledger.py set                          │
 │ 8  QUOTE     extract.py      exact text ±1 paragraph                       │ ← v6.1
 │              ledger.py route → quotes disagree / one source → level up     │ ← v6.1
 │ 9  PROBE     probe.py        "how" only · sandbox · bigger → spike         │
 ├────────────────────────────────────────────────────────────────────────────┤
 │    STOP      answered · nothing new · 8 searches · level 3 done            │
 ├────────────────────────────────────────────────────────────────────────────┤
 │ 10 CHECK     validate.py answer    claim IDs · quotes · numbers / names    │
 │                                    · floor · rule conflict                 │
 │              checker (read-only)   question + claims + quotes only:        │ ← v6.1
 │                                    supported? all of it answered?          │ ← v6.1
 │              hook                  saves the verdict, not Claude           │ ← v6.1
 │              validate.py verdicts  supporting words · coverage · complete  │ ← v6.1
 │              fail → retract [ ] or re-source · max 2 → report              │
 │              unknown needs why + what settles it · CRITICAL → human        │
 ├────────────────────────────────────────────────────────────────────────────┤
 │ 11 REPORT    validate.py final + grid.py score → report.md                 │
 │              answer from verified claims · sources · counts                │
 │              index.py add    refused without a passing verdict             │ ← v6.1
 └─────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
                 architect decides (choice) · caller uses the answer

 Read at every step:  reference.md (rules) · config.json (numbers)
 Dev only:            tests/test_scripts.py · evals/evals.json
```

---

## 3. One question, start to finish

Question: "Which Claude Code hook events can block a tool call?" (answers below are placeholders;
research finds the real ones)

```
1 BRIEF    Claude fills brief_template.md: type fact · q1 "which hook events exist?" ·
           q2 "which can block a tool call, and how?" · done-when: list + tier 0–1 quote each
           ▶ validate.py brief → all fields filled ✓
2 PREVIOUS ▶ index.py lookup → nothing fresh for this version → research q1, q2
3 SEARCH   3 queries (level 1) ▶ hook records all 12 results ← v6.1
4 REMOVE   ▶ ledger.py: 4 duplicates removed · tiers from config.json (official docs = 1)
5 SCREEN   judge keeps/drops with codes ▶ validate.py screen ✓ (echo + codes)   ← +judge
           ▶ ledger.py route → LEVEL 1 to start ← v6.1
6 FETCH    ▶ fetch.py fetch <official docs page> → https ✓ · not internal ✓ · saved + hashed
7 ELIGIBLE judge reads the saved page → include + proof quote ▶ validate.py screen
           → ledger.py set … included   ← +judge
8 QUOTE    judge: "paragraph 4" ▶ extract.py quote → exact text ±1 paragraph ← v6.1
           ▶ ledger.py route again: two sources agree → stay at LEVEL 1 ← v6.1
9 PROBE    skipped (not a "how" question)
  STOP     answered ✓
10 CHECK   claims C1, C2 with quote IDs ▶ validate.py answer ✓ (IDs, quotes, names, floor)
           ▶ validate.py writes check_input.json (question + claims + quotes only) ← v6.1
           checker agent → a hook saves verdicts.json (supporting words + "complete?") ← v6.1
             "complete?" catches an answer naming only PreToolUse when PermissionRequest can ← v6.1
             also deny: every quote is real, but the list is not whole ← v6.1
           ▶ validate.py verdicts: words in quote ✓ · cover the claim ✓ · complete ✓ ← v6.1
11 REPORT  ▶ validate.py final: counts add up ✓ · trace vs ledger ✓ → report.md
           (answer = C1 + C2 word for word) ▶ index.py add
```
Choice question: same path once per option; grid.py check before step 2, grid.py score at step 11.

---

## 4. The independent checker (own agent file + hook) ← v6.1, section rewritten

1. **Own agent file:** `checker.md` has `tools: Read` and `omitClaudeMd: true`. The built-in general-purpose agent
   is not used: the docs say it gets every tool available to subagents, and loads CLAUDE.md and git status.
2. **The verdict is saved by a hook, not by Claude:** SubagentStop gives a script the agent's name and its final
   message. The script checks the format and writes the verdict. Direct edits to the verdict folder are blocked.
   (v6 used an echo check, which only proves that someone copied the text.)
3. **Proof-carrying verdicts (as in v6):** "supported" counts only if the checker lists supporting words that exist
   in the evidence; the script wins on any mismatch.
4. **Complete?** The checker also sees the question and says what is missing from the answer.
5. **Bound to the file:** the verdict holds the hash of the file it judged; any later edit needs a new check.

Limit: this stops skipping and accidental faking. It does not stop a deliberate attack by an agent with Bash.

---

## 5. Coverage: every v6 gate → file + command

| Gate / rule (A6) | File · command | Proven by |
|---|---|---|
| Rules file present before a CHOICE question ← v6.1 | validate.py brief | test |
| Question contract + coverage + origins | validate.py brief | test |
| Grid caps · MUST-first · unverified MUST · weights locked · Σ score × weight | grid.py check / lock / score | test + eval (choice) |
| Reuse key with version · freshness · excerpt hash | index.py lookup / expire | test |
| Only checked answers can be reused ← v6.1 | index.py add (needs a passing verdict) | test |
| Crash: finished sub-questions are kept, the rest resume ← v6.1 | index.py lookup | test: crash |
| Every search logged ← v6.1 | PostToolUse hook | test |
| Append-only · lock · forward-only · reasons · counts · not_needed | ledger.py | test (the 13 passing tests were not found) ← v6.1 |
| Level routing · triggers · caps · script conflict trigger | ledger.py route | test |
| Fetch guard (https, internal addresses, resolve once, every redirect, size + time) ← v6.1 | fetch.py fetch | test + attack test |
| Chase limit (depth 1, ≤10 links) | fetch.py chase | test |
| Tier 1 = maintainers only: a GitHub comment is tier 2 unless the API says OWNER, MEMBER or COLLABORATOR ← v6.1 | config.json + ledger.py add | test + attack test |
| Screener gates (codes, keep-if-unsure, drop-rate alarm) | validate.py screen | test |
| Judge independence for steps 5 + 7 (read-only tools · echo · proof quote) ← +judge | judge.md + validate.py screen | test + attack test: page tells the judge to search / run |
| Exact quote ±1 paragraph · location inside the copy | extract.py quote | test |
| Probe limit · sandbox | probe.py run | test + attack test |
| Answer guards · floor · rule conflict | validate.py answer | test + eval |
| Checker isolation (own agent · hook-saved verdict · proof-carrying · complete) ← v6.1 | checker.md + hook + validate.py verdicts | test |
| Max 2 retries → report (reported_failed) | validate.py final | test |
| Answer assembled from verified claims · report · hallucination counts · trace vs ledger | validate.py final | test + eval |
| Missing file → exit 2 naming it | every script | test |
| Every number from config.json | every script | coverage check |

---

## 6. config.json (contents)

limits (from limits.json): options 2–4 · WANTs ≥2 · WANT + 2nd-order cells ≤20 · MUSTs ≤8 · searches at most 8 per sub-question ← v6.1 ·
levels / rounds 3 / 3 · level 1 = 3 searches · level 2 = +3, level 3 = +2 ← v6.1 · new sub-questions ≤2 · chase depth 1, ≤10 links ·
keep if confidence < 0.7 · drop-rate alarm > 90% or 0% · expiry: versions / prices 7 · docs / APIs 90 ·
principles / books 365 days · retries 2 · lock timeout 10 s ·
question ≤200 characters · sub-questions 2–4 · probe time limit · re-screen once at most, and the 0% alarm only
from 8 results up ← v6.1.
tiers (A2 + A6): 0 our code at a pinned commit or run · 1 versioned official docs, specs / RFCs, changelogs,
language references, package registries, and repo text written by the project's maintainers · 2 maintainer and
engineering blogs, voted Stack Overflow, arXiv, issues / comments by others (needs tier 0–1 support to decide) ·
3 SEO tutorials, AI-made sites, unknown authors (never the only source).
reason codes: a fixed list, written at build time from A4/A6 (screen, removal, eligibility, retrieval).

---

## 7. Final review of this packaging (what was checked, what is left)

**Checked against A6:** every gate kept from A6 has a row in §5; what was left out is listed at the top ← v6.1. The 14 old
scripts map to 7 (token meter dropped by the user's choice). PRISMA boxes: previous → index.py; identification
A/B → search + fetch.py chase; removal → ledger.py; screening → validate.py screen; retrieval → fetch.py;
eligibility → Claude + ledger.py; included / total → ledger.py counts + validate.py final. SIFT: Stop → brief;
Investigate → tiers + floor; Find → search + chase; Trace → chase + level 3 primary source. ACH: backlog (A4).

**Honest trade-offs of the lean packaging:**
1. One Claude plays search, screen and eligibility instead of separate agents; scripts gate every step. If the
   evals show errors, a fresh sub-agent is added the same no-file way.
   → Resolved 2026-12-13 ← +judge: screen (5) and eligibility (7) now go to judge.md (read-only, fresh);
   search (3) stays with the main Claude.
2. Search results are logged by a hook; validate.py final compares that trace with the ledger. ← v6.1
3. Checker isolation comes from its own read-only agent file and a hook-saved verdict. ← v6.1 A
   subtle wrong judgment of meaning remains possible in any setup; the evals measure it.

**Still open:** the threat model (security design) runs before fetch.py and probe.py are built · exact sub-agent
tool name confirmed in the docs at build time · reason-code list written at build time.

---

## 8. Build order ← v6.1, reordered: measure first, smallest useful skill first

1. 5 eval questions + baseline (plain Claude).
2. Researcher fixed to use the safe fetch; checker.md + its hook + "no passing verdict, no registration"; tests.
3. Run the 5 questions with the skill and compare. **Start using the skill here.**
4. Then only what real use or the evals show is missing, one at a time, each with tests: search hook + ledger +
   levels → judge.md → probe.py (after its threat model) → grid.py (needs the architecture skill).
