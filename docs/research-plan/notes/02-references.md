# Research, step 2: working systems that do research, and what to take from each

Read 2026-12-03 and 2026-12-04. Repos cloned and read at the commit given; `path:line` is at that commit. Blog and
paper claims are paraphrased from the page.

## 1. Anthropic, multi-agent research system (engineering blog, June 2025)

- **Shape:** a lead agent plans, saves its plan to memory, spawns subagents in parallel, decides whether more research
  is needed, then hands findings to a separate **CitationAgent** that finds the exact place in the source supporting
  each claim.
- **Subagent brief:** objective, output format, guidance on tools and sources, clear boundaries. Vague briefs caused
  duplicated searches and gaps.
- **Effort scaling in the prompt:** simple fact = 1 agent, 3–10 tool calls; comparison = 2–4 subagents, 10–15 calls
  each; complex = 10+ subagents. "Start wide, then narrow down."
- **Context:** subagents write output to external storage and pass back light references, not full text.
- **Evaluation:** ~20 real queries were enough to see large effects; one LLM judge call, rubric = factual accuracy,
  citation accuracy, completeness, source quality, tool efficiency; humans caught what the judge missed (source
  selection bias, hallucination); judge the end state, not each step.
- **Failure modes seen:** 50 subagents for a simple query, searching endlessly for sources that do not exist,
  continuing after enough was found, SEO content farms chosen over primary sources (fixed with source-quality
  heuristics in the prompt).
- **Take:** brief format; effort table; a *separate* citation/verification pass; parallel subagents writing to files;
  the 20-query eval; source-quality rules.

## 2. LangChain open_deep_research @ `1b7d2e8`

- **Shape:** clarify with user → write a research brief (the "north star") → supervisor with three tools
  (`ConductResearch`, `ResearchComplete`, `think_tool`) → researchers in a tool loop → **compress** each researcher's
  findings → final report. `src/open_deep_research/deep_researcher.py:178-365`.
- **Budgets enforced in code, not prompt:** supervisor iterations (`deep_researcher.py:247`); parallel units capped,
  overflow calls get an error message back (`:291-318`); researcher tool-call cap (`:492`).
- **Researcher stop rules in the prompt** (`prompts.py:164-174`): 2–3 searches for simple, 5 max for complex; stop
  when it can answer, has 3+ relevant sources, or the last 2 searches returned the same thing. Reflect after every
  search with `think_tool` (`:176-182`).
- **Compression** (`prompts.py:186-219`): keep every relevant statement verbatim, keep every source, list the queries
  made. Citations are prompt-only; nothing checks them.
- **Take:** code-enforced budgets with a clear refusal message; the stop rules; "list the queries and tool calls
  made" as a record of what was searched; a brief tied to the user's decision. **Leave:** prompt-only citations.

## 3. FutureHouse PaperQA2 @ `c692d0d` (Apache-2.0)

- **Shape:** an agent with tools `PaperSearch`, `GatherEvidence`, `GenerateAnswer`, `Complete`
  (`src/paperqa/agents/tools.py:109-405`).
- **Evidence is scored for relevance:** each excerpt is summarised against the question with a 0–10
  `relevance_score`; an excerpt with nothing relevant gets an empty summary and 0 (`prompts.py:108-118`). Only
  evidence at or above the cutoff is used (`settings.py:106`, default 1); at most 10 pieces gathered (`evidence_k`),
  at most 5 sources in an answer (`answer_max_sources`).
- **Answer rules** (`prompts.py`, `qa_prompt`): cite only keys from the gathered context; when the context is
  insufficient, answer with a fixed phrase, "I cannot answer".
- **Eval:** LitQA2, 248 multiple-choice questions whose answers sit in a paper's body, not its abstract, ideally in
  only one paper (paper arXiv 2409.13740).
- **Take:** a relevance score per piece of evidence (a cheap "does this support the claim" step); an explicit
  cannot-answer result; cite only what was gathered; known-answer eval built so the answer cannot be guessed.

## 4. Stanford STORM @ `fb951af`

- **Shape:** pre-writing (research + outline) then writing. Research quality comes from **asking good questions**.
- **Perspectives:** find related topics, then generate a set of editor personas, each with its own focus
  (`knowledge_storm/storm_wiki/modules/persona_generator.py:56`).
- **Simulated conversation:** a writer with a persona asks one question at a time, never repeating; a grounded expert
  turns it into search queries and answers (`knowledge_curation.py:25`, `:139-176`).
- **Expert rule:** every sentence supported by gathered information, or say it cannot answer and name the gap
  (`knowledge_curation.py:167-169`). Prompt-only.
- **Take:** perspectives as the method for deriving questions (F2 in the breakdown); follow-up questions from
  answers. **Leave:** prompt-only support checks.

## 5. dzhng/deep-research @ `1f8f3e2` (559 lines of TypeScript)

- **Shape:** recursive breadth × depth. Each level generates queries, extracts "learnings" and follow-up questions
  from search results, and passes them down (`src/deep-research.ts:49-115`, `:178-208`). No citation checks.
- **Take:** the smallest working baseline; good for a "without the skill" comparison. **Leave:** everything about
  evidence.

## 6. gpt-researcher @ `38bfe68`

- **Shape:** one initial search, then an LLM plans sub-queries from those results
  (`gpt_researcher/skills/researcher.py:86-110`); scrape; an LLM curator ranks sources for reliability
  (`gpt_researcher/skills/curator.py:99`); write the report.
- **References:** appended from every visited URL, not from what the report cites
  (`gpt_researcher/actions/markdown_processing.py:105`). No step checks a claim against its source.
- **Take:** source ranking as a separate step. **Leave:** a reference list built from visits: it is not evidence
  that a source was used.

## 7. Claim verification research (papers)

- **FActScore / SAFE / VeriScore**: split text into atomic claims → retrieve evidence per claim → verify each claim
  against the evidence. VeriScore extracts only *verifiable* claims, because the others inflate or deflate the score
  (arXiv 2406.19276; code github.com/Yixiao-Song/VeriScore).
- **Take:** the design of a claim-checker (one claim + only its cited evidence, fresh context) and of a quality
  metric (share of supported claims, verifiable claims only).

## Cross-check: who verifies at runtime that a source supports a claim?

| System | Support checked at runtime? | How |
|---|---|---|
| Anthropic Research | yes | separate CitationAgent locates the supporting span |
| PaperQA2 | partly | relevance score per excerpt; answer may cite only gathered context |
| STORM | no | prompt rule only |
| open_deep_research | no | prompt rule only |
| gpt-researcher | no | sources ranked, claims not checked |
| dzhng/deep-research | no | none |

Only Anthropic's system checks support with a separate step; PaperQA2 comes closest among the open ones.

## Open points to carry into step 3 (scenarios)

1. Separate verification pass: a claim-checker agent per file, per claim, or sampled?
2. Budgets: per-researcher tool-call cap enforced by script (open_deep_research) or by prompt (Anthropic)?
3. Question derivation: perspectives (STORM) vs goal-driven vs both.
4. Evidence relevance score (PaperQA2) as a cheap first filter before a claim-checker.
5. Record what was searched and rejected (PRISMA, open_deep_research's query list).
6. Eval: 20 real queries (Anthropic) + known-answer set built like LitQA2.
