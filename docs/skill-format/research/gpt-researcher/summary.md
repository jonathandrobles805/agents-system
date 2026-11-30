# gpt-researcher @ 38bfe68: summary

This study covers `gpt_researcher/`, `multi_agents/`, `deep_agents/`, `evals/` and `skills/` of <https://github.com/assafelovic/gpt-researcher> at commit `38bfe6814ef48dd9b8787b5f851a3c18236848ef`. Frontend, backend, terraform and Docker were out of scope. `backend/report_type/detailed_report/detailed_report.py` was read only where it is the sole orchestrator of detailed reports. The study describes gpt-researcher alone and does not map it to our kit.

Seven independent agents each read one area; none ran the repo's code. Every claim in the area files cites `path:lines @ 38bfe68`. The area files hold the detail:

| Area | File |
|---|---|
| Planning and query splitting | [planning.md](planning.md) |
| Retrieval and source curation | [retrieval.md](retrieval.md) |
| Depth levels, deep research, deep_agents | [depth.md](depth.md) |
| Reviewer and fact-checking (multi_agents) | [review.md](review.md) |
| Citations and report writing | [report.md](report.md) |
| Evals | [evals.md](evals.md) |
| `skills/` package | [skills.md](skills.md) |

`report.md` was written by the coordinating session from the agent's returned text, unchanged, because the harness blocked that agent's own write.

## Findings across areas

1. **The pipeline:**
   - plan sub-queries (one LLM call, `MAX_ITERATIONS` = 3);
   - search each sub-query on every retriever (5 results each);
   - deduplicate URLs, scrape them, and filter chunks (BM25 by default);
   - write the report in one streamed LLM call.

   In detail: [planning.md](planning.md), [retrieval.md](retrieval.md), [report.md](report.md).
2. **Planning sees one initial search.** The first retriever's raw results go into the planning prompt. Counts are requested in prompts but never enforced in code ([planning.md](planning.md)).
3. **Depth means a recursive tree.** The `deep` report type recurses with breadth halving each level; only the goal and follow-up questions pass down, not the learnings. `detailed_report` instead splits into subtopics ([depth.md](depth.md)).
4. **Nothing verifies claims or citations at runtime:**
   - Citations are prompt-only.
   - The multi_agents fact-checker never sees the sources.
   - The reviewer checks only the user's guidelines, and it is off in the shipped `task.json`.
   - Loop caps force-accept the draft.

   Claim checks exist only offline, in `evals/` ([review.md](review.md), [report.md](report.md), [evals.md](evals.md)).
5. **References can overclaim.** The code-built list is every *visited* URL, not every cited one, and `visited_urls` counts attempted fetches, not successful ones ([report.md](report.md), [retrieval.md](retrieval.md)).
6. **Evals measure accuracy, hallucination, quality and context filtering.** The context-filter benchmark is the only one whose result changed a library default (`CONTEXT_FILTER=auto`) ([evals.md](evals.md)).
7. **Self-reported benchmarks need care.** The DeepResearch Bench edge (RACE 0.512 vs 0.503) was measured on a flat agent, not the shipped design. Two committed but unreported runs show gpt-researcher behind the baseline on recency and breadth ([depth.md](depth.md)).
8. **The `skills/` package is a 12-line stub** with no invocation contract. `gpt_researcher/skills/` is unrelated: it holds the internal Python components ([skills.md](skills.md)).

## Claims the coordinator re-checked against the clone

| Claim | Evidence @ 38bfe68 | Result |
|---|---|---|
| The reviewer is off in the shipped task | `multi_agents/task.json:11` has `"follow_guidelines": false`; `multi_agents/agents/reviewer.py:31,37` say "return None" | confirmed |
| The planning search uses only the first retriever | `gpt_researcher/skills/researcher.py:70` (`self.researcher.retrievers[0]`) | confirmed |
| A worded INCORRECT grade is counted as CORRECT | `evals/simple_evals/simpleqa_eval.py:97` puts "CORRECT" first in `CHOICE_STRINGS`; the fallback at `:166-168` returns the first substring match | confirmed by reading; not run |
| SimpleQA data is fetched remotely and sampled with no seed | `evals/simple_evals/simpleqa_eval.py:107-116` | confirmed |
| Deep research passes only the goal and follow-ups down | `gpt_researcher/skills/deep_research.py:552-564` | confirmed |
| `filter_urls` (excluded domains) is never called | defined at `gpt_researcher/actions/web_scraping.py:60`; no call site under `gpt_researcher/` | confirmed |
| The scraper runs `pip install` at runtime | `gpt_researcher/scraper/scraper.py:219` | confirmed |
| `add_references` takes `visited_urls` | `gpt_researcher/actions/markdown_processing.py:105` | confirmed |
| Default `SMART_LLM` | `gpt_researcher/config/variables/default.py:9` is `"openai:gpt-6-sol"` | confirmed |

## Coverage: what this study did not read

A check of every `.py`, `.md` and `.json` file in scope, excluding raw benchmark data and logs, finds 224 files. 124 are never cited in the area files. Most are not worth reading:

- package `__init__` files;
- the 20-plus search backend implementations;
- raw context-filter result JSON;
- LLM-provider plumbing.

**Uncited files in scope that could matter:**
- `gpt_researcher/utils/costs.py`: cost tracking.
- `gpt_researcher/utils/rate_limiter.py`: rate limiting.
- `gpt_researcher/utils/url_security.py`: the URL safety checks behind the SSRF block.
- `gpt_researcher/memory/embeddings.py`: the embeddings used for similarity.
- `gpt_researcher/observability.py`: observability.
- `deep_agents/hybrid_benchmark.py`, `deep_agents/report_benchmark.py`, `deep_agents/SHARE_SUMMARY.md`: benchmarks and a write-up.
- `gpt_researcher/retrievers/openalex/`, `semantic_scholar/`, `arxiv/`: academic search sources.

**Outside the scope set for this study, but relevant:**
- `mcp-server/` at the repo root: only a README pointing to a separate repo (`gptr-mcp`). The server code is not in this repo, so [skills.md](skills.md) was right.

These files have since been read. See [gaps.md](gaps.md).
- `tests/`: includes `tests/skills/`, `test_add_references_order.py` and `test_agent_creator_json_shape.py`. These show which behaviours the project pins.
- `docs/docs/`: the project's own documentation.
- `backend/report_type/`: the orchestrator for detailed reports, read only in part.

## Files we would need to build something similar

These are the minimum set, deduplicated across the area lists and grouped by what they teach.

**Orchestration and config**
- `gpt_researcher/agent.py`: the constructor knobs, the `conduct_research` → `write_report` order, the switch to deep research, and the cost and source hooks.
- `gpt_researcher/config/variables/default.py`, `gpt_researcher/config/config.py`: every default, and how environment variables override them.
- `gpt_researcher/utils/enum.py`: the report types and tones.

**Planning**
- `gpt_researcher/actions/query_processing.py`: sub-query generation and its fallback chain.
- `gpt_researcher/actions/agent_creator.py`: role selection, with a default agent.
- `gpt_researcher/utils/llm.py` (lines 167-233): the subtopic outline, parsed with Pydantic.

**Retrieval and curation**
- `gpt_researcher/skills/researcher.py`: the whole research loop: initial search, fan-out, URL dedup, the MCP strategies, and `visited_urls`.
- `gpt_researcher/retrievers/base.py`, `gpt_researcher/actions/retriever.py`, `gpt_researcher/retrievers/tavily/tavily_search.py`: the retriever contract, how retrievers are resolved, and a reference retriever.
- `gpt_researcher/scraper/scraper.py`, `gpt_researcher/scraper/beautiful_soup/beautiful_soup.py`, `gpt_researcher/scraper/utils.py`: scraping with quality gates.
- `gpt_researcher/context/select.py`, `lexical.py`, `jev_filter.py`, `compression.py`, `retriever.py`: chunk filtering, with fallbacks.
- `gpt_researcher/skills/curator.py`: the optional LLM curation step.
- `gpt_researcher/retrievers/mcp/retriever.py`, `gpt_researcher/mcp/tool_selector.py`, `research.py`, `client.py`: MCP as a retrieval source.
- `gpt_researcher/document/document.py`, `gpt_researcher/vector_store/vector_store.py`: local documents and the vector store.

**Depth**
- `gpt_researcher/skills/deep_research.py`: the recursive breadth/depth loop, the extraction of learnings and citations, and the context budget.
- `deep_agents/agent.py`, `deep_agents/tools.py`: the editor and researcher subagents, with research exposed as tools.

**Review**
- `multi_agents/agents/orchestrator.py`, `editor.py`: the outer and inner graphs.
- `multi_agents/agents/reviewer.py`, `reviser.py`, `fact_checker.py`, `human.py`: the review roles.
- `multi_agents/agents/draft_review.py`, `fact_review.py`, `plan_review.py`, `multi_agents/agents/utils/none_sentinels.py`: the loop caps and the exact-match accept rule.
- `multi_agents/memory/research.py`, `multi_agents/memory/draft.py`: the state schemas.

**Writing and citations**
- `gpt_researcher/prompts.py`: every prompt (planning, role, subtopics, report, citations) and `pretty_print_docs`.
- `gpt_researcher/actions/report_generation.py`, `gpt_researcher/skills/writer.py`: the report call and the guard that refuses to write with no context.
- `gpt_researcher/actions/markdown_processing.py`: the TOC, section extraction and `add_references`.
- `gpt_researcher/skills/context_manager.py`: how already-written sections are looked up so later sections avoid repeating them.
- `backend/report_type/detailed_report/detailed_report.py`: how a detailed report is assembled (outside the study's scope, but it is the only orchestrator).
- `multi_agents/agents/writer.py`, `publisher.py`, `multi_agents/agents/utils/file_formats.py`: the multi-agent writer, the layout, and PDF/DOCX export.

**Evals**
- `evals/simple_evals/simpleqa_eval.py`, `run_eval.py`: the factual-accuracy grader and the run log. The grader's parse bug must be fixed before reuse.
- `evals/hallucination_eval/evaluate.py`, `run_eval.py`: checking a report against its context.
- `evals/quality_eval/base.py`, `metrics.py`, `suite.py`, `perturbation.py`, `benchmark.py`: metrics with no ground truth, plus a test of whether each metric can be trusted.
- `evals/context_filter/collect.py`, `replay.py`, `judge.py`, `README.md`: replaying recorded inputs to compare one component's variants.

**Packaging**
- `skills/gpt-researcher/SKILL.md`: only as a counter-example of a skill with no contract.
