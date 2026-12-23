# Session notes (research skill)

**Method (user's 6 steps):** 1 breakdown → 2 references → 3 scenarios (second-order) → 4 ASCII options (time, tokens) → 5 conclusion → 6 HTML diagram + lock plan. Done: 1, 2. Now: before 3.

**Ground rules**
- No zi / project content in notes or as a source; it must not shape the design.
- Don't build anything until the plan is locked.
- Short over long.

**Files:** 04-end-to-end (STRONGEST PART: v1 pipeline · v2 = v1 + SIFT, with tiers, evidence, proof plan · v3 = v2 + Anthropic practices + security (wrapper = background records, not checks) · v4 = v3 simplified: start light, escalate on evidence (levels 1–3, hard caps, stop rules), retract-never-reword, primary-source check on conflict, report.md; backlog listed, incl. level-1 fast path (~6 → ~2 model calls, test in eval before adopting) · v4 update: question grid (criteria × options → script-generated questions; criteria = hard requirements from the codebase + ATAM checklist, each with measure + origin), close-everything-closable rule, lab vs doctor · enforcement trace (still v1) + what no script can enforce) · 01-breakdown (16 functions) · 02-references (Anthropic, open_deep_research, PaperQA2, STORM, deep-research, gpt-researcher, claim papers) · 03-rules (17 rules)

**Decided so far**
- Gather everything; cap only what the answer cites (rule 10 needs fixing).
- Output = an extraction form (claim, excerpt, location, source ID, relevance), not an essay.
- Model gives a location; a script copies the excerpt from the saved source, so nothing is thinned.
- Light references are fine if the file is complete; the guard is the form + script check against the brief's sub-questions.
- Brief first: sub-questions + done-when define "important".
- Team size by rule: independent sub-questions left after reuse → 0 = reuse, 1 = one researcher, 2–4 = one each.
- Cheap model gathers, strong model judges (lead and checker). Anthropic: Opus lead + Sonnet subagents; multi-agent ≈15× chat tokens.
- Review once: script (form, quotes exist, counts) → checker agent (support, hallucination, effort).
- Forms and rejected sources are saved and indexed for reuse.
- PRISMA = the internal pipeline: previous → identify (2 arms) → dedupe/rules [script] → screen [cheap model + reasons] → retrieve [script] → eligibility [model + reasons] → included → form → checker. Counts must add up.

- PRISMA in the skill: 11 steps (brief → previous → arm A search → arm B citation chasing → dedupe/rules → screen → retrieve → eligibility → extract → check → total + flow + index). One ledger tracks every record's stage. Agents: screener (cheap), eligibility judge, extractor (cheap), checker (strong). Assets: brief, ledger schema, form, flow template. Evals: recall on known answers, exclusion accuracy, counts valid.
- Maximize findings: cheap snippet screening → wide net; second arm → recall; zero counts → bounded loop back; reasons tune criteria; excluded sources saved too.

- End-to-end proposal (to test in step 3): gap in → 1 brief [agent+script] → 2 previous → 3–8 PRISMA ledger tagged by sub-question → 9 probe in sandbox for "how" → 10 check [hook+script+checker] → 11 record.
- Question ≤1 line/~200 chars + ≤3 lines context. Sub-questions 2–4, one level only; bigger = its own run.
- Research skill refines the question itself (step 1), even when another skill sends it. Script validates the brief; hooks only enforce.
- Hooks: can't finish while the check fails; can't fetch except through the script.
- "How" answered = codebase evidence + library/API evidence + probe output; otherwise "unknown" + how to close it.
- Anti-bias: compact code map only for brief writer + code researcher; web researchers get neutral sub-questions; checker sees claim + evidence only; evidence against is required.

- SIFT (user's token-light research) placed: Stop → 1 brief + 2 index · Investigate → tier gate in 4/5 (assets/tiers.json) · Coverage → snippet batch in 5 · Trace → chase in 3B + extract --window in 8.
- Corrections: tiers per subject (software: docs/repo/spec/RFC = tier 1); snippets decide, never cited; agreement can be an echo → trace origin, same origin = 1 source; "settled" = index + fresh or tier-1 agreement, not the model's call.
- Architecture vs over-strictness: FLOOR (scripts, only hard gates: ledger reasons, tier gate, cited source saved + hashed, quote exists, counts) + LADDER on signals: L0 reuse · L1 snippets agree → fetch only cited · L2 conflict/missing number → full + window + trace · L3 unknown sole source/how → lateral, probe, ACH · L4 unknown + how to close. Depth never fails a run. Ledger records each sub-question's rung.

- Architecture DRAFT (future skill, spec later): owns decision, purpose, criteria, candidate options, open questions. Internal sources only (code map, ARCHITECTURE.md, ADRs, CLAUDE.md, fitness functions, research index) = its own internal research via the codebase arm; model knowledge = hypotheses only; every external fact → research. Research = lab (fills the grid, never picks); architect = doctor (decides, writes ADR).

**Open**
- PRISMA proves what was vetted, not recall → needs a known-answer eval.
- Query log: keep only if it serves reproducibility (it's not from Anthropic).
- Rule-file updates pending: rule 10 caps, method rows (PRISMA, SIFT, ACH, spike).
- Open decisions in 03-rules.
