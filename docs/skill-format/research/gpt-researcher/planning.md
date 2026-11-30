# gpt-researcher: planning and query splitting

Source: gpt-researcher clone at commit 38bfe68. All paths are relative to the repo root. The code was only read, never run.

## Summary

- A research task becomes a flat list of web-search strings in one LLM call. `generate_sub_queries` renders `generate_search_queries_prompt` and calls the **strategic** LLM. If that fails it retries with a token cap, then falls back to the smart LLM. The reply is parsed as a JSON list (`gpt_researcher/actions/query_processing.py:83-156 @ 38bfe68`).
- The number of sub-queries comes from `MAX_ITERATIONS`, default 3 (`gpt_researcher/config/variables/default.py:26 @ 38bfe68`). It is passed as `cfg.max_iterations or 3` (`gpt_researcher/actions/query_processing.py:113 @ 38bfe68`). Only the prompt asks for that count ("Write {max_iterations} search queries"). The code never trims or pads the list (`gpt_researcher/prompts.py:248 @ 38bfe68`).
- Initial search results do shape the plan. One search with the first retriever runs before planning (`gpt_researcher/skills/researcher.py:59-84 @ 38bfe68`), and its raw results go into the prompt as `Context: {context}` (`gpt_researcher/prompts.py:239-244 @ 38bfe68`). The vector-store path plans with `search_results=[]`, so it gets no context (`gpt_researcher/skills/researcher.py:305 @ 38bfe68`).
- The original query is added to the planned list, except in subtopic reports (`gpt_researcher/skills/researcher.py:400-402 @ 38bfe68`). All queries then run in parallel with `asyncio.gather` (`gpt_researcher/skills/researcher.py:423-428 @ 38bfe68`). There is one planning pass and no re-planning loop in the standard flow.
- The "agent" (role) is picked by a separate smart-LLM call at temperature 0.15, using a few-shot prompt that returns `{"server", "agent_role_prompt"}`. If parsing fails, it falls back to "Default Agent" (`gpt_researcher/actions/agent_creator.py:18-71, 115-119 @ 38bfe68`; `gpt_researcher/prompts.py:489-515 @ 38bfe68`). The role is passed to the planner but not used there. It reaches only the report-writing prompts.
- Detailed reports get a separate outline step. `construct_subtopics` asks the smart LLM for at most `MAX_SUBTOPICS` (default 3) subtopics, through a Pydantic output parser (`gpt_researcher/utils/llm.py:167-233 @ 38bfe68`; `gpt_researcher/prompts.py:573-593 @ 38bfe68`).
- In `multi_agents`, the flow is a LangGraph pipeline: browser, then planner (editor), then human, then parallel researchers. The editor turns a full initial GPTResearcher report into at most `max_sections` section headers (`multi_agents/agents/orchestrator.py:65-98 @ 38bfe68`; `multi_agents/agents/editor.py:27-121 @ 38bfe68`). Each section then runs its own GPTResearcher `subtopic_report`, which repeats the sub-query planning inside it.
- In `deep_agents`, planning is left to an LLM agent's `write_todos`, guided by a prompt: "one todo per section (respect the maximum number of sections in the request)" (`deep_agents/agent.py:18-23 @ 38bfe68`).

## How it works

### A. Core GPTResearcher (`research_report`, `subtopic_report`, and so on)

1. **Entry.** `GPTResearcher.conduct_research` sends deep research down its own path, which is out of scope here. For every other report type, it picks an agent only if both `agent` and `role` are unset (`gpt_researcher/agent.py:383-406 @ 38bfe68`). The constructor stores the caller's `agent` and `role` as given (`gpt_researcher/agent.py:173-175 @ 38bfe68`).
2. **Choosing the agent.** `choose_agent` prefixes the query with `parent_query`, if there is one (`gpt_researcher/actions/agent_creator.py:41 @ 38bfe68`). It sends `auto_agent_instructions()` as the system message and `task: {query}` as the user message to the smart LLM at temperature 0.15 (`gpt_researcher/actions/agent_creator.py:45-56 @ 38bfe68`). It parses the reply with `json_repair`, then `json`, then a regex `{.*}` (`gpt_researcher/actions/agent_creator.py:58-71, 87-113, 133-153 @ 38bfe68`). If all three fail, it returns "Default Agent" with a generic "critical thinker" role (`gpt_researcher/actions/agent_creator.py:115-119 @ 38bfe68`). `ResearchConductor.conduct_research` repeats the same check, so a caller that reaches the conductor directly also gets an agent (`gpt_researcher/skills/researcher.py:152-161 @ 38bfe68`).
3. **Choosing the source flow.** The conductor branches on `report_source`. Web, local, hybrid, Azure, and LangChain-documents sources all go through `_get_context_by_web_search`. LangChain vector-store sources go through `_get_context_by_vectorstore` (`gpt_researcher/skills/researcher.py:168-240 @ 38bfe68`). Hybrid runs two `_get_context_by_web_search` passes at once, one with the documents and one without (`gpt_researcher/skills/researcher.py:206-211 @ 38bfe68`). Each pass plans separately (inferred from steps 4 and 5 running once per call).
4. **Initial search.** `_get_context_by_web_search` first calls `_get_initial_search_results(query)` (`gpt_researcher/skills/researcher.py:395-397 @ 38bfe68`). That runs `get_search_results` with **only `self.researcher.retrievers[0]`**, capped at `max_search_results_per_query` (`gpt_researcher/skills/researcher.py:67-74 @ 38bfe68`). The retriever's blocking `search` call runs in a worker thread (`gpt_researcher/actions/query_processing.py:76-81 @ 38bfe68`).
5. **Planning.** `plan_research` calls `plan_research_outline` with the query, the initial results, `agent_role_prompt=self.researcher.role`, `parent_query`, `report_type`, and the retriever names. It then emits one `query_planned` event per planned query (`gpt_researcher/skills/researcher.py:86-119 @ 38bfe68`).
6. **MCP short-circuit.** If MCP is the *only* retriever, `plan_research_outline` returns `[query]` and skips the LLM call. If MCP is one of several retrievers, it only logs a message and plans as usual (`gpt_researcher/actions/query_processing.py:189-202 @ 38bfe68`).
7. **Sub-query generation.** `generate_sub_queries` renders the prompt with `max_iterations=cfg.max_iterations or 3` and `context=search_results` (`gpt_researcher/actions/query_processing.py:109-115 @ 38bfe68`). It calls the strategic model with `reasoning_effort=Medium` and no token cap (`gpt_researcher/actions/query_processing.py:117-127 @ 38bfe68`). On an exception it retries with `max_tokens=cfg.strategic_token_limit`, then falls back to the smart model (`gpt_researcher/actions/query_processing.py:128-154 @ 38bfe68`).
8. **Normalization.** `_normalize_sub_queries` accepts a list, a dict holding `queries`, `sub_queries`, `subQueries`, or `items`, a single `{"query"}`, or a bare string. It strips blank entries. If nothing usable is left, it returns `[original query]` (`gpt_researcher/actions/query_processing.py:12-40, 156 @ 38bfe68`).
9. **Adding the original query.** Unless `report_type == "subtopic_report"`, the original query is appended to the list (`gpt_researcher/skills/researcher.py:400-402 @ 38bfe68`). The final list is streamed to the UI as a `subqueries` log (`gpt_researcher/skills/researcher.py:404-412 @ 38bfe68`).
10. **Fan-out.** Context from the initial results is read first, so the sources used for planning are not lost (`gpt_researcher/skills/researcher.py:416-422 @ 38bfe68`). Every sub-query then runs in parallel through `_process_sub_query`, and the non-empty contexts are joined (`gpt_researcher/skills/researcher.py:423-435 @ 38bfe68`). How each sub-query is retrieved and scraped is covered in the retrieval report.
11. **Vector-store variant.** `plan_research(query, search_results=[])` runs with no initial search and no context. The same original-query rule applies, and the queries fan out to `_process_sub_query_with_vectorstore` (`gpt_researcher/skills/researcher.py:296-327 @ 38bfe68`).

### B. Detailed-report outline (subtopics)

1. `ReportGenerator.get_subtopics` calls `construct_subtopics` with `task=query`, `data=researcher.context` (the context already gathered), and the caller's `subtopics` as seeds (`gpt_researcher/skills/writer.py:214-241 @ 38bfe68`). `GPTResearcher.get_subtopics` is the public wrapper (`gpt_researcher/agent.py:641-647 @ 38bfe68`).
2. `construct_subtopics` builds a LangChain `prompt | model | parser` chain from `generate_subtopics_prompt` with a `PydanticOutputParser(Subtopics)`. It uses the smart LLM, with High reasoning effort or the configured temperature depending on the model, and passes `max_subtopics=config.max_subtopics` (`gpt_researcher/utils/llm.py:189-225 @ 38bfe68`). The schema is `Subtopics{subtopics: List[Subtopic{task: str, min_length=1}]}` (`gpt_researcher/utils/validators.py:8-26 @ 38bfe68`).
3. On any exception it logs the error and returns the seed `subtopics`, which can be an empty list (`gpt_researcher/utils/llm.py:229-233 @ 38bfe68`).
4. The `max_subtopics` constructor argument now overrides `cfg.max_subtopics`, so the prompt actually uses it (`gpt_researcher/agent.py:156-161 @ 38bfe68`).
5. The code that runs each subtopic as its own researcher lives in `backend/report_type/detailed_report/`. That directory exists but was not read, because it is out of scope.
6. Within a subtopic report, `generate_search_queries_prompt` frames the task as `"{parent_query} - {question}"` (`gpt_researcher/prompts.py:231-237 @ 38bfe68`), and the original query is not appended (see A.9).

### C. multi_agents (LangGraph)

1. **Graph.** The nodes are `browser`, `planner`, `human`, `researcher`, and then writing nodes. The edges run browser to planner to human. From `human`, the route is either "accept", which goes to the researcher, or "revise", which goes back to the planner (`multi_agents/agents/orchestrator.py:65-98 @ 38bfe68`).
2. **Initial research ("browser").** `run_initial_research` runs a full `GPTResearcher(...).conduct_research()` followed by `write_report()` on the task query. The resulting **report** becomes `initial_research` (`multi_agents/agents/researcher.py:13-24, 41-51 @ 38bfe68`). This step goes through the whole of Part A internally, including sub-query planning.
3. **Planner (editor).** `EditorAgent.plan_research` builds a system and user prompt from `initial_research`, optional human feedback, and `max_sections`. It calls `call_model(..., response_format="json")` and returns `title`, `date`, and `sections` (`multi_agents/agents/editor.py:27-55 @ 38bfe68`). `call_model` runs at temperature 0 with `cfg.reasoning_effort` and parses the result with `json_repair` (`multi_agents/agents/utils/llms.py:10-36 @ 38bfe68`).
4. **Human review.** When `include_human_feedback` is set, `HumanAgent.review_plan` asks for feedback on the section list, over a websocket or with `input()`. An approval reply, or an empty one, becomes `None`. Any other reply increments `plan_revision_count` (`multi_agents/agents/human.py:10-64 @ 38bfe68`). `route_human_feedback` sends `None` to "accept" and anything else to "revise", raising an error once the count exceeds `max_plan_revisions` (`multi_agents/agents/plan_review.py:1-23 @ 38bfe68`). The orchestrator turns that error into "accept" (`multi_agents/agents/orchestrator.py:107-121 @ 38bfe68`).
5. **Section fan-out.** `run_parallel_research` compiles a researcher, reviewer, and reviser subgraph, and runs one copy per section header with `asyncio.gather` (`multi_agents/agents/editor.py:57-82, 131-149 @ 38bfe68`). Each task receives `sibling_sections`, the other headers, so it can stay off their ground (`multi_agents/agents/editor.py:181-192 @ 38bfe68`). The researcher turns the siblings into `existing_headers` and runs a GPTResearcher `subtopic_report` with `parent_query=task.query` (`multi_agents/agents/researcher.py:26-39, 53-66 @ 38bfe68`). That run repeats the Part A planning, scoped to "parent - section".
6. **State.** `ResearchState` holds `initial_research`, `sections`, `human_feedback`, and `plan_revision_count` (`multi_agents/memory/research.py:5-23 @ 38bfe68`).

### D. deep_agents

1. The Chief Editor prompt sets out the steps: scope with one `quick_search`, plan with `write_todos` (one todo per section, within the maximum), and delegate every section to the `researcher` subagent in a single turn so the sections run in parallel (`deep_agents/agent.py:11-45 @ 38bfe68`).
2. The maximum section count appears only in the user request text: "The report should have at most {max_sections} sections" (`deep_agents/main.py:33-37 @ 38bfe68`). Each researcher subagent calls `deep_research(query=section, parent_query=topic)` exactly once (`deep_agents/agent.py:47-60 @ 38bfe68`).
3. `quick_search` wraps `GPTResearcher.quick_search` and formats the results as numbered snippets with URLs (`deep_agents/tools.py:26-45 @ 38bfe68`).

## Prompts

**Sub-query prompt.** `PromptFamily.generate_search_queries_prompt` (`gpt_researcher/prompts.py:213-259 @ 38bfe68`):
- Main instruction: "Write {max_iterations} search queries to research the following task: \"{task}\"" (`gpt_researcher/prompts.py:248 @ 38bfe68`).
- Operator ban: "Each query must be a plain natural language phrase. Do not use search operator syntax such as site:, filetype:, inurl:, intitle:, OR, AND, or NOT" (`gpt_researcher/prompts.py:250-252 @ 38bfe68`).
- Date anchoring: "Assume the current date is {UTC date} if required." (`gpt_researcher/prompts.py:254 @ 38bfe68`).
- Context block, included only when there are search results: "You are a seasoned research assistant tasked with generating search queries ... Context: {context} ... Consider any current events, recent developments, or specific details mentioned in the context" (`gpt_researcher/prompts.py:239-244 @ 38bfe68`).
- Output format: "You must respond with a list of strings in the following format: [\"query 1\", \"query 2\", ...]. The response should contain ONLY the list." The example list is built to `max_iterations` entries (`gpt_researcher/prompts.py:246, 257-258 @ 38bfe68`).
- Task framing: for detailed and subtopic reports, `task = f"{parent_query} - {question}"` (`gpt_researcher/prompts.py:231-237 @ 38bfe68`).

**Agent selection.** `auto_agent_instructions` (`gpt_researcher/prompts.py:489-515 @ 38bfe68`) says: "The server is determined by the field of the topic and the specific name of the server that could be utilized to research the topic provided." It gives three few-shot examples: "💰 Finance Agent", "📈 Business Analyst Agent", and "🌍 Travel Agent", each with an `agent_role_prompt`.

**Detailed-report subtopics.** `generate_subtopics_prompt` (`gpt_researcher/prompts.py:573-593 @ 38bfe68`) asks: "Construct a list of subtopics which indicate the headers of a report document"; "These are a possible list of subtopics : {subtopics}"; "Limit the number of subtopics to a maximum of {max_subtopics}"; "Every subtopic MUST be relevant to the main topic and provided research data ONLY!". It ends with `{format_instructions}` from the Pydantic parser.

**multi_agents editor.** The system message reads: "You are a research editor ... Your main task is to plan the article section layout based on an initial research summary." (`multi_agents/agents/editor.py:87-93 @ 38bfe68`). The user message reads: "Research summary report: '{initial_research}' ... You must generate a maximum of {max_sections} section headers. You must focus ONLY on related research topics for subheaders and do NOT include introduction, conclusion and references. You must return nothing but a JSON with the fields 'title' (str) and 'sections'". When there is feedback, it adds: "Human feedback: {human_feedback}. You must plan the sections based on the human feedback." (`multi_agents/agents/editor.py:101-121 @ 38bfe68`).

**deep_agents Chief Editor.** "Plan: Use `write_todos` to plan the report: one todo per section (respect the maximum number of sections in the request) ..." (`deep_agents/agent.py:19-21 @ 38bfe68`).

**Related, not core planning.** The deep-research SERP query generator asks for "{num_queries} unique search queries ... For each query, provide a research goal", in the shape `[{"query","researchGoal"}]` (`gpt_researcher/skills/deep_research.py:272-304 @ 38bfe68`). Deep research is covered in another report.

## Config knobs

| Name | Default | Where read |
|---|---|---|
| `MAX_ITERATIONS` | 3 (`gpt_researcher/config/variables/default.py:26`) | `cfg.max_iterations or 3`, the sub-query count (`gpt_researcher/actions/query_processing.py:113`) |
| `STRATEGIC_LLM` | `openai:gpt-5.4` (`gpt_researcher/config/variables/default.py:10`) | parsed into `strategic_llm_provider` and `strategic_llm_model` (`gpt_researcher/config/config.py:87`); planner model (`gpt_researcher/actions/query_processing.py:119-121`) |
| `STRATEGIC_TOKEN_LIMIT` | 8000 (`default.py:16`) | used only on the first retry (`gpt_researcher/actions/query_processing.py:135`) |
| `SMART_LLM` / `SMART_TOKEN_LIMIT` / `TEMPERATURE` | `openai:gpt-6-sol` / 12000 / 0.4 (`default.py:9,15,20`) | planner fallback (`query_processing.py:145-153`); `choose_agent` (`agent_creator.py:46`); `construct_subtopics` (`utils/llm.py:199-214`) |
| `MAX_SEARCH_RESULTS_PER_QUERY` | 5 (`default.py:22`) | size of the initial search that feeds the planner (`gpt_researcher/skills/researcher.py:73`) |
| `RETRIEVER` | `tavily` (`default.py:4`) | only `retrievers[0]` feeds the planning search (`gpt_researcher/skills/researcher.py:70`); MCP-only skips planning (`query_processing.py:191-199`) |
| `MAX_SUBTOPICS` | 3 (`default.py:31`) | `construct_subtopics` (`gpt_researcher/utils/llm.py:224`); can be overridden per instance (`gpt_researcher/agent.py:159-160`) |
| `AGENT_ROLE` | `None` (`default.py:27`) | used only by the writer (`cfg.agent_role or researcher.role`, `gpt_researcher/skills/writer.py:40,117,166,196,257`); does not stop `choose_agent` from running |
| `PROMPT_FAMILY` | `default` (`default.py:35`) | `get_prompt_family` (`gpt_researcher/agent.py:186`) |
| `REASONING_EFFORT` | `medium` (`default.py:49`) | multi_agents `call_model` (`multi_agents/agents/utils/llms.py:27`); **not** the sub-query call, which hard-codes Medium (`query_processing.py:124`) |
| `REPORT_SOURCE` | `web` (`default.py:33`) | chooses the planning flow (`gpt_researcher/skills/researcher.py:168-240`) |
| constructor `agent`, `role`, `parent_query`, `subtopics`, `max_subtopics` | None | `gpt_researcher/agent.py:77-82,159-176` |
| multi_agents `max_sections` | 3 (`multi_agents/task.json:3`) | editor prompt (`multi_agents/agents/editor.py:38,116`) |
| multi_agents `max_plan_revisions` | 3 (`multi_agents/task.json:4`; `DEFAULT_MAX_PLAN_REVISIONS`, `multi_agents/agents/plan_review.py:1`) | `multi_agents/agents/orchestrator.py:116-117` |
| multi_agents `include_human_feedback` | false (`multi_agents/task.json:10`) | `multi_agents/agents/human.py:18`; `multi_agents/agents/editor.py:36` |
| multi_agents `model` | `gpt-5.4` (`multi_agents/task.json:12`) | editor `call_model` (`multi_agents/agents/editor.py:47`) |
| deep_agents `max_sections` / `model` | 3 / `openai:gpt-5.4` (`deep_agents/task.json`) | `deep_agents/main.py:36`; `deep_agents/agent.py:64` (env `STRATEGIC_LLM` wins) |

Environment variables override config-file values for every key (`gpt_researcher/config/config.py:54-67 @ 38bfe68`). All line numbers in the table are at @ 38bfe68.

## Weaknesses or gaps noticed

- **Count is not enforced.** The model is asked for `max_iterations` queries, but `_normalize_sub_queries` keeps however many it returns (`gpt_researcher/actions/query_processing.py:37-40 @ 38bfe68`). The same holds for `max_sections`, where `sections` is returned unchanged (`multi_agents/agents/editor.py:51-55 @ 38bfe68`), and for `max_subtopics` (`gpt_researcher/utils/llm.py:220-227 @ 38bfe68`).
- **The role is not used in planning.** `plan_research_outline` accepts `agent_role_prompt` but never forwards it to `generate_sub_queries` (`gpt_researcher/actions/query_processing.py:161, 205-213 @ 38bfe68`). The agent-selection call only shapes the writing.
- **Custom prompt families skip the planner.** `plan_research` does not pass `prompt_family` (`gpt_researcher/skills/researcher.py:101-111 @ 38bfe68`), so `generate_sub_queries` uses the base `PromptFamily` class by default (`gpt_researcher/actions/query_processing.py:90 @ 38bfe68`). A family that overrides `generate_search_queries_prompt` would be ignored here (inferred). The bundled Granite families do not override it (`gpt_researcher/prompts.py:756-774 @ 38bfe68`).
- **`AGENT_ROLE` does not save the selection call.** The skip check is on `self.agent and self.role`, not `cfg.agent_role` (`gpt_researcher/agent.py:388 @ 38bfe68`), so a configured role still costs a `choose_agent` LLM call.
- **The planning context is thin and unshaped.** It comes from one search with `retrievers[0]` only (`gpt_researcher/skills/researcher.py:70 @ 38bfe68`). The raw result list is placed into the f-string as `Context: {context}` with no formatting or truncation (`gpt_researcher/prompts.py:241 @ 38bfe68`). For local, Azure, and LangChain-document sources the initial search still goes to the web retriever, so the plan is shaped by web results rather than the documents (inferred from `gpt_researcher/skills/researcher.py:190-197, 395-397 @ 38bfe68`).
- **Hybrid mode plans twice.** Two concurrent `_get_context_by_web_search` calls each run their own initial search and their own sub-query generation (`gpt_researcher/skills/researcher.py:208-211 @ 38bfe68`). No plan is shared (inferred).
- **No feedback loop.** Results from the sub-queries never trigger a second planning round in the standard flow (`gpt_researcher/skills/researcher.py:395-435 @ 38bfe68`). Iterative refinement exists only in deep research, which is another report's area.
- **Duplicates and overlap are not checked.** The appended original query may duplicate a generated one. Nothing deduplicates the list (`gpt_researcher/skills/researcher.py:400-402 @ 38bfe68`).
- **Silent fallbacks hide planning failures.** An empty or unparseable reply becomes `[query]` (`gpt_researcher/actions/query_processing.py:38-39 @ 38bfe68`). A subtopic failure returns the seeds, possibly `[]` (`gpt_researcher/utils/llm.py:229-233 @ 38bfe68`). The multi_agents `call_model` ends after logging an exception without returning (`multi_agents/agents/utils/llms.py:38-40 @ 38bfe68`), so it returns `None`, and `plan.get(...)` in the editor would then raise (inferred, `multi_agents/agents/editor.py:45-55 @ 38bfe68`).
- **The fallback model is skipped for some errors.** The first fallback catches every exception, including failures that are not token-related, and only the third attempt switches models (`gpt_researcher/actions/query_processing.py:128-154 @ 38bfe68`). The reasoning effort is hard-coded to Medium instead of reading `cfg.reasoning_effort` (`gpt_researcher/actions/query_processing.py:124 @ 38bfe68`).
- **Plan revisions start from scratch.** On "revise", the editor prompt gets the initial research and the new feedback, but not the previous `sections` (`multi_agents/agents/editor.py:34-41, 101-121 @ 38bfe68`). Earlier feedback is also replaced, since `human_feedback` is one string (`multi_agents/memory/research.py:10 @ 38bfe68`).
- **The editor plans from a finished report.** The multi_agents editor works from a written report (`multi_agents/agents/researcher.py:50-51 @ 38bfe68`), not from sources. Its planning date is a format string the LLM is asked to echo, and the returned `date` comes from the LLM (`multi_agents/agents/editor.py:104, 120-121, 53 @ 38bfe68`).
- **Nested planning multiplies LLM and search calls.** One multi_agents run does a full GPTResearcher pass (1 initial search plus up to `MAX_ITERATIONS + 1` queries), then for each section another subtopic pass (1 initial search plus `MAX_ITERATIONS` queries) (inferred from the code paths above). No shared query budget caps the total.

## Files to read to build something similar

- `gpt_researcher/actions/query_processing.py`: sub-query generation, the model fallback chain, the MCP short-circuit, and robust normalization of the list.
- `gpt_researcher/prompts.py` (lines 213-259, 489-515, 573-593): the sub-query, agent-selection, and subtopic-outline prompts.
- `gpt_researcher/skills/researcher.py` (lines 59-119, 121-240, 296-435): initial search, plan, adding the original query, and parallel fan-out per source mode.
- `gpt_researcher/actions/agent_creator.py`: LLM role selection with layered JSON recovery and a default agent.
- `gpt_researcher/agent.py` (lines 149-186, 364-434): constructor knobs and the `conduct_research` orchestration order.
- `gpt_researcher/utils/llm.py` (lines 167-233) and `gpt_researcher/utils/validators.py`: a structured, Pydantic-parsed outline of subtopics.
- `gpt_researcher/config/variables/default.py` and `gpt_researcher/config/config.py`: the defaults and how environment variables override them.
- `multi_agents/agents/orchestrator.py`, `multi_agents/agents/editor.py`, `multi_agents/agents/human.py`, `multi_agents/agents/plan_review.py`: the planner, human approval loop, and per-section parallel graph.
- `multi_agents/agents/researcher.py`: how a section becomes a `subtopic_report` with `parent_query` and sibling headers.
- `deep_agents/agent.py` and `deep_agents/main.py`: planning left to an agent's todo list, driven by the prompt.
