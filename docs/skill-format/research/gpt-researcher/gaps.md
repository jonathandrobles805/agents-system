# gpt-researcher @ 38bfe68: files the first pass did not read

The coordinating session read these files directly after the [summary](summary.md) coverage check. Every claim cites `path:lines @ 38bfe68`. Items I only skimmed are marked as such. I ran none of the repo's code; I only parsed the committed result JSON with my own script.

## 1. `mcp-server/` is a pointer, not a server

- The folder holds a single file, `mcp-server/README.md` (65 lines). It says "This content has been moved to a dedicated repository: https://github.com/assafelovic/gptr-mcp" (`mcp-server/README.md:3 @ 38bfe68`).
- It lists the tools the server exposes: `deep_research`, `quick_search`, `write_report`, `get_research_sources`, `get_research_context`, and one resource, `research_resource` (`mcp-server/README.md:22-30 @ 38bfe68`).
- So the server that `skills/gpt-researcher/SKILL.md` relies on is not in this repo. The inference in [skills.md](skills.md) stands, and the earlier note in [summary.md](summary.md) that the server is "at the root" was wrong; summary.md is corrected.
- The tool list does give the skill an implicit contract, as a split into research, sources, context and report (inferred). The SKILL.md does not state it.

## 2. `tests/`: what the project pins, and how

- 223 Python files sit under `tests/`.
- CI runs `pytest tests/` with `GPTR_BLOCK_NETWORK: "1"` (`.github/workflows/tests.yml:14, 130 @ 38bfe68`). `tests/conftest.py` turns that variable into a socket guard: any outbound connection raises, "so the 'offline' suite is proven offline rather than assumed" (`tests/conftest.py:3-7 @ 38bfe68`).
- A separate CI step only collects the tests, at `.github/workflows/tests.yml:83 @ 38bfe68`. A comment says it exists because one test file once "silently disabled `pytest tests/`" (`.github/workflows/tests.yml:67 @ 38bfe68`).
- The evals in `evals/` are not part of this CI, which agrees with [evals.md](evals.md): no `evals` path appears in `.github/workflows/*.yml` (checked by grep).

**The pattern:** most test files open with a docstring that names a past bug, often with its issue number, and the behaviour now required. The research-relevant ones:

| Test | What it pins |
|---|---|
| `tests/test_retriever_requires_scraping.py:1-6` | A long search snippet was once treated as a full page, so it was never scraped and had "no verifiable citation" (#1846, #1892). Retrievers must now declare `requires_scraping`. |
| `tests/test_planning_sources.py:1, 50-111` | Planning-search sources must reach retrieval even when later searches return nothing. A failed initial page must not abort the follow-up searches. MCP planning results are not scraped. |
| `tests/test_empty_source_urls_notification.py:1-8` | The "no relevant context" notice could never fire, because its guard was `research_data and len(research_data) == 0` (#1978). |
| `tests/test_multi_agents_revision_caps.py:1-6` | The plan-loop cap read a key nothing ever writes, so it could never trigger (#2062). Caps now force-accept above the ceiling (`:36, 82, 101`). |
| `tests/skills/test_deep_research_zero_queries.py:1` | Deep research keeps the state it has gathered when query generation returns zero queries. |
| `tests/test_deep_research_parsing.py:89-294` | JSON repair for model output (trailing commas, uppercase fences, missing quotes); blank required fields are rejected. |
| `tests/test_add_references_order.py:1-5` | References come out sorted, because `visited_urls` is a set. |
| `tests/test_context_manager_error_isolation.py:1-8` | One failing similarity query must not abort its siblings. It once killed the whole write phase "after all research and writing had already been paid for". |
| `tests/test_quality_metrics.py:1-7, 82-190` | Unit tests for the eval metrics themselves: boundaries, maths, and fallbacks when the model returns bad JSON. |

What these show:

- Regressions are written down as a docstring that names the bug.
- The suite is forced offline, so tests cannot quietly call a paid model or search API.
- The eval metrics have their own unit tests.

Nothing here tests the quality of research end to end. That lives only in the offline `evals/`.

## 3. Cost tracking: `gpt_researcher/utils/costs.py`

- `estimate_llm_cost` counts tokens with tiktoken `o200k_base` and fixed prices: $5 per million input tokens and $15 per million output tokens (`gpt_researcher/utils/costs.py:12-14, 79-107 @ 38bfe68`). Its docstring says it "is based on OpenAI pricing and may vary for other models" (`:83 @ 38bfe68`).
- `calculate_llm_cost` prefers the token usage the API reports over the tiktoken estimate. It has per-model tables for OpenAI and Anthropic, plus a cached-input discount (`gpt_researcher/utils/costs.py:24-72, 273-292 @ 38bfe68`).
- Costs add up on the agent in `research_costs`, read with `get_costs()` and written with `add_costs()` (`gpt_researcher/agent.py:181, 782-819 @ 38bfe68`). That is the hook the evals use to report dollars.

## 4. Observer events: `gpt_researcher/observability.py`

- The agent takes an optional `research_observer`, either a callable or an object with `on_event` (`gpt_researcher/agent.py:88, 146, 185, 362 @ 38bfe68`).
- `emit_research_event` swallows every observer exception: "observers must never affect research" (`gpt_researcher/observability.py:1-5, 22-40 @ 38bfe68`).
- The research loop emits these events:

  | Event | Where |
  |---|---|
  | `query_planned` | `gpt_researcher/skills/researcher.py:114` |
  | `search_failed` | `:77, 998` |
  | `search_empty` | `:920` |
  | `candidate_discovered` | `:942` |
  | `content_prefetched` | `:967, 986` |
  | `selected_for_fetch` | `:1011` |
  | `candidate_deduplicated` | `:1017` |
  | `fetch_succeeded` / `fetch_failed` | `gpt_researcher/scraper/scraper.py:170` |

- Together these trace every source from discovery through dedup to fetch, without logging into the report (inferred).

## 5. URL safety: `gpt_researcher/utils/url_security.py`

- Only `http` and `https` URLs are allowed, and only when the host resolves to a public IP. That blocks `file://`, bare local paths, private, loopback and link-local addresses, and cloud metadata endpoints (`gpt_researcher/utils/url_security.py:1-16, 35, 48-60 @ 38bfe68`).
- `not ip.is_global` is added to the check because `is_private` misses 100.64.0.0/10 (`:57-59 @ 38bfe68`).
- Setting `ALLOW_PRIVATE_URLS=true` turns the private-address check off (`:18-20 @ 38bfe68`).
- The docstring admits a DNS-rebinding (TOCTOU) window and calls the guard "defence-in-depth" (`:22-25 @ 38bfe68`).
- It is used by `gpt_researcher/scraper/scraper.py` and `gpt_researcher/document/online_document.py` (checked by grep). Redirects are re-checked by `validate_redirect_hook` (`:134 @ 38bfe68`).

## 6. Global rate limiter: `gpt_researcher/utils/rate_limiter.py`

- A process-wide singleton enforces `SCRAPER_RATE_LIMIT_DELAY` across every worker pool, so concurrent researchers cannot flood an API such as Firecrawl (`gpt_researcher/utils/rate_limiter.py:1-7, 13-30 @ 38bfe68`).
- It is an asyncio lock plus a last-request timestamp, and a delay of 0 or less disables it (`:72-92 @ 38bfe68`).

## 7. deep_agents: the other two benchmarks and the share summary

- **`deep_agents/report_benchmark.py`:** compares the agent with raw search against the agent with gpt-researcher on 8 topics. It uses hard metrics (unique URLs and domains, word count) and blind pairwise judging, with the A/B order randomized (`deep_agents/report_benchmark.py:1-28 @ 38bfe68`). The share summary reports a 5 of 8 judge preference (`deep_agents/SHARE_SUMMARY.md:50-53 @ 38bfe68`). I did not open the committed `reports_*_n8.json` to check that figure.
- **`deep_agents/hybrid_benchmark.py`:** tests private documents plus the web. The corpus is a fictional company of 27 files with distractors and stale archived versions, so no fact can leak from the public web. Every checkpoint is graded CORRECT, PARTIAL, MISSING or WRONG by `gpt-5.4` (`deep_agents/hybrid_benchmark.py:1-35, 172 @ 38bfe68`).
- **The hybrid claim checks out.** BENCHMARK.md claims 87.5% (up to 94%) internal-fact coverage against 62.5% for the agent using its own file tools (`deep_agents/BENCHMARK.md:98-99 @ 38bfe68`). The three committed `hybrid_2026-07-05_*.json` runs give:
  - gpt-researcher internal coverage 0.812, 0.875 and 0.938 (mean 0.875);
  - baseline plus file tools 0.875, 0.438 and 0.562 (mean 0.625).
- **But the sample is tiny.** Each file holds one record, a single task, so this is n=3 runs of one brief on one synthetic corpus. Web coverage in those runs:

  | Arm | Runs | Mean |
  |---|---|---|
  | gpt-researcher | 0.5, 0.5, 0.25 | 0.417 |
  | baseline | 0.5, 0.375, 0.375 | 0.417 |
  | baseline plus file tools | 0.25, 0.375, 0.75 | 0.458 |

  "Equal web coverage" (`deep_agents/BENCHMARK.md:111 @ 38bfe68`) holds against the baseline and is slightly below the file-tools arm.
- **`deep_agents/SHARE_SUMMARY.md`** is the promotional write-up. It says the arms used the "same system prompt" (`:25-27 @ 38bfe68`). [depth.md](depth.md) found that the two arms were given different tool guides; I did not settle that disagreement here.

## 8. Skimmed only

- **`gpt_researcher/memory/embeddings.py` (238 lines):** the embedding-provider wrapper used by the similarity filters. It is plumbing, with no research logic I noticed.
- **Academic retrievers `openalex/`, `semantic_scholar/`, `arxiv/`:** OpenAlex needs no key; `OPENALEX_EMAIL` and `OPENALEX_API_KEY` are optional (`gpt_researcher/retrievers/openalex/openalex.py` class docstring @ 38bfe68). They follow the same `search(max_results)` contract as the other retrievers ([retrieval.md](retrieval.md)).
- **`docs/docs/` (the project's own documentation site):** not read. It is user documentation for the same code; the code is the source of truth.

## What this adds

- **Testing:** an offline-enforced test suite in CI, with one regression test per past bug. It does not measure research quality.
- **Instrumentation:** cost tracking per run and a failure-isolated event stream along the source pipeline.
- **The hybrid benchmark** is the strongest committed evidence in the repo, yet still small: three runs of one task.
- **No change to the main findings:** nothing here verifies claims or citations at runtime.
