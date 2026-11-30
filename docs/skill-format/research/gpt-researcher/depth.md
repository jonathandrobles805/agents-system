# gpt-researcher: depth levels and deep_agents

Source: gpt-researcher at commit 38bfe68. Paths are relative to the repo root. Line numbers were checked by reading the files. Anything marked "(inferred)" is my reading of the code, not something the repo states.

## Summary

- Research depth is chosen through `report_type`. The enum has `research_report`, `detailed_report`, `subtopic_report`, `deep` and three format-only types (`ReportType`, `gpt_researcher/utils/enum.py:6-27 @ 38bfe68`). Only `deep` changes the research loop inside `GPTResearcher`. When `report_type == "deep"`, `conduct_research` hands off to `DeepResearchSkill` (`gpt_researcher/agent.py:208-210, 384-386 @ 38bfe68`).
- `detailed_report` is not run by `gpt_researcher/`. The CLI sends it to `backend.report_type.DetailedReport` (`cli.py:21, 298-307 @ 38bfe68`). That class does one initial research pass, splits the topic into subtopics, and researches each one as a `subtopic_report` child (`backend/report_type/detailed_report/detailed_report.py:83-127 @ 38bfe68`). Backend is out of scope, so I read only this flow.
- Deep research is a recursive tree. Each node asks an LLM for `breadth` search queries, each with a `researchGoal`. It runs a full nested `GPTResearcher` (`research_report`) per query, under a semaphore. It then extracts `learnings` and `followUpQuestions` and recurses with `breadth//2` (minimum 2) and `depth-1` (`gpt_researcher/skills/deep_research.py:396-595 @ 38bfe68`).
- Only the research goal and the follow-up questions go down to the next level as the query. Learnings, citations and visited URLs are carried as accumulators, but they never enter a prompt (`gpt_researcher/skills/deep_research.py:556-571 @ 38bfe68`).
- The recursion stops at `depth == 1`, when zero queries are generated, or when every branch at a level fails (`gpt_researcher/skills/deep_research.py:431-439, 516-531, 551 @ 38bfe68`). There is no stop based on novelty or confidence (inferred).
- `deep_agents/` wraps GPT Researcher as two tools, `quick_search` and `deep_research`. A LangChain `create_deep_agent` "Chief Editor" uses them and hands sections to a `researcher` subagent, which writes drafts to a virtual filesystem (`deep_agents/agent.py:11-89 @ 38bfe68`, `deep_agents/tools.py:9-78 @ 38bfe68`). The `deep_research` tool uses `research_report` or `subtopic_report`, not the `deep` report type (`deep_agents/tools.py:61 @ 38bfe68`).
- The repo reports results on DeepResearch Bench, all self-reported: RACE 0.512 vs 0.503, and 35.2 vs 18.6 effective citations per report (+89%) on 10 tasks (`deep_agents/BENCHMARK.md:33-39 @ 38bfe68`). The committed raw outputs agree (`deep_agents/benchmark_results/drb/gptr-deepagent_fact_result.txt:1-3 @ 38bfe68`). But the benchmarked agent is a flat single agent, not the Chief Editor architecture (`deep_agents/benchmark.py:114-123 @ 38bfe68`). Two committed result files that the docs do not report show GPT Researcher behind the baseline: recency and breadth (see below).

## Depth levels

| Level (`report_type`) | What changes | Cited |
|---|---|---|
| `research_report` (default) | One `GPTResearcher` run. It does initial search, `plan_research` sub-queries, appends the original query, then gathers context. The report is written with `generate_report_prompt`. The CLI describes it as "Summary - Short and fast (~2 min)". | `gpt_researcher/agent.py:61 @ 38bfe68`; `gpt_researcher/skills/researcher.py:396-402 @ 38bfe68`; `gpt_researcher/prompts.py:852-854 @ 38bfe68`; `cli.py:52-54 @ 38bfe68` |
| `subtopic_report` | A child researcher for one section of a larger report. The search-query prompt uses the task `"{parent_query} - {question}"`. The original query is not appended to the sub-queries. It has its own writing prompt, which receives `existing_headers` and `relevant_written_contents`. | `gpt_researcher/prompts.py:231-237 @ 38bfe68`; `gpt_researcher/skills/researcher.py:306-308, 400-402 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:253-254 @ 38bfe68`; `gpt_researcher/prompts.py:596-604 @ 38bfe68` |
| `detailed_report` | Runs as an orchestrator, not inside `GPTResearcher`. Steps: initial research, then `get_subtopics()` (the prompt caps it at `{max_subtopics}`), then an introduction, then all subtopic children researched in parallel with `asyncio.gather`, then written one after another so each section "must see the sections written before it". The CLI calls it "Detailed - In depth and longer (~5 min)". It has no entry in `report_type_mapping`, so a direct `GPTResearcher(report_type="detailed_report")` would fall back to the default prompt with a warning (inferred from the mapping). | `cli.py:54, 298-307 @ 38bfe68`; `backend/report_type/detailed_report/detailed_report.py:83-127 @ 38bfe68`; `gpt_researcher/prompts.py:573-591, 852-876 @ 38bfe68`; `gpt_researcher/config/variables/default.py:31 @ 38bfe68` |
| `deep` | Takes over `conduct_research` and runs `DeepResearchSkill.run()`, a recursive breadth/depth tree (next section). The writing prompt is `generate_deep_research_prompt`: "Using the following hierarchically researched information and citations", "Synthesize information from multiple levels of research depth", "Prioritize insights that emerged from deeper levels of research". | `gpt_researcher/agent.py:384-386, 436-479 @ 38bfe68`; `gpt_researcher/prompts.py:418-487 @ 38bfe68` (quotes at 456, 463, 473) |
| `resource_report`, `outline_report`, `custom_report` | Change only the writing prompt; research is the same as `research_report` (inferred from the mapping). | `gpt_researcher/prompts.py:852-859 @ 38bfe68` |
| multi_agents sections (related) | The LangGraph example researches each section by calling `GPTResearcher` with `subtopic_report` and sibling sections as `existing_headers`. The editor caps sections at `max_sections`. | `multi_agents/agents/researcher.py:16-39 @ 38bfe68`; `multi_agents/agents/editor.py:116 @ 38bfe68` |

Word count: the writer passes `total_words=cfg.total_words` (default 1200) to every prompt. That overrides the deep prompt's own default of 2000 (`gpt_researcher/actions/report_generation.py:258 @ 38bfe68`; `gpt_researcher/config/variables/default.py:24 @ 38bfe68`; `gpt_researcher/prompts.py:424 @ 38bfe68`).

## Deep research loop

Entry point: `GPTResearcher.__init__` builds `DeepResearchSkill(self)` only for `deep` (`gpt_researcher/agent.py:208-210 @ 38bfe68`). `_handle_deep_research` logs breadth, depth and concurrency, awaits `run()`, then logs costs (`gpt_researcher/agent.py:436-479 @ 38bfe68`).

1. **Clarifying plan (root only).** `generate_research_plan` runs the query through every configured retriever. It then asks the strategic LLM, at `ReasoningEfforts.High`, for 3 questions that "explore a different aspect or time period of the topic, considering recent developments up to {current_time}" (`gpt_researcher/skills/deep_research.py:306-359 @ 38bfe68`). The answers are hard-coded as `"Automatically proceeding with research"` and folded into a combined query (`gpt_researcher/skills/deep_research.py:605-611 @ 38bfe68`).
2. **Query generation per node.** `generate_search_queries` asks for `breadth` queries as a JSON array of `{"query", "researchGoal"}` at temperature 0.4 (`gpt_researcher/skills/deep_research.py:272-304 @ 38bfe68`). The parser tries `json_repair` first and falls back to regexes over `Query:`/`Goal:` lines (`gpt_researcher/skills/deep_research.py:62-122 @ 38bfe68`).
3. **Breadth with a concurrency cap.** One `asyncio.Semaphore(self.concurrency_limit)` per call. Each query becomes a fresh `GPTResearcher(report_type=ResearchReport, report_source=Web, ...)` that shares the root's `visited_urls` and MCP config. It calls `conduct_research()`, and its cost is added to the parent (`gpt_researcher/skills/deep_research.py:442-468 @ 38bfe68`). The shared `visited_urls` is the same set object, because the constructor stores the passed set as-is (`gpt_researcher/agent.py:177 @ 38bfe68`). So URL dedup spans every branch (inferred). Children always use the web source, whatever the parent's `report_source` (`gpt_researcher/skills/deep_research.py:455 @ 38bfe68`).
4. **Learnings and follow-ups.** `process_research_results` asks, at high reasoning effort, for `{"learnings": [{"insight", "sourceUrl"}], "followUpQuestions": [...]}` with "a citation to the source URL if available". `num_learnings` defaults to 3 and caps both lists (`gpt_researcher/skills/deep_research.py:361-394, 156-218 @ 38bfe68`). Citations are stored as a dict keyed by the learning text (`gpt_researcher/skills/deep_research.py:174-177 @ 38bfe68`).
5. **Recursion.** For each successful branch, in a plain `for` loop, so branch subtrees run one after another rather than concurrently (inferred from `gpt_researcher/skills/deep_research.py:534-579 @ 38bfe68`): if `depth > 1`, then `new_breadth = max(2, breadth // 2)` and `new_depth = depth - 1`, and the next query is just:
   ```
   Previous research goal: {result['researchGoal']}
   Follow-up questions: {' '.join(result['followUpQuestions'])}
   ```
   Accumulated `learnings`, `citations` and `visited_urls` are passed in as arguments and merged back afterwards (`gpt_researcher/skills/deep_research.py:551-579 @ 38bfe68`). They are not shown to the child's query-generation LLM (inferred: no prompt in the file reads `learnings`).
6. **Stopping.** Recursion ends at `depth == 1` (`:551`). It returns early when no queries are generated (`:431-439`) or when every branch at a level failed, a guard added for issue #1579 "to avoid infinite work" (`:513-531`) (all `gpt_researcher/skills/deep_research.py @ 38bfe68`).
7. **Context budget.** `MAX_CONTEXT_WORDS = 25000` (`gpt_researcher/skills/deep_research.py:17-18 @ 38bfe68`). `trim_context_to_word_limit` keeps the newest items (`:226-244`). `run()` puts the learnings first, each with `[Source: url]`, and fills only the remaining word budget with raw context, "since the final trim keeps the newest items and would drop the learnings first" (`:630-649`). The result becomes `researcher.context`, and the report is written later by the main agent (`:651-670`).
8. **Rough size with defaults (inferred).** With breadth 3 and depth 2: 3 level-1 nested researchers, then each recurses with breadth `max(2, 1) = 2`, for 6 more. That is 9 full `GPTResearcher.conduct_research()` runs, plus 1 + 3 + 3 + 6 strategic LLM calls (plan, queries, learnings).

`ResearchProgress` counts depth, breadth and queries for the `on_progress` callback. `current_depth` goes up once per branch result, not once per level, so it can exceed `total_depth` (inferred from `gpt_researcher/skills/deep_research.py:246-254, 554 @ 38bfe68`).

## deep_agents

### Architecture

- The package docstring: "Runs GPT Researcher as the research engine inside a LangChain Deep Agent harness: the main agent plans with todos, delegates sections to researcher subagents with isolated context, offloads drafts to a filesystem, and assembles a final cited report" (`deep_agents/__init__.py:1-7 @ 38bfe68`).
- **Chief Editor** (main agent). Its prompt fixes a five-step workflow: Scope (one `quick_search`), Plan (`write_todos`, one per section), Delegate ("Issue all section tasks in a single turn so they run in parallel", files `sections/<two-digit-index>-<slug>.md`), Review (`read_file`, then delegate revisions or `edit_file`), Assemble (`report.md` with a TOC and one deduplicated References section). Its rule: "Never write a section's body from your own knowledge" (`deep_agents/agent.py:11-45 @ 38bfe68`). Guidelines from `task.json` are added only when `follow_guidelines` is true (`deep_agents/agent.py:67-70 @ 38bfe68`).
- **researcher subagent.** "Call `deep_research` exactly once", write the draft with `write_file`, and "Reply with only: a summary of the section in at most 150 words... Never paste the full draft into your reply" (`deep_agents/agent.py:47-60, 72-81 @ 38bfe68`).
- Wiring: `create_deep_agent(model, tools=[quick_search], subagents=[researcher], backend=FilesystemBackend(root_dir=run_dir, virtual_mode=True))`. The model comes from env `STRATEGIC_LLM`, otherwise `task["model"]` (default `openai:gpt-5.4`) (`deep_agents/agent.py:63-89 @ 38bfe68`).
- Runner: `main.py` reads `task.json`, builds a request with "at most {max_sections} sections", streams with `recursion_limit: 200`, and returns `outputs/run_<id>/report.md` if it exists (`deep_agents/main.py:33-91 @ 38bfe68`). The default task is "Is AI in a hype cycle?" with 3 sections on the web source (`deep_agents/task.json:1-13 @ 38bfe68`).

### Tools

- `quick_search(query)` builds a `GPTResearcher(report_type="research_report")` and calls `.quick_search()`. It formats the results as `[i] title / body / URL` (`deep_agents/tools.py:26-45 @ 38bfe68`).
- `deep_research(query, parent_query="")` uses `subtopic_report` when `parent_query` is set, otherwise `research_report`. It runs `conduct_research()` and `write_report()` and appends a `### Sources` list (`deep_agents/tools.py:47-76 @ 38bfe68`). The report source (`web`/`local`/`hybrid`) comes from the task, "not something the agent should decide per call" (`deep_agents/tools.py:12-20 @ 38bfe68`). Costs are tracked in an optional dict (`deep_agents/tools.py:22-24 @ 38bfe68`).

### Benchmarks (all self-reported by the repo)

Setup claimed: both arms use the same `create_deep_agent`, `gpt-5.4`, system prompt and recursion limit of 60. The only claimed difference is raw Tavily `internet_search` vs GPT Researcher tools (`deep_agents/BENCHMARK.md:10-20 @ 38bfe68`). RACE is judged by GPT-5.5. FACT fetches each cited page and checks support (`deep_agents/BENCHMARK.md:23-29 @ 38bfe68`).

| Benchmark | Baseline | GPT Researcher | Cited |
|---|---|---|---|
| DRB RACE overall (10 EN tasks) | 0.503 | 0.512 | `deep_agents/BENCHMARK.md:33-35 @ 38bfe68`; raw `deep_agents/benchmark_results/drb/baseline-tavily-deepagent_race_result.txt:5`, `gptr-deepagent_race_result.txt:5 @ 38bfe68` |
| DRB citations / effective citations | 34.5 / 18.6 | 62.9 / 35.2 (+89%) | `deep_agents/BENCHMARK.md:36-37 @ 38bfe68`; raw `deep_agents/benchmark_results/drb/*_fact_result.txt:1-3 @ 38bfe68` |
| DRB citation precision; per-task wins | 53.9%; 3 | 56.0%; 7 | `deep_agents/BENCHMARK.md:38-39 @ 38bfe68` |
| Before / after core fixes (#1861) | n/a | 25.8 vs 35.2 effective citations | `deep_agents/BENCHMARK.md:54-59 @ 38bfe68` |
| SimpleQA (n=30) | 83.3% | 83.3% | `deep_agents/BENCHMARK.md:63-68 @ 38bfe68`; raw `deep_agents/benchmark_results/simpleqa_2026-07-04_14-19-50_n30.json:11-17`, `simpleqa_2026-07-04_14-40-49_n30.json:11-17 @ 38bfe68` |
| Report head-to-head, LLM judge (n=8, before #1861) | 3 wins | 5 wins; 24.5 vs 19.5 unique URLs | `deep_agents/BENCHMARK.md:70-78 @ 38bfe68`; `deep_agents/README.md:189 @ 38bfe68` |
| Hybrid private-docs internal coverage (3 runs, 1 task) | 0% raw search; 62.5% with file tools | 87.5% avg, up to 94% | `deep_agents/BENCHMARK.md:95-101 @ 38bfe68`; raw `deep_agents/benchmark_results/hybrid_2026-07-05_14-29-57.json:8-24 @ 38bfe68` (that run: files 0.875 vs gptr 0.812) |

The repo also says 35 effective citations "is in the range of dedicated deep research products (OpenAI Deep Research ~40...)". That is the repo's own claim (`deep_agents/BENCHMARK.md:44-46 @ 38bfe68`).

Committed results the docs do not report:
- Recency benchmark. Coverage: baseline 0.821, gptr 0.643. Wrong or stale facts: baseline 2, gptr 6. GPT Researcher is lower on tech topics (0.528, 5 wrong) (`deep_agents/benchmark_results/recency_2026-07-04_22-11-41.json:8-44 @ 38bfe68`). Method: per-checkpoint LLM grading, CORRECT/PARTIAL/MISSING/WRONG (`deep_agents/recency_benchmark.py:1-25 @ 38bfe68`).
- Breadth benchmark at budgets [15, 40]. Both arms score 0.0 at 15. At 40: baseline 0.652, gptr 0.413, with 24 of 46 checkpoints missing for gptr (`deep_agents/benchmark_results/breadth_2026-07-04_22-44-58.json:6-49 @ 38bfe68`). That runs against the script's own stated claim, "GPT Researcher gives a deep agent breadth AND depth in one run" (`deep_agents/breadth_benchmark.py:1-19 @ 38bfe68`).
- FRAMES result files exist. The one I checked holds only the baseline system, at 0.85 (`deep_agents/benchmark_results/frames_2026-07-04_14-43-11_n20.json:10-17 @ 38bfe68`). I found no FRAMES or SimpleQA generator script in `deep_agents/` (inferred from the directory listing).

## Config knobs

| Name | Default | Where read |
|---|---|---|
| `DEEP_RESEARCH_BREADTH` | 3 (config); 4 if the attribute is missing | `gpt_researcher/config/variables/default.py:40 @ 38bfe68`; `gpt_researcher/skills/deep_research.py:260 @ 38bfe68` |
| `DEEP_RESEARCH_DEPTH` | 2 | `gpt_researcher/config/variables/default.py:41 @ 38bfe68`; `gpt_researcher/skills/deep_research.py:261 @ 38bfe68` |
| `DEEP_RESEARCH_CONCURRENCY` | 4 (config); 2 if the attribute is missing | `gpt_researcher/config/variables/default.py:42 @ 38bfe68`; `gpt_researcher/skills/deep_research.py:262 @ 38bfe68` |
| env override for all of the above | Environment variables win over the config file; keys are lowercased into attributes | `gpt_researcher/config/config.py:63-67 @ 38bfe68` |
| `MAX_CONTEXT_WORDS` (constant, not config) | 25000 | `gpt_researcher/skills/deep_research.py:18 @ 38bfe68` |
| `STRATEGIC_LLM` | `openai:gpt-5.4`; used for deep plan, queries and learnings; also the deep_agents model | `gpt_researcher/config/variables/default.py:10 @ 38bfe68`; `gpt_researcher/skills/deep_research.py:296-297 @ 38bfe68`; `deep_agents/agent.py:64 @ 38bfe68` |
| `STRATEGIC_TOKEN_LIMIT` | 8000; max_tokens for learnings extraction | `gpt_researcher/config/variables/default.py:16 @ 38bfe68`; `gpt_researcher/skills/deep_research.py:389 @ 38bfe68` |
| `REASONING_EFFORT` | `medium`; used for query generation (plan and learnings are fixed at High) | `gpt_researcher/config/variables/default.py:49 @ 38bfe68`; `gpt_researcher/skills/deep_research.py:298, 353, 387 @ 38bfe68` |
| `MAX_SUBTOPICS` | 3; subtopic cap for detailed reports, overridable through the `max_subtopics` constructor argument | `gpt_researcher/config/variables/default.py:31 @ 38bfe68`; `gpt_researcher/agent.py:156-161 @ 38bfe68` |
| `MAX_ITERATIONS` | 3; sub-queries per nested researcher | `gpt_researcher/config/variables/default.py:26 @ 38bfe68`; `gpt_researcher/actions/query_processing.py:113 @ 38bfe68` |
| `TOTAL_WORDS` | 1200 | `gpt_researcher/config/variables/default.py:24 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:258 @ 38bfe68` |
| `MCP_STRATEGY` | `fast` (`deep` runs MCP for all sub-queries; this is separate from report type `deep`) | `gpt_researcher/config/variables/default.py:48 @ 38bfe68` |
| deep_agents `task.json` | `model`, `max_sections` 3, `source` web, `follow_guidelines` false, `guidelines`, `verbose` | `deep_agents/task.json:1-13 @ 38bfe68`; `deep_agents/README.md:135-143 @ 38bfe68` |
| deep_agents recursion limit | 200 in `main.py`; 60 in benchmarks | `deep_agents/main.py:78 @ 38bfe68`; `deep_agents/drb_generate.py:111 @ 38bfe68` |

## Weaknesses or gaps

- **Learnings are not fed forward.** Child nodes see only the goal and follow-up questions, so they can re-research what the parent already learned. URL dedup through the shared `visited_urls` is the only guard (inferred; `gpt_researcher/skills/deep_research.py:556-571 @ 38bfe68`).
- **No adaptive stop.** Depth is fixed, with no check for novelty, coverage or confidence. The only early exits are for failures (`gpt_researcher/skills/deep_research.py:431-439, 516-531 @ 38bfe68`).
- **Fake clarification.** The clarifying questions are answered with a fixed string, so they act as query expansion rather than a human-in-the-loop step (`gpt_researcher/skills/deep_research.py:605-606 @ 38bfe68`).
- **Subtrees run one after another.** Concurrency applies only within a level's batch, and each branch's recursion is awaited in turn, so wall time grows with the number of branches (inferred; `gpt_researcher/skills/deep_research.py:534-571 @ 38bfe68`).
- **Children ignore the report source.** Nested researchers are fixed to `ReportSource.Web`, so `deep` cannot research local or hybrid sources (`gpt_researcher/skills/deep_research.py:455 @ 38bfe68`).
- **Citations keyed by text.** Learnings deduplicate through `list(set(...))`, which loses order, and citations sit in a dict keyed by the learning string. Duplicate insights from different sources keep one URL (inferred; `gpt_researcher/skills/deep_research.py:174-177, 590 @ 38bfe68`).
- **Defaults disagree.** The code fallbacks (breadth 4, concurrency 2) differ from the config defaults (3, 4) (`gpt_researcher/skills/deep_research.py:260-262` vs `gpt_researcher/config/variables/default.py:40-42 @ 38bfe68`). The deep prompt's 2000-word default is overridden by `TOTAL_WORDS=1200` (`gpt_researcher/actions/report_generation.py:258 @ 38bfe68`).
- **The progress counter is wrong.** `current_depth` goes up once per branch, not once per level (`gpt_researcher/skills/deep_research.py:554 @ 38bfe68`).
- **The benchmark does not test the shipped architecture.** The benchmarked GPT Researcher agent is a single `create_deep_agent` with both tools and no Chief Editor or researcher subagent (`deep_agents/benchmark.py:114-123 @ 38bfe68`), while the example ships the two-tier design (`deep_agents/agent.py:63-89 @ 38bfe68`).
- **"Same prompt" is only partly true.** Each arm gets a different tool guide appended. The GPT Researcher guide is longer and coaches verification ("verify load-bearing specifics ... with quick_search") (`deep_agents/benchmark.py:43-73, 109, 121 @ 38bfe68`).
- **Small samples, favourable reporting.** The headline uses 10 tasks, and the repo itself says the RACE gap is small (`deep_agents/BENCHMARK.md:155-158 @ 38bfe68`). Hybrid is one task over 3 runs. Unfavourable recency and breadth results are committed but left out of BENCHMARK.md and README (see above). Failed DRB generations are written as empty articles and still scored (`deep_agents/drb_generate.py:119-123 @ 38bfe68`).
- **Two meanings of "deep".** The `deep_research` tool in `deep_agents/` does not use the `deep` report type (`deep_agents/tools.py:61 @ 38bfe68`), and `MCP_STRATEGY="deep"` is a third, unrelated use of the word (`gpt_researcher/config/variables/default.py:48 @ 38bfe68`).

## Files to read to build something similar

- `gpt_researcher/skills/deep_research.py` - the whole recursive breadth/depth loop, its prompts, the JSON parsing with fallbacks, and the context-budget trimming.
- `gpt_researcher/agent.py` (lines 177, 208-210, 384-386, 436-479) - how a report type switches the research path, and how state is shared with child researchers.
- `gpt_researcher/prompts.py` (lines 418-487, 573-604, 852-876) - the deep synthesis prompt, the subtopic prompts, and the dispatch from report type to prompt.
- `gpt_researcher/utils/enum.py` - the list of report types.
- `gpt_researcher/config/variables/default.py` - the depth and breadth knobs and their defaults.
- `backend/report_type/detailed_report/detailed_report.py` (lines 83-127) - the detailed level: parallel research per subtopic, then sequential writing.
- `deep_agents/agent.py` - the Chief Editor and researcher subagent prompts and the deep agent wiring.
- `deep_agents/tools.py` - how to expose a heavy research pipeline as two agent tools, with the source fixed by the task.
- `deep_agents/benchmark.py` and `deep_agents/drb_generate.py` - the A/B arms and how DeepResearch Bench input is produced.
- `deep_agents/BENCHMARK.md` plus `deep_agents/benchmark_results/` - the reported claims next to the raw artifacts, including the unreported recency and breadth runs.
