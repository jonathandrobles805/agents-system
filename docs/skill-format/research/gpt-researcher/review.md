# gpt-researcher: reviewer and fact-checking in multi_agents/

Scope: the multi-agent team in `multi_agents/` (LangGraph and ag2 variants), its review, revise, fact-check and human-feedback loops, and any claim verification in `gpt_researcher/`, `deep_agents/` and `evals/`. All citations are `path:start-end @ 38bfe68`, relative to the repo root. Lines marked "(inferred)" are my reading of the code, not something the code or docs state.

## Summary

- There are two nested LangGraph graphs. The outer one (ChiefEditor) runs browser → planner → human → researcher → writer → fact_checker → visualizer → publisher, with two conditional loops: human→planner and fact_checker→writer (`multi_agents/agents/orchestrator.py:65-105 @ 38bfe68`). Each section gets its own inner graph (Editor) that runs researcher → reviewer ⇄ reviser (`multi_agents/agents/editor.py:131-149 @ 38bfe68`).
- The reviewer only checks the user's `guidelines`. It has no rubric of its own and nothing about facts or sources. If `follow_guidelines` is false, which it is in the shipped `task.json`, the reviewer is skipped and every draft is accepted on the first pass (`multi_agents/agents/reviewer.py:68-87 @ 38bfe68`, `multi_agents/task.json:11 @ 38bfe68`).
- A draft is accepted only when the reviewer replies with exactly `None` (`multi_agents/agents/utils/none_sentinels.py:12-27 @ 38bfe68`). Each loop has a cap that defaults to 3. When the counter passes the cap, the run force-accepts instead of failing (`multi_agents/agents/draft_review.py:1-31 @ 38bfe68`, `multi_agents/agents/editor.py:151-164 @ 38bfe68`).
- A `FactCheckerAgent` exists in the LangGraph variant. It is one LLM call over the assembled introduction, section texts and conclusion. It never sees the retrieved source documents, so it cannot check claims against evidence (`multi_agents/agents/fact_checker.py:10-32 @ 38bfe68`).
- When the fact-checker finds a problem, the writer can only rewrite the introduction and conclusion. Section bodies cannot change after the inner review loop (`multi_agents/agents/writer.py:39-57 @ 38bfe68`).
- Human-in-the-loop applies only to the section plan. You reply with exactly `no` to approve, or type feedback to trigger a replan, up to `max_plan_revisions` times (`multi_agents/agents/human.py:10-64 @ 38bfe68`, `multi_agents/agents/plan_review.py:1-23 @ 38bfe68`).
- The ag2 variant drives the same agent classes from a plain Python loop. It has no fact-checker and no visualizer, allows one human replan, and uses a `max_revisions` for-loop (`multi_agents/ag2/agents/orchestrator.py:126-215 @ 38bfe68`).
- `gpt_researcher/` has no claim-level fact-checking or hallucination check. What it does have: optional source curation by an LLM, off by default (`gpt_researcher/config/variables/default.py:18 @ 38bfe68`), and report-prompt instructions to prefer reliable sources (`gpt_researcher/prompts.py:306 @ 38bfe68`). Hallucination is measured only offline in `evals/hallucination_eval/` (`evals/hallucination_eval/evaluate.py:9-24 @ 38bfe68`).

## Agent roster

| Agent | Role | Inputs (state keys) | Outputs (state keys) | Cited |
|---|---|---|---|---|
| ChiefEditorAgent | Builds and runs the outer LangGraph, holds the loop caps, makes the output dir | `task` dict | final `ResearchState` | `multi_agents/agents/orchestrator.py:30-172 @ 38bfe68` |
| ResearchAgent ("browser" node) | Initial research on the whole query with `GPTResearcher` | `task.query`, `task.source` | `initial_research` | `multi_agents/agents/researcher.py:41-51 @ 38bfe68` |
| EditorAgent ("planner" node) | LLM plans the section headers, using human feedback if any | `initial_research`, `human_feedback`, `task.max_sections` | `title`, `date`, `sections` | `multi_agents/agents/editor.py:27-55 @ 38bfe68`, `multi_agents/agents/editor.py:101-121 @ 38bfe68` |
| HumanAgent ("human" node) | Asks for feedback on the plan over the console or websocket | `sections`, `task.include_human_feedback` | `human_feedback`, `plan_revision_count` | `multi_agents/agents/human.py:10-64 @ 38bfe68` |
| EditorAgent ("researcher" node) | Runs the inner graph once per section, in parallel, with `asyncio.gather` | `sections`, `title`, `task` | `research_data` (list of drafts) | `multi_agents/agents/editor.py:57-82 @ 38bfe68`, `multi_agents/agents/editor.py:181-192 @ 38bfe68` |
| ResearchAgent (inner "researcher") | Depth research on one subtopic, with sibling sections passed as `existing_headers` | `topic`, `task.query`, `sibling_sections` | `draft` = `{subtopic: report}` | `multi_agents/agents/researcher.py:26-66 @ 38bfe68` |
| ReviewerAgent | LLM review of one section draft against `task.guidelines` | `draft`, `revision_notes`, `task` | `review` (None = accept), `draft_revision_count` | `multi_agents/agents/reviewer.py:15-87 @ 38bfe68` |
| ReviserAgent | LLM rewrites the draft to address the review and returns JSON | `draft`, `review` | `draft`, `revision_notes` | `multi_agents/agents/reviser.py:21-74 @ 38bfe68` |
| WriterAgent | Writes the intro, conclusion, TOC and sources; rewrites headers to fit the guidelines | `title`, `research_data`, `fact_check_notes`, `task.guidelines` | `introduction`, `conclusion`, `table_of_contents`, `sources`, `headers` | `multi_agents/agents/writer.py:32-151 @ 38bfe68` |
| FactCheckerAgent | One LLM pass over the assembled draft, looking for inaccuracies or hallucinations | `introduction`, `research_data`, `conclusion` | `fact_check_notes` (None = accept), `fact_check_revision_count` | `multi_agents/agents/fact_checker.py:10-66 @ 38bfe68` |
| VisualizerAgent | LLM writes one Mermaid diagram from the research data, or `None` | `research_data` | `diagrams` | `multi_agents/agents/visualizer.py:12-56 @ 38bfe68` |
| PublisherAgent | Assembles the markdown layout and writes md/pdf/docx | full state, `task.publish_formats` | `report` | `multi_agents/agents/publisher.py:19-94 @ 38bfe68` |

The README says the team has 8 agents and lists Human, Chief Editor, Researcher, Editor, Reviewer, Revisor, Writer and Publisher. It does not mention the fact-checker or the visualizer (`multi_agents/README.md:16-24 @ 38bfe68`), so the docs lag behind the code (inferred). Every LLM call goes through `call_model`, which uses temperature 0 and the SMART provider config (`multi_agents/agents/utils/llms.py:10-31 @ 38bfe68`). The environment variable `STRATEGIC_LLM` overrides `task.model` (`multi_agents/main.py:58-65 @ 38bfe68`).

## Graph and loops

Outer graph (`StateGraph(ResearchState)`), from `multi_agents/agents/orchestrator.py:65-105 @ 38bfe68`:

```
browser -> planner -> human --accept--> researcher -> writer -> fact_checker --accept--> visualizer -> publisher -> END
              ^         |                                ^           |
              +-revise--+                                +--revise---+
```

Inner graph per section (`StateGraph(DraftState)`), run in parallel for each planned section (`multi_agents/agents/editor.py:57-82 @ 38bfe68`, `multi_agents/agents/editor.py:131-149 @ 38bfe68`):

```
researcher -> reviewer --accept--> END
                ^   |
                |   revise
              reviser
```

- State schemas: `ResearchState` (`multi_agents/memory/research.py:5-23 @ 38bfe68`) and `DraftState` (`multi_agents/memory/draft.py:5-12 @ 38bfe68`). The keys are plain, with no reducers. The `Annotated` and `operator` imports are unused.
- The outer graph is compiled without a checkpointer. The `MemorySaver` import is commented out (`multi_agents/agents/orchestrator.py:5 @ 38bfe68`, `multi_agents/agents/orchestrator.py:159-172 @ 38bfe68`). A `thread_id` is passed but nothing is persisted (inferred).
- LangGraph Studio uses `multi_agents/agent.py:graph` (`multi_agents/langgraph.json:6-8 @ 38bfe68`). That task sets no `include_human_feedback` and no `publish_formats` (`multi_agents/agent.py:3-17 @ 38bfe68`), so the publisher falls back to markdown only (`multi_agents/agents/publisher.py:8-9 @ 38bfe68`).
- Router functions: `_route_human_feedback` and `_route_fact_check` (`multi_agents/agents/orchestrator.py:107-135 @ 38bfe68`), and `_route_draft_review` (`multi_agents/agents/editor.py:151-164 @ 38bfe68`). All three catch the module's `Max...ExceededError` and return `"accept"`.

### ag2 variant

- The AG2 `ConversableAgent`s are created and put in a `GroupChat` with `max_round=1` and `speaker_selection_method="manual"` (`multi_agents/ag2/agents/orchestrator.py:55-111 @ 38bfe68`). They are only used to log messages, through `send(..., request_reply=False)` (`multi_agents/ag2/agents/orchestrator.py:113-124 @ 38bfe68`). The real work is done by the same Python agent classes the LangGraph variant uses (`multi_agents/ag2/agents/orchestrator.py:126-135 @ 38bfe68`). The AG2 agents never generate anything (inferred).
- The flow is a straight line: initial research, then plan, then at most one human replan, then parallel sections, then writer, then publisher. There is no fact-checker and no visualizer (`multi_agents/ag2/agents/orchestrator.py:171-215 @ 38bfe68`).
- Per-section loop: `for _ in range(max_revisions)` runs review, breaks on None, otherwise revises (`multi_agents/ag2/agents/orchestrator.py:137-163 @ 38bfe68`). After the last revision there is no final review, so the last draft is never checked (inferred). `sibling_sections` is not passed to depth research here (`multi_agents/ag2/agents/orchestrator.py:139-141 @ 38bfe68`).

## Review criteria and stop condition

**What the reviewer checks.** Only the user's `task.guidelines`, joined with `"- "` (`multi_agents/agents/reviewer.py:21-25 @ 38bfe68`). The system prompt reads: "Your goal is to review research drafts and provide feedback to the reviser only based on specific guidelines" (`multi_agents/agents/reviewer.py:4-6 @ 38bfe68`). The user prompt reads: "If not all of the guideline criteria are met, you should send appropriate revision notes. If the draft meets all the guidelines, please return None." (`multi_agents/agents/reviewer.py:34-41 @ 38bfe68`). The guidelines shipped in `task.json` cover format and language ("APA format", "written in spanish") plus one source rule: "Each sub section MUST include supporting sources using hyperlinks" (`multi_agents/task.json:13-17 @ 38bfe68`). The reviewer gets only the draft text, with no sources (`multi_agents/agents/reviewer.py:40 @ 38bfe68`).

**Later rounds.** Once there are `revision_notes`, the prompt adds: "Please provide additional feedback ONLY if critical ... If you think the article is sufficient or that non critical revisions are required, please aim to return None." (`multi_agents/agents/reviewer.py:28-38 @ 38bfe68`). This pushes the reviewer toward accepting.

**The reviser.** It is told to "address all of the points they raised" and "keep all other aspects of the draft the same", and it returns JSON with `draft` and `revision_notes` (`multi_agents/agents/reviser.py:5-12 @ 38bfe68`, `multi_agents/agents/reviser.py:36-51 @ 38bfe68`).

**When it accepts.**
- `follow_guidelines` is false: the review is `None`, so the draft is accepted at once (`multi_agents/agents/reviewer.py:68-87 @ 38bfe68`).
- The LLM answers exactly `None`. Surrounding whitespace and one pair of quotes are allowed, and matching ignores case (`multi_agents/agents/utils/none_sentinels.py:12-27 @ 38bfe68`). The docstring explains why the match is exact: so that "None of the criteria are met" does not count as approval (`multi_agents/agents/utils/none_sentinels.py:1-7 @ 38bfe68`).
- The cap is reached. `draft_revision_count` goes up by one for each non-None review (`multi_agents/agents/reviewer.py:84-87 @ 38bfe68`). The router raises when `count > max_draft_revisions`, which defaults to 3 (`multi_agents/agents/draft_review.py:1-31 @ 38bfe68`), and the edge turns that into accept (`multi_agents/agents/editor.py:151-164 @ 38bfe68`). With the default of 3, that is at most 3 reviser passes and 4 reviewer passes. The 4th review is dropped even if it is not None (inferred from `>`). Setting the cap to `null` turns force-accept off (`multi_agents/agents/draft_review.py:13 @ 38bfe68`).

**Fact-check loop.** It is built the same way: `fact_check_notes` None means accept, otherwise `count > max_fact_check_revisions` (default 3) raises and the edge force-accepts (`multi_agents/agents/fact_review.py:1-23 @ 38bfe68`, `multi_agents/agents/orchestrator.py:123-135 @ 38bfe68`). Tests pin the force-accept behaviour for both loops (`tests/test_multi_agents_revision_caps.py:71-106 @ 38bfe68`).

**Human plan loop.** Feedback that is empty or exactly `no` counts as approval. Anything else increments `plan_revision_count` (`multi_agents/agents/human.py:50-64 @ 38bfe68`, `multi_agents/agents/utils/none_sentinels.py:30-42 @ 38bfe68`). The planner injects the feedback with: "You must plan the sections based on the human feedback." (`multi_agents/agents/editor.py:105-109 @ 38bfe68`). The router force-accepts past `max_plan_revisions` (`multi_agents/agents/plan_review.py:8-23 @ 38bfe68`, `multi_agents/agents/orchestrator.py:107-121 @ 38bfe68`). In websocket mode the agent reads from a server-owned queue, or falls back to `receive_text()`. Any exception is logged and treated as no feedback, which means accept (`multi_agents/agents/human.py:20-43 @ 38bfe68`).

## Fact-checking

**What exists**
- `FactCheckerAgent` (LangGraph variant only). System prompt: "identify potential factual inaccuracies, hallucinations, or inconsistencies based on the provided research context". User prompt: "If you find critical errors, provide a list of them ... If the draft is factually sound, return exactly the string 'None'." (`multi_agents/agents/fact_checker.py:20-29 @ 38bfe68`). The "draft" it reads is built from `introduction`, `research_data` (the section reports) and `conclusion` (`multi_agents/agents/fact_checker.py:13-18 @ 38bfe68`). No scraped context, source documents or URLs are passed separately. The "research context" the prompt mentions is the same text being checked, so this is a self-consistency and plausibility check by the LLM, not verification against evidence (inferred).
- Its notes go back to the writer: "Fact Checker Notes: {fact_notes}. You MUST revise the introduction and conclusion to address these issues." (`multi_agents/agents/writer.py:39-40 @ 38bfe68`). The writer produces only the intro, conclusion, TOC and sources (`multi_agents/agents/writer.py:6-13 @ 38bfe68`), so an error the fact-checker flags inside a section body cannot be fixed. The loop then runs until the cap and force-accepts (inferred).
- `SourceCurator` in `gpt_researcher/` asks an LLM to rank scraped sources on relevance, credibility, currency, objectivity and quantitative value (`gpt_researcher/prompts.py:319-345 @ 38bfe68`, `gpt_researcher/skills/curator.py:20-28 @ 38bfe68`). It runs only when `CURATE_SOURCES` is on (`gpt_researcher/skills/researcher.py:244-246 @ 38bfe68`), and that defaults to `False` (`gpt_researcher/config/variables/default.py:18 @ 38bfe68`). It filters sources; it does not check claims.
- Report prompt guidance only: "You MUST prioritize the relevance, reliability, and significance of the sources you use." (`gpt_researcher/prompts.py:306 @ 38bfe68`, inside `generate_report_prompt` starting at `gpt_researcher/prompts.py:262 @ 38bfe68`).
- `deep_agents/` has no reviewer subagent. The chief-editor prompt has a "Review" step that reads drafts and sends back ones that are "off-topic, shallow, or violates the guidelines" (`deep_agents/agent.py:27-29 @ 38bfe68`), and a rule: "Never write a section's body from your own knowledge" (`deep_agents/agent.py:40-41 @ 38bfe68`). The only subagent is `researcher` (`deep_agents/agent.py:72-89 @ 38bfe68`). A benchmark tool guide asks the agent to "verify load-bearing specifics (scores, prices, versions, names, dates) with quick_search" (`deep_agents/benchmark.py:70-73 @ 38bfe68`). That is a prompt instruction in a benchmark harness, with no check behind it.
- Offline evaluation: `evals/hallucination_eval/` judges a report against the research context, using `judges`' `HaluEvalDocumentSummaryNonFactual` (`evals/hallucination_eval/evaluate.py:9-24 @ 38bfe68`, `evals/hallucination_eval/evaluate.py:26-49 @ 38bfe68`, `evals/hallucination_eval/run_eval.py:116-133 @ 38bfe68`). It is a measurement tool and is not part of any run.

**What does not exist**
- No claim-level fact-checking: nothing extracts claims, maps a claim to a source, checks an entailment against the scraped text, or checks whether a cited URL supports the sentence. I grepped `gpt_researcher/`, `deep_agents/` and `multi_agents/` for `hallucinat`, `fact.check`, `verif`, `ground`, `faithful` and `critique`. The only hits were the items above, retriever comments about "verifiable citation" (`gpt_researcher/retrievers/base.py:19 @ 38bfe68`), and unrelated scraper and SSL code.
- No reviewer or fact-check stage in the single-agent `GPTResearcher` pipeline. The multi-agent researcher calls `conduct_research()` and then `write_report()`, with nothing in between (`multi_agents/agents/researcher.py:17-24 @ 38bfe68`).
- No fact-checker in the ag2 variant (`multi_agents/ag2/agents/orchestrator.py:126-135 @ 38bfe68`).

## Config knobs

From `multi_agents/task.json` (`multi_agents/task.json:1-19 @ 38bfe68`) and the code that reads them:

| Field | Effect | Default / where read |
|---|---|---|
| `query` | research topic | `multi_agents/agents/researcher.py:41-44 @ 38bfe68` |
| `model` | model for every `call_model`; `STRATEGIC_LLM` env overrides it | `multi_agents/agents/utils/llms.py:10-20 @ 38bfe68`, `multi_agents/main.py:58-65 @ 38bfe68` |
| `max_sections` | cap on planned sections | `multi_agents/agents/editor.py:38 @ 38bfe68`, `multi_agents/agents/editor.py:116 @ 38bfe68` |
| `include_human_feedback` | turns on the plan feedback prompt (false in task.json) | `multi_agents/agents/human.py:18 @ 38bfe68`, `multi_agents/task.json:10 @ 38bfe68` |
| `max_plan_revisions` | human replan cap, default 3; `null` means no cap | `multi_agents/agents/plan_review.py:1 @ 38bfe68`, `multi_agents/agents/orchestrator.py:116-117 @ 38bfe68` |
| `follow_guidelines` | turns on the reviewer and guideline-aware writing (false in task.json) | `multi_agents/agents/reviewer.py:71-73 @ 38bfe68`, `multi_agents/agents/writer.py:36-37 @ 38bfe68` |
| `guidelines` | the reviewer's only criteria; also used by the writer and header rewrite | `multi_agents/agents/reviewer.py:22-25 @ 38bfe68`, `multi_agents/agents/writer.py:73-96 @ 38bfe68` |
| `max_draft_revisions` | reviewer/reviser cap, default 3; not in task.json or README | `multi_agents/agents/draft_review.py:1 @ 38bfe68`, `multi_agents/agents/editor.py:158-160 @ 38bfe68` |
| `max_fact_check_revisions` | writer/fact-checker cap, default 3; not in task.json or README | `multi_agents/agents/fact_review.py:1 @ 38bfe68`, `multi_agents/agents/orchestrator.py:130-131 @ 38bfe68` |
| `source` | `web` or `local` | `multi_agents/agents/researcher.py:44 @ 38bfe68`, `multi_agents/README.md:72 @ 38bfe68` |
| `publish_formats` | md/pdf/docx; markdown-only if missing | `multi_agents/agents/publisher.py:84-88 @ 38bfe68` |
| `verbose` | logs the review text and revision notes | `multi_agents/agents/reviewer.py:49-60 @ 38bfe68`, `multi_agents/agents/reviser.py:58-69 @ 38bfe68` |
| `max_revisions` (ag2 only) | per-section review loop count, default 3 | `multi_agents/ag2/agents/orchestrator.py:149 @ 38bfe68`, `multi_agents/ag2/task.json:4 @ 38bfe68` |

## Weaknesses or gaps

- **LLM failure is treated as acceptance.** `call_model` catches every exception and returns `None` (`multi_agents/agents/utils/llms.py:38-40 @ 38bfe68`). In the reviewer, a `None` response fails the sentinel test (`multi_agents/agents/utils/none_sentinels.py:20-21 @ 38bfe68`) but is then returned unchanged as `None`, which the router reads as accept (`multi_agents/agents/reviewer.py:64-66 @ 38bfe68`, `multi_agents/agents/draft_review.py:17-18 @ 38bfe68`). The fact-checker behaves the same way: it logs "found issues: None" and accepts (`multi_agents/agents/fact_checker.py:49-61 @ 38bfe68`, `multi_agents/agents/fact_review.py:9-10 @ 38bfe68`) (inferred). The reviser would crash on `None.get` instead (`multi_agents/agents/reviser.py:56-74 @ 38bfe68`) (inferred).
- **Caps pass a draft silently.** Force-accept carries the draft forward with unresolved notes, and nothing marks the report as unreviewed (`multi_agents/agents/editor.py:151-164 @ 38bfe68`, `multi_agents/agents/orchestrator.py:123-135 @ 38bfe68`). The README says the plan cap "exits with a clear error" (`multi_agents/README.md:69 @ 38bfe68`), which contradicts the force-accept in `multi_agents/agents/orchestrator.py:107-121 @ 38bfe68`.
- **The reviewer has no default rubric.** With the shipped config the review loop does nothing (`multi_agents/task.json:11 @ 38bfe68`, `multi_agents/agents/reviewer.py:82-83 @ 38bfe68`), and when it does run it checks guidelines, not correctness. That conflicts with the README's "Validates the correctness of the research results" (`multi_agents/README.md:21 @ 38bfe68`).
- **The fact-checker has no evidence.** It never receives the sources, and section bodies cannot be fixed after it runs (see Fact-checking). It also checks the whole report in one prompt that contains all the section text, which may hit context limits on long reports (inferred).
- **The reviewer and reviser see only the draft.** No sources or research context are passed, so a guideline such as "each sub section MUST include supporting sources" can only be checked for whether hyperlinks are present, not whether they are relevant (`multi_agents/agents/reviewer.py:40 @ 38bfe68`) (inferred).
- **Minor:** `"- ".join` leaves the first guideline without a bullet (`multi_agents/agents/reviewer.py:25 @ 38bfe68`). The reviser's JSON `draft` shape is free-form, and the publisher copes by stringifying dict values (`multi_agents/agents/reviser.py:5-12 @ 38bfe68`, `multi_agents/agents/publisher.py:30-37 @ 38bfe68`).
- **ag2 drift:** no fact-check, a single replan, no final review after the last revision, and no `sibling_sections` (see the ag2 variant section).
- **No checkpointer,** so a human pause cannot be resumed, and the LangGraph `interrupt` mechanism is not used; the human node blocks on `input()` or the websocket instead (`multi_agents/agents/orchestrator.py:5 @ 38bfe68`, `multi_agents/agents/human.py:45-48 @ 38bfe68`).

## Files to read to build something similar

- `multi_agents/agents/orchestrator.py` shows the outer graph, its nodes, conditional edges and force-accept routers.
- `multi_agents/agents/editor.py` shows the parallel inner graph per section and the review-loop wiring.
- `multi_agents/agents/reviewer.py` has the reviewer prompt, the "only if critical" second-round softening, and the counter increment.
- `multi_agents/agents/reviser.py` has the revision prompt and its JSON contract.
- `multi_agents/agents/draft_review.py`, `fact_review.py` and `plan_review.py` are three small, testable routers with caps and a `None` opt-out.
- `multi_agents/agents/utils/none_sentinels.py` shows exact-match accept sentinels and explains why substring matching is unsafe.
- `multi_agents/agents/fact_checker.py` is the fact-check pass as built, a template for what to extend with real sources.
- `multi_agents/agents/human.py` shows the console and websocket human feedback paths and how approval is parsed.
- `multi_agents/memory/research.py` and `multi_agents/memory/draft.py` are the state schemas for the two graphs.
- `multi_agents/agents/writer.py` shows how fact-check notes come back into writing, and how little the writer can change.
- `multi_agents/ag2/agents/orchestrator.py` is the same pipeline as a plain async loop, a minimal non-graph version.
- `tests/test_multi_agents_revision_caps.py` pins the loop-cap behaviour.
- `evals/hallucination_eval/evaluate.py` and `run_eval.py` are an offline report-vs-context hallucination judge that could be adapted into an inline check.
