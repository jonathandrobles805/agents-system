# gpt-researcher: citations and report writing

Scope: how the final report is written, how sources are attached and cited, and how the report is exported, in gpt-researcher at commit 38bfe68. All citations are `path:start-end @ 38bfe68`, relative to the repo root. Statements marked "(inferred)" are my reading of the code, not something the code states.

## Summary

- **The whole report body comes from one streamed LLM call.** `generate_report` picks a prompt by `report_type`, puts the full research context into it, and sends it to the smart LLM at temperature 0.35. If that call fails, it retries once with the system and user text merged into a single message (`gpt_researcher/actions/report_generation.py:250-327 @ 38bfe68`).
- **The citation style is entirely prompt-driven.** The prompt asks for `([in-text citation](url))` markdown hyperlinks at the end of a sentence or paragraph, in `{report_format}` style (APA by default), plus a reference list at the end with no duplicates (`gpt_researcher/prompts.py:277-316 @ 38bfe68`). Nothing in the runtime parses or checks the citations the model writes.
- **URLs reach the writer inline in the context.** Each document is rendered as `Source: <url>\nTitle: ...\nContent: ...` (`gpt_researcher/prompts.py:554-561 @ 38bfe68`). Separately, every URL that is scraped or prefetched is added to `researcher.visited_urls` (`gpt_researcher/skills/researcher.py:852-873, 955-984, 1177-1188 @ 38bfe68`).
- **A code-built reference list exists only in some paths.** `add_references` appends a sorted `## References` list of `visited_urls` (`gpt_researcher/actions/markdown_processing.py:105-131 @ 38bfe68`). The detailed-report orchestrator calls it (`backend/report_type/detailed_report/detailed_report.py:198-203 @ 38bfe68`), and deep_agents appends a `### Sources` list of its own (`deep_agents/tools.py:73-75 @ 38bfe68`). A plain `write_report()` call relies only on the model's own reference list (`gpt_researcher/agent.py:484-525 @ 38bfe68`).
- **Detailed reports are assembled from parts:** introduction, then a TOC, then subtopic reports written one after another, then a conclusion plus References. Two mechanisms keep subtopics from repeating each other. Each subtopic prompt receives the headers already written and the most similar earlier sections. A shared `visited_urls` set also stops a subtopic from re-scraping URLs that were already used (`backend/report_type/detailed_report/detailed_report.py:83-203 @ 38bfe68`; `gpt_researcher/prompts.py:621-637 @ 38bfe68`).
- **Length is only requested, never enforced.** `TOTAL_WORDS` (default 1200) is passed into the prompt as "at least N words" (`gpt_researcher/config/variables/default.py:24 @ 38bfe68`; `gpt_researcher/prompts.py:298 @ 38bfe68`). Output is capped by `SMART_TOKEN_LIMIT` (12000) (`gpt_researcher/actions/report_generation.py:302 @ 38bfe68`).
- **Citations are not verified at runtime.** The multi-agent fact checker sees only the draft, with no source text or URL list (`multi_agents/agents/fact_checker.py:13-28 @ 38bfe68`). The only citation check is the offline eval `citation_faithfulness`, which matches at domain level whether the domains listed in References also appear in the body (`evals/quality_eval/metrics.py:68-127 @ 38bfe68`).
- **PDF and DOCX export happens outside `gpt_researcher/`.** It lives in `multi_agents/agents/utils/file_formats.py`: md2pdf with a CSS file for PDF, and mistune to HTML then htmldocx for DOCX (`multi_agents/agents/utils/file_formats.py:40-104 @ 38bfe68`). The `report_format` constructor argument of `GPTResearcher` is stored but never read (`gpt_researcher/agent.py:62, 155 @ 38bfe68`).

## Report pipeline

### Single report (`research_report`, `resource_report`, `outline_report`, `custom_report`, `deep`)

1. `GPTResearcher.write_report()` passes `existing_headers`, `relevant_written_contents`, the context (`ext_context or self.context`), `custom_prompt` and pre-generated images to `ReportGenerator.write_report` (`gpt_researcher/agent.py:484-525 @ 38bfe68`).
2. `ReportGenerator.write_report` streams the selected images over the websocket (`gpt_researcher/skills/writer.py:65-75 @ 38bfe68`).
   - **Abstain guard:** if the context is empty, it returns a fixed "I could not gather any source material ... not able to produce a reliable, sourced report" message and makes no LLM call (`gpt_researcher/skills/writer.py:79-88 @ 38bfe68`).
   - It then builds `report_params` from `research_params`. It re-reads the live websocket and, for `subtopic_report`, adds `main_topic=parent_query`, `existing_headers` and `relevant_written_contents` (`gpt_researcher/skills/writer.py:38-47, 107-132 @ 38bfe68`).
3. `generate_report` chooses the prompt with `get_prompt_by_report_type`.
   - The mapping covers research, resource, outline, custom, subtopic and deep. Any other type, `detailed_report` included, logs a warning and falls back to `generate_report_prompt` (`gpt_researcher/prompts.py:852-876 @ 38bfe68`; `gpt_researcher/utils/enum.py:21-27 @ 38bfe68`).
   - Subtopic prompts get `existing_headers`, written contents and main topic as positional arguments. Every other type gets `(query, context, report_source)`. Both are passed `report_format=cfg.report_format`, `total_words=cfg.total_words` and `language=cfg.language` (`gpt_researcher/actions/report_generation.py:253-258 @ 38bfe68`).
   - A non-empty `custom_prompt` skips the template and sends `"{custom_prompt}\n\nContext: {context}"` (`gpt_researcher/actions/report_generation.py:255-256 @ 38bfe68`).
4. **Images:** valid image dicts become `![alt](url)` lines, appended under an "AVAILABLE IMAGES" instruction (`gpt_researcher/actions/report_generation.py:260-290 @ 38bfe68`).
5. **LLM call:** `smart_llm_model`, temperature 0.35, `stream=True`, `max_tokens=cfg.smart_token_limit`. On an exception it retries once with a single user message (`gpt_researcher/actions/report_generation.py:291-327 @ 38bfe68`).
6. **No post-processing.** The raw LLM string goes back to the caller. `write_report` adds no references and checks no links (`gpt_researcher/skills/writer.py:132-142 @ 38bfe68`; `gpt_researcher/agent.py:513-525 @ 38bfe68`).

**Deep research context (`deep`).** Each learning carries its citation inline as `"{learning} [Source: {url}]"`. Raw context fills any space left under `MAX_CONTEXT_WORDS = 25000`. `researcher.visited_urls` is then replaced with the merged URL list from every branch (`gpt_researcher/skills/deep_research.py:18, 630-661 @ 38bfe68`).

**Where citations come from in deep research.** Per-learning citations are extracted by the strategic LLM, which is asked for `{"insight": ..., "sourceUrl": "<url or empty string>"}` (`gpt_researcher/skills/deep_research.py:361-394 @ 38bfe68`). The parser also accepts a `Learning [url]:` line format and bare URLs (`gpt_researcher/skills/deep_research.py:156-217 @ 38bfe68`).

### Detailed report: introduction, subtopics, conclusion

The orchestrator for detailed reports is `DetailedReport.run`. It lives in `backend/` (outside the requested dirs) and is quoted here only where it meets this area:

1. **Initial research:** `conduct_research()` runs on the main query, and `global_urls` aliases the main researcher's `visited_urls` (`backend/report_type/detailed_report/detailed_report.py:92-94 @ 38bfe68`).
2. **Subtopics:** `get_subtopics()` runs `construct_subtopics` with `generate_subtopics_prompt`, which asks for "NOT be any duplicate subtopics" and at most `{max_subtopics}` (`gpt_researcher/skills/writer.py:214-241 @ 38bfe68`; `gpt_researcher/prompts.py:572-593 @ 38bfe68`; `gpt_researcher/utils/llm.py:190-214 @ 38bfe68`).
3. **Introduction:** written from the research context, not from the finished body, and before any subtopic is written (`backend/report_type/detailed_report/detailed_report.py:86 @ 38bfe68`; `gpt_researcher/skills/writer.py:193-202 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:12-60 @ 38bfe68`).
4. **Subtopic research:** subtopics are researched concurrently. Each gets its own `GPTResearcher(report_type="subtopic_report", parent_query=..., visited_urls=self.global_urls)`. It then generates H3 draft section titles, and these are parsed with `extract_headers` (`backend/report_type/detailed_report/detailed_report.py:108-171 @ 38bfe68`; `gpt_researcher/prompts.py:672-704 @ 38bfe68`).
5. **Subtopic writing:** subtopics are written **sequentially**, so each sees the earlier output. For each one:
   - **Similar-content lookup:** `get_similar_written_contents_by_draft_section_titles` queries with the subtopic and each draft title against `global_written_sections`. It uses an embedding compressor at similarity threshold 0.5, falls back to lexical ranking, dedupes, and returns at most 10 results (`gpt_researcher/skills/context_manager.py:89-174 @ 38bfe68`).
   - **Write:** the subtopic is written with `existing_headers` and those contents.
   - **Bookkeeping:** its sections go into `global_written_sections` via `extract_sections`, and its headers are appended to `existing_headers` (`backend/report_type/detailed_report/detailed_report.py:173-196 @ 38bfe68`; `gpt_researcher/actions/markdown_processing.py:45-74 @ 38bfe68`).
6. **Assembly:**
   - The TOC is built in code from the body headers (`gpt_researcher/actions/markdown_processing.py:76-103 @ 38bfe68`).
   - The conclusion is written from the report body (`gpt_researcher/skills/writer.py:144-181 @ 38bfe68`).
   - `add_references(conclusion, visited_urls)` attaches the References block.
   - The final string is `intro + toc + body + conclusion_with_references` (`backend/report_type/detailed_report/detailed_report.py:198-203 @ 38bfe68`).

### multi_agents (LangGraph) path

- **Per-section research:** each section is written by a fresh `GPTResearcher` with `report_type="subtopic_report"`. Its siblings are passed as `existing_headers` entries noted "covered by another section of this report". It receives no written contents, only header names (`multi_agents/agents/researcher.py:13-39 @ 38bfe68`).
- **WriterAgent:** produces only the TOC, introduction, conclusion and a `sources` list, as JSON. The sources are **LLM-written** APA strings such as `'-  Title, year, Author [source url](source)'`. Any `fact_check_notes` are injected with "You MUST revise the introduction and conclusion" (`multi_agents/agents/writer.py:6-71 @ 38bfe68`).
- **Graph order:** writer, then fact_checker, then either back to the writer (revise) or on to visualizer and publisher (`multi_agents/agents/orchestrator.py:86-104 @ 38bfe68`).
- **PublisherAgent:** concatenates title, date, introduction, TOC, sections, conclusion, visualizations and References. References are the writer's `sources` list (`multi_agents/agents/publisher.py:25-74 @ 38bfe68`).

### deep_agents path

- **Researcher subagent:** calls `deep_research` once per section and must "keep all in-text citations and source URLs" (`deep_agents/agent.py:47-60 @ 38bfe68`).
- **`deep_research` tool:** runs the full pipeline and appends `### Sources` from `get_source_urls()` (`deep_agents/tools.py:47-76 @ 38bfe68`).
- **Chief editor:** assembles `report.md`. The prompt tells it to remove per-section source lists and write "a single deduplicated **References** section ... containing every source cited across sections". It must "Never write a section's body from your own knowledge" (`deep_agents/agent.py:30-41 @ 38bfe68`). This deduplication is done by the LLM, not by code (inferred).

## Citation mechanics

- **URL tracking from retrieval onward:**
  - **Scraped URLs:** added in `_get_new_urls`, which also skips any URL already in the set (`gpt_researcher/skills/researcher.py:852-873 @ 38bfe68`).
  - **Prefetched content:** retrievers that return content themselves add their URLs to both `research_sources` and `visited_urls`. A comment explains why: "prefetched URLs must join visited_urls like scraped ones do ... or repeats re-merge and references vanish" (`gpt_researcher/skills/researcher.py:955-984 @ 38bfe68`).
  - **Why the prefetch path matters:** the retriever contract says snippets that were mistaken for full content once left "no verifiable citation" (`gpt_researcher/retrievers/base.py:11-24 @ 38bfe68`).
  - **MCP results:** get an inline `*Source: {title} ({url})*` line (`gpt_researcher/skills/researcher.py:797-814 @ 38bfe68`).
- **URL carried into the context:**
  - **Page metadata:** `source` is set from `page.get("source") or page.get("url")` (`gpt_researcher/context/retriever.py:24-36 @ 38bfe68`; `gpt_researcher/context/compression.py:213-225 @ 38bfe68`).
  - **Rendering:** `pretty_print_docs` prints `Source:`/`Title:`/`Content:` blocks (`gpt_researcher/prompts.py:554-561 @ 38bfe68`). The Granite families use a document role with `document_id = source` instead (`gpt_researcher/prompts.py:782-829 @ 38bfe68`).
  - **Curated sources:** when curation is on, they are re-serialized as `Title/Content/Source` (`gpt_researcher/skills/researcher.py:243-260 @ 38bfe68`).
- **In-text style:** the instruction is `([in-text citation](url))` at the end of the sentence or paragraph. It appears in the research, deep, subtopic, introduction and conclusion prompts (`gpt_researcher/prompts.py:309, 479, 664, 713, 746 @ 38bfe68`).
  - Only `generate_report_prompt` adds "Every substantive claim, figure or quote MUST carry an in-text citation ... Do NOT cite sources that do not appear in the provided information" (`gpt_researcher/prompts.py:310 @ 38bfe68`).
  - The quick-search summary uses numeric `[1], [2]` citations instead (`gpt_researcher/prompts.py:531-552 @ 38bfe68`).
- **Reference list:**
  - **Web source:** the prompt asks for all used URLs at the end, hyperlinked, deduplicated, with an APA-like example `Author, A. A. (Year, Month Date). Title of web page. Website Name. [url website](url)` (`gpt_researcher/prompts.py:278-285 @ 38bfe68`).
  - **Non-web source:** the prompt asks for document names instead (`gpt_researcher/prompts.py:286-289 @ 38bfe68`).
  - **Subtopic sections:** told "Must NOT have any introduction, conclusion, summary or reference section" (`gpt_researcher/prompts.py:663 @ 38bfe68`). In detailed mode, the single list therefore comes from `add_references` (inferred).
- **Code-built references:** `add_references` writes `- [url](url)` per URL, sorted so the output is deterministic (`gpt_researcher/actions/markdown_processing.py:105-131 @ 38bfe68`). It lists **every visited URL**, not only the URLs cited. That includes URLs that were scraped but filtered out of the context (inferred from `gpt_researcher/skills/researcher.py:1177-1188 @ 38bfe68`).
- **Verification:**
  - **gpt_researcher/ runtime:** no code compares the URLs in the report text against `visited_urls` or the context. A grep for citation logic finds only prompts and the deep-research parser (`gpt_researcher/skills/deep_research.py:42, 156-217 @ 38bfe68`).
  - **multi_agents fact checker:** receives intro, `research_data` and conclusion, and is asked to judge "based on the provided research context". No retrieved source text is in that draft (`multi_agents/agents/fact_checker.py:13-28 @ 38bfe68`). `research_data` holds the section drafts, so the check is internal consistency only (inferred).
  - **Offline eval:** `citation_faithfulness` = |body domains ∩ reference domains| / |reference domains|. It matches by **domain**, not by URL or claim (`evals/quality_eval/metrics.py:30-38, 50-61, 68-127 @ 38bfe68`). Claim support is a separate eval metric (`unsupported_claim`, `evals/quality_eval/metrics.py:451-471 @ 38bfe68`), covered by the evals study.

## Prompts

| Prompt | Where | Key text |
|---|---|---|
| `generate_report_prompt` | `gpt_researcher/prompts.py:261-316 @ 38bfe68` | "at least {total_words} words"; "You MUST determine your own concrete and valid opinion"; "MUST NOT include a table of contents"; "Do NOT cite sources that do not appear in the provided information." |
| `generate_resource_report_prompt` | `gpt_researcher/prompts.py:352-390 @ 38bfe68` | Bibliography recommendation report; "minimum length of {total_words} words"; "You MUST include all relevant source urls." |
| `generate_outline_report_prompt` | `gpt_researcher/prompts.py:398-415 @ 38bfe68` | Outline only; no citation instruction. |
| `generate_custom_report_prompt` | `gpt_researcher/prompts.py:392-396 @ 38bfe68` | Returns `"{context}"\n\n{query_prompt}`; ignores format, words and language. |
| `generate_deep_research_prompt` | `gpt_researcher/prompts.py:417-487 @ 38bfe68` | "Prioritize insights that emerged from deeper levels of research"; "Maintain proper citation of sources throughout"; default `total_words=2000`, but the caller always passes `cfg.total_words` (`gpt_researcher/actions/report_generation.py:258 @ 38bfe68`). |
| `generate_subtopic_report_prompt` | `gpt_researcher/prompts.py:595-670 @ 38bfe68` | "Content and Sections Uniqueness"; "Do not use any of the existing headers"; "While the previous section discussed [topic A], this section will explore [topic B]"; `max_subsections=5`; H2/H3 only. |
| `generate_draft_titles_prompt` | `gpt_researcher/prompts.py:672-704 @ 38bfe68` | H3 headers only; "Focus solely on creating headers, not content." |
| `generate_report_introduction` | `gpt_researcher/prompts.py:706-716 @ 38bfe68` | "preceded by an H1 heading"; in-text citations. |
| `generate_report_conclusion` | `gpt_researcher/prompts.py:719-753 @ 38bfe68` | "approximately 2-3 paragraphs"; add `## Conclusion` if missing; in-text citations. |
| `generate_subtopics_prompt` | `gpt_researcher/prompts.py:572-593 @ 38bfe68` | No duplicate subtopics; max `{max_subtopics}`. |
| `summarize_url` (inline) | `gpt_researcher/actions/report_generation.py:115-157 @ 38bfe68` | "Summarize the following content from {url}". |
| multi_agents writer | `multi_agents/agents/writer.py:6-63 @ 38bfe68` | JSON with `sources` "in markdown syntax and apa citation format". |
| deep_agents chief editor | `deep_agents/agent.py:11-45 @ 38bfe68` | "single deduplicated **References** section". |

**How the prompts are selected and called:**

- **System message:** the agent role prompt (`cfg.agent_role or researcher.role`) (`gpt_researcher/skills/writer.py:40 @ 38bfe68`).
- **Temperature:** 0.25 for introduction, conclusion and titles, 0.35 for the body (`gpt_researcher/actions/report_generation.py:48, 100, 194, 298 @ 38bfe68`).
- **Tone:** comes from the `Tone` enum, whose values are full descriptions, for example "Objective (impartial and unbiased presentation of facts and findings)" (`gpt_researcher/utils/enum.py:54-80 @ 38bfe68`).

## Config knobs

| Name | Default | Where read |
|---|---|---|
| `TOTAL_WORDS` | 1200 | `gpt_researcher/config/variables/default.py:24 @ 38bfe68`; used at `gpt_researcher/actions/report_generation.py:254, 258 @ 38bfe68` |
| `REPORT_FORMAT` (citation style) | "APA" | `gpt_researcher/config/variables/default.py:25 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:254, 258 @ 38bfe68` |
| `LANGUAGE` | "english" | `gpt_researcher/config/variables/default.py:32 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:45, 97, 254, 258 @ 38bfe68` |
| `REPORT_SOURCE` (web vs. documents reference wording) | "web" | `gpt_researcher/config/variables/default.py:33 @ 38bfe68`; `gpt_researcher/agent.py:154 @ 38bfe68`; `gpt_researcher/prompts.py:278 @ 38bfe68` |
| `SMART_LLM` / `SMART_TOKEN_LIMIT` | "openai:gpt-6-sol" / 12000 | `gpt_researcher/config/variables/default.py:9, 15 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:293-302 @ 38bfe68` |
| `AGENT_ROLE` | None | `gpt_researcher/config/variables/default.py:27 @ 38bfe68`; `gpt_researcher/skills/writer.py:40 @ 38bfe68` |
| `MAX_SUBTOPICS` | 3 | `gpt_researcher/config/variables/default.py:31 @ 38bfe68`; overridden by the constructor at `gpt_researcher/agent.py:159-161 @ 38bfe68` |
| `PROMPT_FAMILY` | "default" | `gpt_researcher/config/variables/default.py:35 @ 38bfe68`; `gpt_researcher/agent.py:186 @ 38bfe68` |
| `CURATE_SOURCES` | False | `gpt_researcher/config/variables/default.py:18 @ 38bfe68`; `gpt_researcher/skills/researcher.py:244 @ 38bfe68` |
| `IMAGE_GENERATION_ENABLED` / `_MAX_IMAGES` | False / 3 | `gpt_researcher/config/variables/default.py:55-56 @ 38bfe68` |
| `tone` (constructor) | `Tone.Objective` | `gpt_researcher/agent.py:64, 162 @ 38bfe68` |
| `max_subsections` (subtopic) | 5, hard-coded parameter default, not configurable | `gpt_researcher/prompts.py:603 @ 38bfe68` |
| `MAX_CONTEXT_WORDS` (deep) | 25000, module constant | `gpt_researcher/skills/deep_research.py:18 @ 38bfe68` |
| `publish_formats` (multi_agents task) | `{"markdown": True}` | `multi_agents/agents/publisher.py:9, 84-88 @ 38bfe68` |

Environment variables override config-file values for every key (`gpt_researcher/config/config.py:54-67 @ 38bfe68`).

## Weaknesses or gaps

1. **No runtime citation verification.**
   - Whether a URL appears in the context, whether a cited claim matches its source, and whether a link is real are all left to the prompt ("Do NOT cite sources that do not appear ...", `gpt_researcher/prompts.py:310 @ 38bfe68`).
   - The fact checker has no source text (`multi_agents/agents/fact_checker.py:13-28 @ 38bfe68`).
   - The eval metric works at domain level and runs offline only (`evals/quality_eval/metrics.py:96-105 @ 38bfe68`).
2. **References can overclaim.** `add_references` lists every visited URL, not the cited ones (`gpt_researcher/actions/markdown_processing.py:121-127 @ 38bfe68`). The eval README itself names this failure, "catches decorative refs" (`evals/README.md:190 @ 38bfe68`).
3. **Reference lists differ by path** (inferred):
   - A plain `write_report()` gets only the reference list the LLM writes (`gpt_researcher/agent.py:513-525 @ 38bfe68`).
   - Detailed reports get the code-built list (`backend/report_type/detailed_report/detailed_report.py:201-202 @ 38bfe68`).
   - multi_agents gets LLM-generated APA strings (`multi_agents/agents/writer.py:11 @ 38bfe68`).
   - deep_agents gets the code list per section, then an LLM merge (`deep_agents/tools.py:73-75 @ 38bfe68`; `deep_agents/agent.py:36-37 @ 38bfe68`).
4. **The introduction and conclusion ignore `REPORT_FORMAT`.** Their prompts take `report_format` with default "apa", but the callers never pass it (`gpt_researcher/actions/report_generation.py:42-46, 95-97 @ 38bfe68`; `gpt_researcher/prompts.py:707, 720 @ 38bfe68`).
5. **A custom prompt family does not reach the main body** (inferred). `write_introduction`, `write_report_conclusion` and draft titles all pass `prompt_family=self.researcher.prompt_family` (`gpt_researcher/skills/writer.py:169, 200, 261 @ 38bfe68`). `research_params`, used for the body, has no `prompt_family` key (`gpt_researcher/skills/writer.py:38-47 @ 38bfe68`). And `prompt_family` is a named constructor parameter, so it is not in `self.kwargs` either (`gpt_researcher/agent.py:84, 149 @ 38bfe68`). `generate_report` therefore falls back to the base `PromptFamily` (`gpt_researcher/actions/report_generation.py:224, 250 @ 38bfe68`).
6. **The `report_format` constructor argument is dead.** It is documented as "markdown, pdf, etc", stored on `self.report_format`, and never read. The prompts use `cfg.report_format` (the citation style) instead (`gpt_researcher/agent.py:62, 97, 155 @ 38bfe68`; `gpt_researcher/actions/report_generation.py:254, 258 @ 38bfe68`).
7. **Length is soft.** "at least {total_words} words" competes with `max_tokens=SMART_TOKEN_LIMIT` (12000), which on reasoning models also has to cover reasoning tokens (`gpt_researcher/config/variables/default.py:11-15 @ 38bfe68`). Nothing measures the result.
8. **Duplicate avoidance is prompt-only and partial.**
   - Uniqueness rests on the LLM honouring the existing headers and contents (`gpt_researcher/prompts.py:621-655 @ 38bfe68`). Similar contents are capped at 10 (`gpt_researcher/skills/context_manager.py:126-128 @ 38bfe68`).
   - The introduction is written before the body exists, so it cannot be kept from overlapping with it (`backend/report_type/detailed_report/detailed_report.py:86-87 @ 38bfe68`).
   - multi_agents passes sibling section names but no written content (`multi_agents/agents/researcher.py:28-35 @ 38bfe68`).
9. **A shared `visited_urls` can starve subtopics** (inferred). A URL the main research already scraped is skipped by later subtopic researchers (`gpt_researcher/skills/researcher.py:132-135, 858-862 @ 38bfe68`), so a subtopic loses its best source when the parent query already found it.
10. **Prompt quoting is fragile.** The context is put inside double quotes with no escaping (`gpt_researcher/prompts.py:294 @ 38bfe68`). The two non-web reference prompts end with a stray `"` (`gpt_researcher/prompts.py:288, 374 @ 38bfe68`).
11. **Export failures are quiet.** PDF and DOCX errors are printed and an empty path is returned (`multi_agents/agents/utils/file_formats.py:64-66, 102-104 @ 38bfe68`).

## Files to read to build something similar

- `gpt_researcher/actions/report_generation.py`: the single report-writing LLM call, prompt selection, image injection and the retry fallback.
- `gpt_researcher/skills/writer.py`: the `ReportGenerator` facade, the empty-context abstain guard, and intro/conclusion/subtopic wiring.
- `gpt_researcher/prompts.py`: every report prompt, the citation and reference wording, `pretty_print_docs` (how URLs enter the context), and the report-type factory.
- `gpt_researcher/actions/markdown_processing.py`: header and section extraction, the code-built TOC and `add_references`.
- `gpt_researcher/skills/researcher.py` (lines 852-990, 1155-1190): where URLs enter `visited_urls` and `research_sources`.
- `gpt_researcher/skills/context_manager.py`: similarity lookup of already-written sections, used for deduplication.
- `gpt_researcher/skills/deep_research.py` (lines 156-217, 361-394, 630-661): per-learning `sourceUrl` extraction and the `[Source: url]` context format.
- `backend/report_type/detailed_report/detailed_report.py`: the intro, subtopics, conclusion and references assembly order. It sits outside the requested dirs but is the only orchestrator.
- `multi_agents/agents/writer.py`, `publisher.py`, `utils/file_formats.py`: JSON intro/conclusion/sources, the layout template, and markdown to PDF/DOCX.
- `deep_agents/agent.py`, `deep_agents/tools.py`: editor/researcher prompts that keep citations through a merge step.
- `evals/quality_eval/metrics.py` (lines 30-127): the only citation check in the repo, useful as a starting point for a runtime verifier.
