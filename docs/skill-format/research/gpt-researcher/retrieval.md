# gpt-researcher: retrieval and source curation

Commit `38bfe68`. All paths are relative to the repo root. Line ranges were checked against the clone. "(inferred)" marks a conclusion drawn from the code that no code or comment states outright.

## Summary

- Retrieval is search, then scrape, then filter, per sub-query. Each sub-query runs every configured non-MCP retriever. The result URLs are deduplicated against a researcher-wide `visited_urls` set, scraped in parallel, and then cut to a small context by a pluggable chunk filter (`gpt_researcher/skills/researcher.py:551-683 @ 38bfe68`, `gpt_researcher/skills/researcher.py:890-1063 @ 38bfe68`).
- More than 20 search backends sit behind one `search(max_results)` contract, with Tavily as the default. Installed packages can add more through an entry-point group (`gpt_researcher/actions/retriever.py:12-148 @ 38bfe68`, `gpt_researcher/actions/retriever.py:197-205 @ 38bfe68`). A `requires_scraping` flag says whether a retriever returns links to fetch or content it has already fetched (`gpt_researcher/retrievers/base.py:1-61 @ 38bfe68`).
- Each retriever returns `MAX_SEARCH_RESULTS_PER_QUERY` = 5 results per sub-query (`gpt_researcher/config/variables/default.py:22 @ 38bfe68`, `gpt_researcher/skills/researcher.py:912-914 @ 38bfe68`).
- The context filter is set by `CONTEXT_FILTER` (`auto|jev|keyword|embeddings|none`). The default `auto` uses keyword BM25 unless a `TYPESAFE_API_KEY` is set, in which case it uses the Jev usefulness scorer. Every failure falls back to keyword (`gpt_researcher/context/select.py:1-101 @ 38bfe68`). Small inputs (<8000 chars and ≤10 pages) skip filtering altogether (`gpt_researcher/context/select.py:74-77 @ 38bfe68`).
- The filters split text into 1000-char chunks with 10% overlap, after a 50,000-char cap per page. BM25 keeps chunks that score at least 50% of the best chunk, up to 25 of them (`gpt_researcher/context/lexical.py:90-104 @ 38bfe68`, `gpt_researcher/context/select.py:31-35 @ 38bfe68`, `gpt_researcher/context/retriever.py:9-13 @ 38bfe68`). A benchmark in `evals/context_filter` justifies these choices (`evals/context_filter/README.md:97-140 @ 38bfe68`).
- The scraper rejects pages that are too short (<100 chars), anti-bot pages, word-list dumps and raw PDF bytes, and blocks SSRF targets. It retries a page as PDF when the bytes look like an unextracted PDF (`gpt_researcher/scraper/scraper.py:32-113 @ 38bfe68`, `gpt_researcher/scraper/scraper.py:230-364 @ 38bfe68`).
- The LLM "source curator" is off by default (`CURATE_SOURCES: False`). It is one SMART_LLM call over the whole joined context (`gpt_researcher/config/variables/default.py:18 @ 38bfe68`, `gpt_researcher/skills/curator.py:38-114 @ 38bfe68`).
- MCP retrieval works in three stages: list the tools, have the LLM pick 3, then make one LLM turn with the tools bound. Its output is appended to the web context **without** passing through the chunk filter. The `fast` strategy (the default) runs it once and reuses the cached result for every sub-query (`gpt_researcher/retrievers/mcp/retriever.py:116-193 @ 38bfe68`, `gpt_researcher/skills/researcher.py:342-393 @ 38bfe68`, `gpt_researcher/skills/researcher.py:778-829 @ 38bfe68`).

## How it works

1. **Choosing retrievers.** `get_retrievers` resolves the retriever list in this order: header `retrievers`, header `retriever`, `cfg.retrievers`, `cfg.retriever`, then the default (Tavily). It strips whitespace and replaces any unknown name with Tavily (`gpt_researcher/actions/retriever.py:151-194 @ 38bfe68`). `Config` validates the comma-separated `RETRIEVER` env value and falls back to `["tavily"]` with a warning when a name is invalid (`gpt_researcher/config/config.py:69-75 @ 38bfe68`, `gpt_researcher/config/config.py:185-198 @ 38bfe68`). Passing `mcp_configs` to `GPTResearcher` appends `"mcp"` to `cfg.retrievers` without touching `os.environ` (`gpt_researcher/agent.py:312-338 @ 38bfe68`). The retriever list is built right after that (`gpt_researcher/agent.py:193 @ 38bfe68`).

2. **Branching on the source type.** `conduct_research` branches on `source_urls`, then on `report_source`: `web`, `local`, `hybrid`, `azure`, `langchain_documents` and `langchain_vectorstore` (`gpt_researcher/skills/researcher.py:168-240 @ 38bfe68`).
   - **Local:** `DocumentLoader(cfg.doc_path)` loads every file. The whole document set is then passed as `scraped_data` to every sub-query (`gpt_researcher/skills/researcher.py:190-197 @ 38bfe68`).
   - **Hybrid:** a local-docs pass and a web pass run concurrently and are joined by `join_local_web_documents` (`gpt_researcher/skills/researcher.py:199-219 @ 38bfe68`). The join produces `"Context from local documents: ...\n\nContext from web sources: ..."` (`gpt_researcher/prompts.py:563-566 @ 38bfe68`).

3. **Initial search, used for planning.** `_get_context_by_web_search` first searches the original query with `retrievers[0]` only, capped at `max_search_results_per_query`, and then plans sub-queries from those results (`gpt_researcher/skills/researcher.py:59-84 @ 38bfe68`, `gpt_researcher/skills/researcher.py:395-397 @ 38bfe68`). The original query is appended as an extra sub-query unless the report is a subtopic report (`gpt_researcher/skills/researcher.py:400-402 @ 38bfe68`). When no documents were supplied, the planning results are also scraped and filtered, so that their content is kept (`gpt_researcher/skills/researcher.py:416-422 @ 38bfe68`, `gpt_researcher/skills/researcher.py:875-888 @ 38bfe68`). This initial web search runs even in `local` mode, because the local path also calls `_get_context_by_web_search` (inferred from `gpt_researcher/skills/researcher.py:197 @ 38bfe68` and `:396 @ 38bfe68`).

4. **Fanning out sub-queries.** All sub-queries run concurrently through `asyncio.gather`. Empty results are dropped and the rest are joined with a space into one context string (`gpt_researcher/skills/researcher.py:423-436 @ 38bfe68`).

5. **Searching within a sub-query.** `_search_relevant_source_urls` instantiates each non-MCP retriever with `(query, query_domains=...)` and calls `search(max_results=cfg.max_search_results_per_query)` on a worker thread (`gpt_researcher/skills/researcher.py:890-916 @ 38bfe68`). It then splits each result by `requires_scraping`:
   - `True`: the URL is always scraped.
   - `False`: the retriever's `raw_content` is used directly and the URL is added to `visited_urls`.
   - Undeclared: the legacy heuristic applies: `raw_content` longer than 100 chars counts as prefetched (`elif raw_content and len(raw_content) > 100`, `gpt_researcher/skills/researcher.py:931-994 @ 38bfe68`).

   PubMed Central and Custom declare `False`. Tavily, DuckDuckGo and Searx declare `True` (`gpt_researcher/retrievers/pubmed_central/pubmed_central.py:53 @ 38bfe68`, `gpt_researcher/retrievers/custom/custom.py:11-13 @ 38bfe68`, `gpt_researcher/retrievers/tavily/tavily_search.py:23-25 @ 38bfe68`).

6. **URL dedup and order.** The candidate URLs go through `dict.fromkeys`, then `_get_new_urls`. That function drops anything already in `researcher.visited_urls` and adds the new URLs to the set *before* they are scraped (`gpt_researcher/skills/researcher.py:852-873 @ 38bfe68`, `gpt_researcher/skills/researcher.py:1004-1021 @ 38bfe68`). The surviving URLs are then **randomly shuffled** (`gpt_researcher/skills/researcher.py:1022 @ 38bfe68`). The `Scraper` constructor deduplicates once more (`gpt_researcher/scraper/scraper.py:134-138 @ 38bfe68`). `visited_urls` is not cleared per run on purpose, so detailed and deep research can share it with child researchers (`gpt_researcher/skills/researcher.py:132-135 @ 38bfe68`, `gpt_researcher/skills/deep_research.py:452-460 @ 38bfe68`).

7. **Scraping.** `BrowserManager.browse_urls` calls `scrape_urls` with a `WorkerPool(max_scraper_workers, scraper_rate_limit_delay)`. It records the scraped pages as research sources and keeps the top 4 images, deduplicated by hash (`gpt_researcher/skills/browser.py:25-87 @ 38bfe68`, `gpt_researcher/skills/browser.py:89-118 @ 38bfe68`).
   - **Backend choice:** `Scraper.get_scraper` sends a URL whose path ends in `.pdf` to `PDFScraper` and an arxiv.org host to `ArxivScraper`. Everything else goes to the `SCRAPER` setting (`bs`, `web_base_loader`, `browser`, `nodriver`, `tavily_extract` or `firecrawl`) (`gpt_researcher/scraper/scraper.py:366-415 @ 38bfe68`).
   - **Default `bs` fetch:** a streamed GET with a 10-second timeout. It retries once on 429/5xx, retries once on 403 with a transparent `GPT-Researcher/1.0` user agent, skips any status ≥400, and skips bodies over 10 MB (`gpt_researcher/scraper/beautiful_soup/beautiful_soup.py:10-17 @ 38bfe68`, `gpt_researcher/scraper/beautiful_soup/beautiful_soup.py:102-168 @ 38bfe68`).
   - **Cleaning:** removes script, style, footer, header, nav, menu, sidebar and svg tags, plus elements with nav/menu/sidebar/footer classes. Text is then extracted block by block (`gpt_researcher/scraper/utils.py:128-158 @ 38bfe68`, `gpt_researcher/scraper/utils.py:224-244 @ 38bfe68`).

8. **Page quality gates.** `extract_data_from_url` first validates the URL against SSRF and local-file targets. It then rejects a page as failed (`raw_content: None`) when the content:
   - is under 100 chars;
   - matches an anti-bot marker in its first 5000 chars;
   - is a word list (≥200k chars with fewer than 1 sentence terminator per 5000 chars);
   - looks like raw PDF bytes. In that case it retries with `PDFScraper` first.

   `run()` drops every failed row (`gpt_researcher/scraper/scraper.py:230-313 @ 38bfe68`, `gpt_researcher/scraper/scraper.py:158-194 @ 38bfe68`, `gpt_researcher/scraper/scraper.py:41-89 @ 38bfe68`).

9. **Optional vector store.** If a LangChain vector store was supplied, scraped pages are also split into chunks (1000 chars, overlap 200) and added to it (`gpt_researcher/skills/researcher.py:1060-1061 @ 38bfe68`, `gpt_researcher/vector_store/vector_store.py:17-60 @ 38bfe68`). In `langchain_vectorstore` mode nothing is scraped. Each sub-query runs `asimilarity_search(k=8, filter)` instead (`gpt_researcher/skills/researcher.py:296-327 @ 38bfe68`, `gpt_researcher/skills/context_manager.py:66-87 @ 38bfe68`).

10. **Chunk selection.** `ContextManager.get_similar_content_by_query` calls `select_context(query, pages, cfg, max_results=10)` (`gpt_researcher/skills/context_manager.py:38-64 @ 38bfe68`). The modes are:
    - **none:** every page, in full.
    - **Small-input shortcut:** used when the total is under `COMPRESSION_THRESHOLD` (8000) chars and there are ≤10 pages.
    - **jev:** each chunk is scored 0–3 by a remote model on a four-level rubric (`"Unrelated to the question"` … `"Directly answers the question with specific facts"`). The filter keeps chunks scoring ≥ `JEV_MIN_SCORE` 1.5, up to 10 (`gpt_researcher/context/jev_filter.py:37-42 @ 38bfe68`, `gpt_researcher/context/jev_filter.py:90-125 @ 38bfe68`, `gpt_researcher/context/jev_filter.py:173-190 @ 38bfe68`).
    - **embeddings:** a LangChain `EmbeddingsFilter` at `similarity_threshold` (cfg 0.42) over chunks of 1000 chars with overlap 100. It is bounded by `EMBEDDING_TIMEOUT` (120 s) (`gpt_researcher/context/compression.py:171-232 @ 38bfe68`, `gpt_researcher/context/compression.py:36-74 @ 38bfe68`).
    - **keyword (the fallback):** BM25 with k1 1.5, b 0.75, light plural stemming and a stopword list. It keeps chunks scoring ≥0.5 × the best score, capped at `KEYWORD_MAX_RESULTS` 25. If no chunk shares a term with the query, it returns the first chunks in page order (`gpt_researcher/context/lexical.py:19-107 @ 38bfe68`, `gpt_researcher/context/select.py:99-101 @ 38bfe68`).

    The selected chunks are rendered as `Source: <url>\nTitle: <title>\nContent: <chunk>` (`gpt_researcher/prompts.py:555-561 @ 38bfe68`).

11. **MCP path.** `_get_mcp_strategy` returns `fast`, `deep` or `disabled` (`gpt_researcher/skills/researcher.py:441-465 @ 38bfe68`). The constructor maps the old names `optimized` and `comprehensive` onto these (`gpt_researcher/agent.py:234-267 @ 38bfe68`).
    - **`fast`:** MCP runs once on the original query, under a lock, and is cached. Every sub-query then reuses `.copy()` of the cache (`gpt_researcher/skills/researcher.py:348-376 @ 38bfe68`, `gpt_researcher/skills/researcher.py:598-610 @ 38bfe68`).
    - **`deep`:** MCP runs once per sub-query (`gpt_researcher/skills/researcher.py:611-622 @ 38bfe68`).
    - **Skipping redundant Tavily:** MCP is skipped when every MCP server is a Tavily server and direct Tavily is already active (`gpt_researcher/skills/researcher.py:523-548 @ 38bfe68`, `gpt_researcher/skills/researcher.py:572-584 @ 38bfe68`).
    - **Inside `MCPRetriever.search_async`:**
      1. Load all tools from `MultiServerMCPClient`. The transport is inferred from the URL scheme: ws/wss gives websocket, http/https gives streamable_http, anything else stdio (`gpt_researcher/mcp/client.py:41-116 @ 38bfe68`).
      2. The STRATEGIC_LLM picks tools at temperature 0 with the prompt "select EXACTLY {max_tools} tools" (`gpt_researcher/prompts.py:54-83 @ 38bfe68`). The answer is capped and deduplicated in code. If parsing fails, a keyword-pattern fallback picks the tools instead (`gpt_researcher/mcp/tool_selector.py:37-135 @ 38bfe68`, `gpt_researcher/mcp/tool_selector.py:171-212 @ 38bfe68`).
      3. One `ainvoke` call with the tools bound. Every returned tool call is executed, each result is normalized to `{title, href, body}`, and the LLM's own `content` is added as a pseudo-source at `mcp://llm_analysis` (`gpt_researcher/mcp/research.py:34-156 @ 38bfe68`, `gpt_researcher/mcp/research.py:158-271 @ 38bfe68`).

      Results are truncated to `max_results` (`gpt_researcher/retrievers/mcp/retriever.py:157-160 @ 38bfe68`).
    - **Merging:** `_combine_mcp_and_web_context` puts the filtered web context first, then each MCP item with a `*Source: title (url)*` line, separated by `---` (`gpt_researcher/skills/researcher.py:778-829 @ 38bfe68`).

12. **Other callers.** `quick_search` searches the primary retriever, or all retrievers merged by URL, and does no scraping (`gpt_researcher/agent.py:552-639 @ 38bfe68`). The `deep_agents` `quick_search` tool wraps it (`deep_agents/tools.py:26-45 @ 38bfe68`). The multi-agent `ResearchAgent` simply constructs `GPTResearcher` and calls `conduct_research` (`multi_agents/agents/researcher.py:13-22 @ 38bfe68`).

## Source curation and filtering

- **Domain filtering at search time.** `query_domains` is passed to every retriever (`gpt_researcher/skills/researcher.py:908 @ 38bfe68`). Tavily turns any `site:` operators in an LLM-written query into `include_domains` and truncates queries to 400 chars (`gpt_researcher/retrievers/tavily/tavily_search.py:14-15 @ 38bfe68`, `gpt_researcher/retrievers/tavily/tavily_search.py:117-148 @ 38bfe68`).
- **URL dedup.** Matching is on the exact string: `dict.fromkeys` plus the shared `visited_urls` set (`gpt_researcher/skills/researcher.py:852-873 @ 38bfe68`, `gpt_researcher/skills/researcher.py:1004-1007 @ 38bfe68`). Prefetched URLs also join `visited_urls` so that repeated URLs do not merge twice (`gpt_researcher/skills/researcher.py:963-965 @ 38bfe68`). The eval notes "0 of 300 pages recurred" across sub-queries (`evals/context_filter/README.md:116-118 @ 38bfe68`). The searched directories contain no URL normalization helpers (canonicalization, fragment or tracking-parameter stripping). This was checked by grep for `normalize_url|urldefrag|canonical` (inferred: none exist).
- **Page gates** (scraper). See step 8: length, anti-bot markers, word lists, unextracted PDFs and SSRF (`gpt_researcher/scraper/scraper.py:32-113 @ 38bfe68`).
- **Chunk-level relevance.** See step 10. The benchmark's stated rationale: "Most of the gain comes from the threshold … Cosine similarity cannot say 'nothing else here is worth including'; a calibrated usefulness score can" (`evals/context_filter/README.md:128-130 @ 38bfe68`). Reported context precision: Jev 0.73, embeddings 0.46, bm25_wide 0.51 (`evals/context_filter/README.md:74-82 @ 38bfe68`, `evals/context_filter/README.md:102-108 @ 38bfe68`).
- **LLM source curator** (`CURATE_SOURCES`). `SourceCurator.curate_sources` sends the research context to SMART_LLM (temperature 0.2, max_tokens 8000). It parses a JSON list with `json_repair`, and returns the input unchanged on any failure or when the output is not a list (`gpt_researcher/skills/curator.py:38-114 @ 38bfe68`). The prompt's lean is inclusive and data-favouring: "Err on the side of inclusion", "Give higher priority to sources with statistics, numbers, or other concrete data", "DO NOT rewrite, summarize, or condense any source content", "up to {max_results}" with a default of 10 (`gpt_researcher/prompts.py:319-350 @ 38bfe68`). The caller reformats a list result back into `Title/Content/Source` text (`gpt_researcher/skills/researcher.py:242-260 @ 38bfe68`).
- **Images.** These are scored by heuristics inside the scraper and deduplicated by hash, keeping the top 4 per scrape batch (`gpt_researcher/scraper/utils.py:16-57 @ 38bfe68`, `gpt_researcher/skills/browser.py:62 @ 38bfe68`).
- **Written-content dedup** (where this area meets report writing). Earlier report sections are retrieved by embeddings (threshold 0.5) or by BM25 when no embeddings are available, then deduplicated and capped at 10 (`gpt_researcher/skills/context_manager.py:89-174 @ 38bfe68`, `gpt_researcher/context/lexical.py:110-133 @ 38bfe68`).

## Config knobs

| Name | Default | Where read |
|---|---|---|
| `RETRIEVER` | `tavily` (comma list allowed) | `gpt_researcher/config/variables/default.py:4`, `gpt_researcher/config/config.py:69-75`, `gpt_researcher/actions/retriever.py:151-194` |
| headers `retriever` / `retrievers` | none | `gpt_researcher/actions/retriever.py:162-167` |
| `MAX_SEARCH_RESULTS_PER_QUERY` | 5 | `default.py:22`; `gpt_researcher/skills/researcher.py:73, 913, 740` |
| `SCRAPER` | `bs` | `default.py:28`; `gpt_researcher/actions/web_scraping.py:35-41` |
| `MAX_SCRAPER_WORKERS` | 15 | `default.py:29`; `gpt_researcher/skills/browser.py:32-35` |
| `SCRAPER_RATE_LIMIT_DELAY` | 0.0 s (global across pools) | `default.py:30`; `gpt_researcher/utils/workers.py:9-28` |
| `USER_AGENT` | Edge 119 UA string | `default.py:21`; `gpt_researcher/actions/web_scraping.py:27-31` |
| `CONTEXT_FILTER` | `auto` (jev if `TYPESAFE_API_KEY`, otherwise keyword) | `default.py:7`; `gpt_researcher/context/select.py:38-46, 68` |
| `SIMILARITY_THRESHOLD` | 0.42 in cfg (0.35 env fallback inside `ContextCompressor`) | `default.py:6`; `gpt_researcher/context/select.py:93`; `gpt_researcher/context/compression.py:166-167` |
| `EMBEDDING` | `openai:text-embedding-3-small` | `default.py:5` |
| `COMPRESSION_THRESHOLD` (env only) | 8000 chars | `gpt_researcher/context/select.py:76`; `compression.py:208`; `jev_filter.py:176` |
| `KEYWORD_RELATIVE_THRESHOLD` (env) | 0.5 | `gpt_researcher/context/select.py:34` |
| `KEYWORD_MAX_RESULTS` (env) | 25 | `gpt_researcher/context/select.py:35` |
| `MAX_CONTENT_CHARS` (env) | 50000 chars per page | `gpt_researcher/context/retriever.py:13` |
| `EMBEDDING_TIMEOUT` (env) | 120 s (0 = no limit) | `gpt_researcher/context/compression.py:36-51` |
| `JEV_MIN_SCORE` / `JEV_CHUNK_SIZE` / `JEV_CONCURRENCY` / `JEV_MODEL` / `TYPESAFE_BASE_URL` (env) | 1.5 / 1000 / 64 / `jev-latest` / api.typesafe.ai | `gpt_researcher/context/jev_filter.py:53, 77-80, 150-153` |
| `CURATE_SOURCES` | False | `default.py:18`; `gpt_researcher/skills/researcher.py:244` |
| `REPORT_SOURCE` | `web` | `default.py:33`; `gpt_researcher/agent.py:154`; `gpt_researcher/skills/researcher.py:187-240` |
| `DOC_PATH` | `./my-docs` | `default.py:34`; `gpt_researcher/config/config.py:139-147`; `gpt_researcher/skills/researcher.py:192` |
| `MCP_STRATEGY` | `fast` | `default.py:48`; `gpt_researcher/agent.py:234-290`; `gpt_researcher/skills/researcher.py:441-465` |
| `MCP_SERVERS` | `[]` | `default.py:45`; `gpt_researcher/config/config.py:309-322` |
| `MCP_AUTO_TOOL_SELECTION`, `MCP_ALLOWED_ROOT_PATHS` | True, `[]` | declared only (`default.py:46-47`, `variables/base.py:42-44`); no reader found in gpt_researcher/, multi_agents/ or deep_agents/ (inferred: unused) |
| `BROWSE_CHUNK_MAX_LENGTH`, `SUMMARY_TOKEN_LIMIT` | 8192, 700 | declared (`default.py:17, 19`); no reader found in gpt_researcher/ (inferred: unused) |
| `RETRIEVER_ENDPOINT`, `RETRIEVER_ARG_*` (env) | none | `gpt_researcher/retrievers/custom/custom.py:15-31` |
| Hard-coded | per-sub-query `max_results=10`; vector store k=8; MCP `max_tools=3`; top 4 images; chunks 1000/100 | `context_manager.py:60, 87`; `retrievers/mcp/retriever.py:147`; `skills/browser.py:62`; `context/lexical.py:92` |

(All rows are `@ 38bfe68`. `default.py` means `gpt_researcher/config/variables/default.py`.)

## Weaknesses or gaps

- **The curator gets a string, not a source list.** For web/local/hybrid runs, `research_data` is the joined context string (`gpt_researcher/skills/researcher.py:432-435 @ 38bfe68`), yet the curator prompt asks the model to return "the EXACT sources JSON list format as the original sources" (`gpt_researcher/prompts.py:347-349 @ 38bfe68`). There is no original list format to copy. When parsing fails the curator silently returns the input (`gpt_researcher/skills/curator.py:88-92, 105-114 @ 38bfe68`), so curation may often be a costly no-op (inferred). A model that does return a list can also drop or rewrite content, and nothing checks that it did not.
- **The per-call `max_results` is ignored in keyword mode.** `select_context` receives `max_results=10` but passes `KEYWORD_MAX_RESULTS` (25) to the lexical compressor (`gpt_researcher/context/select.py:58, 99-101 @ 38bfe68`). The default path can therefore return 2.5× the chunks the caller asked for.
- **MCP output skips relevance filtering and is repeated.** MCP items are appended raw (`gpt_researcher/skills/researcher.py:797-820 @ 38bfe68`). Under `fast`, the cached set is copied into every sub-query's context (`gpt_researcher/skills/researcher.py:598-600 @ 38bfe68`), so the same MCP text likely appears once per sub-query in the final context (inferred). The LLM's own pre-tool prose is also stored as a "source" at `mcp://llm_analysis` (`gpt_researcher/mcp/research.py:137-144 @ 38bfe68`).
- **MCP research is a single turn.** Tool results are never sent back to the LLM, so the prompt's "If a tool call fails … try alternative approaches" cannot happen (`gpt_researcher/mcp/research.py:79-135 @ 38bfe68`, `gpt_researcher/prompts.py:112 @ 38bfe68`). The selector prompt demands "EXACTLY {max_tools}" tools even when fewer would do (`gpt_researcher/prompts.py:61, 82 @ 38bfe68`).
- **`visited_urls` records attempts, not successes.** URLs are added before scraping (`gpt_researcher/skills/researcher.py:859-862 @ 38bfe68`), and the reference list is built from that set (`gpt_researcher/agent.py:766-772 @ 38bfe68`). Pages that failed to scrape, or whose chunks were all filtered out, can therefore still be cited, and a URL that failed once is never retried (inferred).
- **Dedup is exact-string only.** Variants that differ only by `http`/`https`, a trailing slash or a tracking parameter all count as different URLs (inferred from the absence of normalization). There is no near-duplicate detection on content.
- **No overall context budget in this area.** Contexts are joined across sub-queries and passes without a cap (`gpt_researcher/skills/researcher.py:431-435 @ 38bfe68`). A grep found no global trim (inferred). Context size therefore grows with the number of sub-queries times 25 chunks of 1000 chars, plus MCP text.
- **Random shuffle.** Retriever rank is discarded before scraping (`gpt_researcher/skills/researcher.py:1022 @ 38bfe68`). The order of pages, and hence the BM25 tie-breaking and "opening chunks" fallback order, is non-deterministic (inferred) (`gpt_researcher/context/lexical.py:99-103 @ 38bfe68`).
- **Retrievers get no ranking or credibility signal.** Rank is only emitted as an observability event (`gpt_researcher/skills/researcher.py:941-947 @ 38bfe68`). Per-source authority is judged only by the opt-in curator.
- **Planning-only extra searches.** The initial search runs on `retrievers[0]` even in `local` mode, and hybrid mode plans twice because both concurrent passes call `_get_context_by_web_search` (inferred from `gpt_researcher/skills/researcher.py:208-211, 396-397 @ 38bfe68`).
- **Dead code.** `filter_urls`, which applies `excluded_domains`, and `process_scraped_data` are defined but never called in the searched directories (`gpt_researcher/actions/web_scraping.py:60-126 @ 38bfe68`). `excluded_domains` is not a declared config key (inferred from `default.py`). Several declared knobs are not read anywhere (see the table).
- **The scraper installs packages at runtime.** Choosing `tavily_extract` or `firecrawl` without the package installed runs `pip install` (`gpt_researcher/scraper/scraper.py:196-228 @ 38bfe68`).
- **Two embeddings defaults.** `ContextCompressor` falls back to env `SIMILARITY_THRESHOLD` or 0.35 while the config default is 0.42. The value used depends on which caller builds the compressor (`gpt_researcher/context/compression.py:166-167 @ 38bfe68`, `gpt_researcher/config/variables/default.py:6 @ 38bfe68`).
- **Local document sources are file basenames.** Two files with the same name in different folders cannot be told apart (`gpt_researcher/document/document.py:70-76 @ 38bfe68`). A load failure is printed and the file skipped; the run raises only if *no* document loads (`gpt_researcher/document/document.py:78-79, 104-114 @ 38bfe68`).

## Files to read to build something similar

- `gpt_researcher/skills/researcher.py`: the whole retrieval loop: source-type branching, initial search, sub-query fan-out, the MCP strategies, URL dedup and the split between prefetched and to-scrape results.
- `gpt_researcher/retrievers/base.py`: the minimal retriever contract and the reasoning behind `requires_scraping`.
- `gpt_researcher/actions/retriever.py`: how retrievers are resolved by name, with precedence and an entry-point plugin hook.
- `gpt_researcher/retrievers/tavily/tavily_search.py`: a reference retriever, including the `site:` to `include_domains` translation and defensive parsing.
- `gpt_researcher/scraper/scraper.py`: parallel scraping with quality gates (anti-bot, word lists, PDF retry, SSRF) and backend routing.
- `gpt_researcher/scraper/beautiful_soup/beautiful_soup.py` and `gpt_researcher/scraper/utils.py`: bounded HTTP fetching with retries, HTML cleaning and block-aware text extraction.
- `gpt_researcher/context/select.py`: a single entry point for choosing a chunk filter, with graceful degradation.
- `gpt_researcher/context/lexical.py`: dependency-free BM25 with a relative threshold, the default filter.
- `gpt_researcher/context/jev_filter.py`: rubric-scored chunk usefulness with a threshold, concurrency limits and retries.
- `gpt_researcher/context/compression.py`: the embeddings filter pipeline, the timeout wrapper and the small-input shortcut.
- `evals/context_filter/README.md` (plus `collect.py` and `replay.py`): how the filter choices were benchmarked with fixed inputs.
- `gpt_researcher/skills/curator.py` and `gpt_researcher/prompts.py:319-350`: the LLM curation step and its prompt.
- `gpt_researcher/retrievers/mcp/retriever.py`, `gpt_researcher/mcp/tool_selector.py`, `gpt_researcher/mcp/research.py`, `gpt_researcher/mcp/client.py`: MCP tool discovery, LLM tool selection, a single-turn tool call and result normalization.
- `gpt_researcher/document/document.py` and `gpt_researcher/vector_store/vector_store.py`: local file loading by extension and the vector-store ingest and query wrapper.
