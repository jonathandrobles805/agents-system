# Systems that vet sources and verify claims across multiple sources (2026-12-09)

## How this research was done (so it can be checked)

Open searches first, no author or system names. Then followed what they found. Code read by me in the cloned repos;
papers read through the fetch tool's extraction (asked for verbatim text; one paper was only partly covered).

| # | Search | Kept | Dropped (reason) |
|---|---|---|---|
| 1 | open source system verify claims against multiple web sources automatically github | Loki, ClaimCheck, Veracity, Contradiction-to-Consensus, Facts&Evidence | Truth Engine, AskVeracity, FactoidL (demos, no evaluation); aiFactCheck (knowledge-graph first, not our domain) |
| 2 | LLM retrieval evaluator grades retrieved documents relevance before answering | CRAG; LLM relevance-judgment studies (noted) | langchainrust grader (a re-implementation of CRAG) |
| 3 | source credibility assessment LLM agent web search reliability scoring | Yang & Menczer (LLM credibility ratings); SourceBench; web-search credibility study (noted) | — |
| 4 | automated fact-checking pipeline claim decomposition evidence retrieval verdict open source framework | Loki, ClaimCheck, Chen et al. (raw evidence) | Springer pipeline (closed corpus) |
| 5 | deep research agent conflicting sources resolution cross-verification architecture paper 2025 (extended) | DRNoise, DRAGged (CONFLICTS) | surveys (pointers only) |
| 6 | DRAGged … taxonomy | taxonomy confirmed | — |

Read in full: code of Loki `6e1ee9e`, ClaimCheck `4f218e8`, CRAG `de7c296`. Through the fetch tool: DRNoise, SourceBench
(first 100k of 125k characters), Yang & Menczer.
**Not read (coverage gap):** Veracity, Contradiction-to-Consensus, Facts&Evidence, Self-RAG (found via CRAG's README).

## What each system does

**Loki / OpenFactVerification (LibrAI, MBZUAI)** — `factcheck/__init__.py`
- Pipeline: decompose text into claims → check-worthiness → generate queries → retrieve evidence (top 3 per query,
  `serper_retriever.py:20`) → verify each claim against each evidence.
- Verifier labels every (claim, evidence) pair `SUPPORTS` / `REFUTES` / `IRRELEVANT`, with reasoning, as JSON
  (`chatgpt_prompt.py:101-133`); a failed parse is retried up to 3 times, then the pair defaults to `IRRELEVANT`
  (`ClaimVerify.py:73-81`).
- Verdict per claim is computed by code, not by the model: supports ÷ (supports + refutes) (`__init__.py:169`);
  1 = supported, 0 = refuted, anything between = "controversial" (`:206-208`).

**ClaimCheck (UT Arlington, small open models)** — `factchecker/factchecker.py`
- Plan web searches → retrieve + summarize → synthesize → maybe search again → judge.
- Hard limits in code: at most 2 search actions per plan (`:145-147`), at most 3 synthesis rounds (`:162`), stop if
  an action repeats (`:179`), verdict retried at most 3 times (`:190`).
- Verdict labels include "Conflicting Evidence/Cherrypicking" and "Not Enough Evidence" (`:226`).
- Synthesis prompt: use only recorded evidence; if insufficient, state what is missing (`evidence_synthesis.py`).

**CRAG (Corrective RAG)** — `scripts/CRAG_Inference.py:174-194, 240-258`
- A retrieval evaluator scores each document against the question.
- Two thresholds turn scores into 3 states by code: Correct (use the documents), Incorrect (discard, search the web
  instead), Ambiguous (combine both).
- Same idea as our rung routing: a score → a scripted action.

**DRNoise (benchmark, 2026)** — the strongest evidence on conflicts
- 100 tasks; one plausible conflicting document cut accuracy by 66–88 points for strong models.
- Agents often retrieved the true records but accepted the answer-shaped document without checking it.
- Generic "verify" prompt: 12 → 28/100. Specific prompts telling the agent to cross-check direct claims against
  record-level evidence: 64–67/100. Giving the underlying records directly: 91/100.
- Conclusion: verification must be a reconciliation step against primary records; prompting alone does not close it.

**DRAGged / CONFLICTS (Google Research)**
- Taxonomy of conflicts, each with its own correct behaviour: no conflict · complementary information · conflicting
  opinions or research outcomes · outdated information · misinformation.
- LLMs often fail to apply the type-specific behaviour; prompting them to reason explicitly about the conflict
  significantly improves responses.

**LLMs rating source credibility (Yang & Menczer)**
- LLMs agree with each other (ρ 0.79) but only moderately with human experts (ρ 0.50); partisan roles bias ratings.
- Authors: don't rely solely on LLMs for information curation.

**SourceBench**
- 8 source-quality metrics: content relevance, factual accuracy, objectivity (content); freshness, ownership
  accountability, author accountability, domain authority, layout clarity (page).
- Best-scoring system's sources overlapped least with Google's top results (~16%): the best sources are often not
  found by one keyword search.

## What this means for our design

| Finding | Change to our pipeline | Evidence strength |
|---|---|---|
| Every fact-checker labels each evidence piece SUPPORTS / REFUTES / IRRELEVANT and a script aggregates | Step 8: each excerpt gets a stance label; step 10 aggregates by script; "refutes" is recorded, not dropped | Loki, ClaimCheck code |
| One conflicting document breaks agents; prompts alone don't fix it; primary records do | Step 7 at L2: a reconciliation step that checks answer-like sources against primary records (tier 0–1) before anything is accepted | DRNoise numbers |
| Conflicts have types with different right answers | Step 5/7: label the conflict type (outdated → newest version wins; complementary → keep both; opinions → report both; misinformation → drop source) | DRAGged |
| Score → action thresholds by code | Confirms `ledger route` (rungs) | CRAG code |
| Hard loop limits in code | Confirms budget caps; add "stop if an action repeats" | ClaimCheck code |
| LLMs are weak, biased judges of source trust | Trust stays in tiers.json + track record (script), never an LLM rating alone | Yang & Menczer |
| Best sources aren't in the top results | Arm B (citation chasing) and more than one query per sub-question are necessary | SourceBench |
| Verdict "Not Enough Evidence" / "Conflicting" are first-class | Confirms L4 "unknown" and adds "conflicting" as its own outcome | ClaimCheck labels |
