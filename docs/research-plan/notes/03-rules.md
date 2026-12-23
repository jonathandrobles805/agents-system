# Research rules (from 01-breakdown and 02-references)

**Frame**
1. Write a brief before searching: question, decision it serves, done-when, out of scope, acceptable sources. Unclear? Ask first.
2. Cover every angle: perspectives, all hypotheses, how it works / what calls it / what tests it. Follow up one question at a time.
3. Set the budget by difficulty, enforced in code: simple = 1 agent, ≤10 calls; researcher ≤3 searches simple, ≤5 complex. Over limit = refused.

**Reuse**
4. Check existing research first. Reuse what holds; re-check when what it rests on changes.

**Delegate**
5. Each subagent gets objective, output format, tools, boundaries. Run in parallel, write to files, return a reference. No status chatter.

**Gather**
6. Wide, then narrow; assess after each search. Stop at: answerable, 3 agreeing sources, repeated results, or budget spent.
7. Use several kinds of source, primary first. Judge a source by what others say; trace claims to the origin; rank reliability separately.
8. Log every query, tool call and excluded source (with reason), with counts per stage.
9. Preserve each source: saved copy, exact version, pinned commit.
10. Extract the same way from every source. Score relevance 0–10, drop below cutoff; ≤10 pieces, ≤5 sources per answer.

**Prove**
11. Every claim points to exact evidence (quote + location, path:line, command + output). Cite only what was gathered; condense word for word.
12. A separate checker gets one verifiable claim plus its evidence → supported / not. A prompt rule is not verification.
13. Try to disprove: evidence for and against each hypothesis, sensitivity check, reproduce by running, second reviewer.

**Conclude**
14. "Not enough evidence" is an answer: name the gap and how to close it.
15. Confidence level; conclusion uses only the findings.

**Record**
16. Report with stage counts, index it, hand to the decider, link where the work is tracked.

**Measure**
17. ~20 real queries, judged on accuracy, citations, completeness, source quality, efficiency; human review; known-answer set; no-skill baseline; score = share of supported claims; tests for the tool.

---
**Coverage** · Breakdown: PRISMA 1,4,8,16 · SIFT 7 · ACH 2,13,15 · SE 1,4,9,10,13 · F1 1 · F2 2 · F3 4 · F4 3 · F5–F6 7,8 · F7 9 · F8 10 · F9 7,11 · F10 12,13 · F11 14,15 · F12 15 · F13 16 · F14 4 · F15 16 · F16 17.
References: Anthropic 1,3,5,6,7,12,17 · open_deep_research 1,3,6,8,11 · PaperQA2 10,11,14,17 · STORM 2,12,14 · deep-research 2,6,17 · gpt-researcher 7,11 · claim papers 12,17.

**Open decisions** · checker per file/claim/sampled (12) · budget by script or prompt (3) · questions from perspectives, goal or both (2) · relevance score before checker (10,12) · rejection log (8) · eval set (17).
