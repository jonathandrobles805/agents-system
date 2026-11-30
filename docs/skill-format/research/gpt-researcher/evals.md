# gpt-researcher: evals/

Source: gpt-researcher at commit 38bfe68 (read only; nothing was run). Citations are `path:start-end @ 38bfe68`, relative to the repo root. All results below are the project's own reported numbers. Statements marked "(inferred)" are my reading, not something the repo states.

## Summary

- `evals/` holds four suites. `simple_evals` checks factual accuracy against SimpleQA gold answers. `hallucination_eval` gives a binary hallucination verdict on a report against its scraped context. `quality_eval` scores reports without ground truth on citation, source, coverage and claim metrics. `context_filter` is a replay benchmark that picked the default context filter (`evals/README.md:7-13 @ 38bfe68`, `evals/context_filter/README.md:1-13 @ 38bfe68`).
- Every suite runs the full researcher end to end: `GPTResearcher(...).conduct_research()` then `write_report()`, with web source and the research_report type. Only `context_filter` holds search and scraping fixed (`evals/simple_evals/run_eval.py:61-70 @ 38bfe68`, `evals/hallucination_eval/run_eval.py:78-89 @ 38bfe68`, `evals/quality_eval/run_eval.py:87-98 @ 38bfe68`, `evals/context_filter/README.md:17-23 @ 38bfe68`).
- Most judging is done by LLMs. SimpleQA uses OpenAI's three-way grader prompt on `gpt-4-turbo` at temperature 0. Hallucination uses the external `judges` library (`HaluEvalDocumentSummaryNonFactual`, `openai/gpt-4o`). quality_eval uses its own JSON-returning prompts on `gpt-4-turbo`. context_filter uses `gpt-5.4` for pairwise and SimpleQA grading and `gpt-5.4-mini` for context precision (`evals/simple_evals/run_eval.py:22 @ 38bfe68`, `evals/hallucination_eval/evaluate.py:9-24 @ 38bfe68`, `evals/quality_eval/run_eval.py:45 @ 38bfe68`, `evals/context_filter/judge.py:102-103 @ 38bfe68`).
- Headline self-reported SimpleQA result: 100 random questions, 92 CORRECT / 7 INCORRECT / 1 NOT_ATTEMPTED, accuracy 0.929, F1 0.925, total cost $9.60 (dated 2025-02-22) (`evals/simple_evals/logs/README.md:7-28 @ 38bfe68`; raw console log `evals/simple_evals/logs/SimpleQA Eval 100 Problems 2-22-25.txt:157601-157626 @ 38bfe68`).
- The context_filter benchmark (28 questions, 12 strategies) reports the following. Jev context precision is 0.73 against 0.46 for embeddings, and Jev beats embeddings 15/10/3 head-to-head. Keyword (BM25, relative threshold 0.5, up to 25 chunks) matches or beats embeddings. Those results set `CONTEXT_FILTER=auto` (Jev with a TypeSafe key, otherwise keyword) in the core library (`evals/context_filter/README.md:74-114 @ 38bfe68`, `gpt_researcher/context/select.py:1-46 @ 38bfe68`, `gpt_researcher/config/variables/default.py:7 @ 38bfe68`).
- quality_eval is the most engineered suite. It has a metric abstraction with typed results, plus a perturbation test that checks each metric moves monotonically as inputs are degraded. A 4-config × 8-topic benchmark compares the single-agent and multi-agent pipelines. No quality_eval run logs are committed (`evals/quality_eval/base.py:37-84 @ 38bfe68`, `evals/quality_eval/perturbation.py:1-23 @ 38bfe68`, `evals/quality_eval/benchmark.py:1-60 @ 38bfe68`).
- The core library exposes the hooks the evals depend on: `get_costs()`, `get_source_urls()`, `visited_urls`, `write_report(ext_context=...)` and `ContextManager.get_similar_content_by_query`. Some evals monkeypatch the last two to record or redirect inputs (`gpt_researcher/agent.py:766-788 @ 38bfe68`, `gpt_researcher/agent.py:486-516 @ 38bfe68`, `evals/context_filter/collect.py:23-39 @ 38bfe68`, `evals/quality_eval/benchmark.py:115-162 @ 38bfe68`).
- There is no CI wiring, no fixed random seed for sampled suites, and docs drift from code in several places. See Weaknesses.

## Suites

### simple_evals (SimpleQA factual accuracy)

**Measures.** Short-form factual correctness of a full research report. The README describes it as adapted from OpenAI simple-evals / SimpleQA (`evals/README.md:28-30 @ 38bfe68`; `evals/simple_evals/simpleqa_eval.py:1-4 @ 38bfe68`).

**Data.**
- `evals/simple_evals/problems/Simple QA Test Set.csv` has columns `metadata, problem, answer`. Each metadata cell holds a topic, an answer_type and source URLs (`evals/simple_evals/problems/Simple QA Test Set.csv:1-2 @ 38bfe68`). It parses to 4,326 rows (counted with a CSV reader; the file has 4,333 physical lines).
- The loader does not read this local file. It fetches `https://openaipublic.blob.core.windows.net/simple-evals/simple_qa_test_set.csv` with pandas and samples `num_examples` rows with `random.sample` and no seed (`evals/simple_evals/simpleqa_eval.py:106-117 @ 38bfe68`). This contradicts the README's claim that the local copy keeps the benchmark consistent (`evals/README.md:40-42 @ 38bfe68`).

**Grader.**
- `GRADER_TEMPLATE` is a few-shot prompt with CORRECT / INCORRECT / NOT_ATTEMPTED examples built around "Barack Obama's children". Its rules: "Only semantic meaning matters"; "Hedging and guessing are permissible, provided that the gold target is fully included"; numbers must be "correct to the last significant figure in the gold answer". The grader must reply with only "A", "B", or "C" (`evals/simple_evals/simpleqa_eval.py:14-93 @ 38bfe68`).
- Model: `gpt-4-turbo`, temperature 0 (`evals/simple_evals/run_eval.py:22 @ 38bfe68`, `evals/simple_evals/run_eval.py:117-121 @ 38bfe68`).
- The predicted answer is the whole markdown report, not an extracted answer (`evals/simple_evals/run_eval.py:69-84 @ 38bfe68`).
- Parsing: a letter maps to its grade. Otherwise the code substring-matches the grade names, and anything unmatched defaults to NOT_ATTEMPTED (`evals/simple_evals/simpleqa_eval.py:161-172 @ 38bfe68`).

**Metrics.**
- Rates: `correct_rate`, `incorrect_rate`, `not_attempted_rate` and `answer_rate` (correct + incorrect over successful).
- `accuracy` is correct / attempted. `f1` combines precision (correct / attempted) with recall (correct / successful) (`evals/simple_evals/run_eval.py:161-199 @ 38bfe68`).
- Also total and average cost, and latency avg / p50 / p95 (`evals/simple_evals/run_eval.py:206-213 @ 38bfe68`).

**How it runs.**
- Command: `python -m evals.simple_evals.run_eval --num_examples N`, default 1 (`evals/simple_evals/run_eval.py:248-255 @ 38bfe68`).
- Requires `OPENAI_API_KEY` and `TAVILY_API_KEY`. LangSmith is optional (`evals/simple_evals/run_eval.py:45-53 @ 38bfe68`).
- Queries run sequentially (`evals/simple_evals/run_eval.py:130-147 @ 38bfe68`).
- Writes one JSONL record (`run_metadata` with git commit, grader and researcher model; `aggregate_metrics`; per-query `results`) to `logs/eval_<ts>_n<N>.jsonl` (`evals/simple_evals/run_eval.py:215-242 @ 38bfe68`). Logs are deliberately git-tracked (`evals/simple_evals/.gitignore:1-4 @ 38bfe68`).

**Results (self-reported).**
- 100 problems: accuracy 92.9%, F1 92.5%, answer rate 99%, $0.096 per query (`evals/simple_evals/logs/README.md:11-28 @ 38bfe68`).
- A later structured log covers n=3: 3/3 CORRECT, $0.088 per query, p50 latency 25.7s, commit b364917f, researcher `openai:gpt-4.1` (`evals/simple_evals/logs/eval_2026-05-29_19-03-20_n3.jsonl:1 @ 38bfe68`).
- `example_output.json` is a schema example (`evals/simple_evals/example_output.json:1-38 @ 38bfe68`). Its numbers are internally inconsistent: f1 0.888 with accuracy and recall both 0.8 (inferred to be illustrative).

### hallucination_eval (binary hallucination check)

**Measures.** Whether a report contains content that the gathered research context does not support, as a yes/no verdict (`evals/README.md:268-271 @ 38bfe68`).

**Data.**
- `inputs/search_queries.jsonl` has 105 unique open-ended `{"question": ...}` prompts, such as "What are the top emerging startups in AI hardware in 2025?". There are no gold answers (`evals/hallucination_eval/inputs/search_queries.jsonl:1-105 @ 38bfe68`).
- quality_eval reuses the same file (`evals/quality_eval/run_eval.py:47 @ 38bfe68`).

**Grader.**
- `HaluEvalDocumentSummaryNonFactual` from the third-party `judges` package, default model `openai/gpt-4o`. It is called with `input=source_text`, `output=model_output` (`evals/hallucination_eval/evaluate.py:9-49 @ 38bfe68`; `evals/hallucination_eval/requirements.txt:1-2 @ 38bfe68`).
- The judge prompt is not in the repo. It lives in the `judges` library (inferred from the import).
- Source text is the full `conduct_research()` context (`evals/hallucination_eval/run_eval.py:116-134 @ 38bfe68`).

**Metrics.** `hallucination_rate` is hallucinated / evaluated. Runs with empty context are skipped (`evals/hallucination_eval/run_eval.py:181-204 @ 38bfe68`).

**How it runs.**
- Command: `python -m evals.hallucination_eval.run_eval -n N -o DIR`, default N=5 in code (`evals/hallucination_eval/run_eval.py:221-228 @ 38bfe68`). The README says the default is 1 (`evals/README.md:307 @ 38bfe68`).
- Per-query records are appended to `results/evaluation_records.jsonl`. The aggregate is overwritten in `results/aggregate_results.json` (`evals/hallucination_eval/run_eval.py:139-142 @ 38bfe68`, `evals/hallucination_eval/run_eval.py:206-209 @ 38bfe68`).

**Results (self-reported).**
- The committed aggregate covers 2 queries, 1 hallucinated, rate 0.5 (`evals/hallucination_eval/results/aggregate_results.json:2-7 @ 38bfe68`).
- The record flagged `is_hallucination: true` has reasoning that says "There is no indication of non-factual or hallucinated information" (`evals/hallucination_eval/results/aggregate_results.json:18-19 @ 38bfe68`). The verdict and its rationale disagree.
- `evaluation_records.jsonl` holds 11 records from mixed schema versions, some with empty `source_text` (`evals/hallucination_eval/results/evaluation_records.jsonl:1-11 @ 38bfe68`).

### quality_eval (ground-truth-free report quality)

**Measures.** How well a report was researched and written, on any query (`evals/quality_eval/README.md:1-22 @ 38bfe68`). Metrics are grouped as Faithfulness, Answer Relevancy, Source Quality and Citation, and each declares the external concept it is meant to match (`evals/quality_eval/base.py:24-34 @ 38bfe68`, `evals/quality_eval/suite.py:1-15 @ 38bfe68`).

**Data.**
- `run_eval.py` samples from the 105 hallucination_eval queries (`evals/quality_eval/run_eval.py:47 @ 38bfe68`, `evals/quality_eval/run_eval.py:60-67 @ 38bfe68`).
- `benchmark.py` uses 8 fixed topics: medical, legal, history, climate, ai_tech, finance, physics and chemistry (`evals/quality_eval/benchmark.py:44-53 @ 38bfe68`).
- `perturbation.py` uses `fixtures/perturbation_fixtures.json`, which holds 3 stored gpt-4o reports (medical, ai_tech, legal), each with 18-20 sources and context (`evals/quality_eval/perturbation.py:18-19 @ 38bfe68`, `evals/quality_eval/perturbation.py:35 @ 38bfe68`). The count was checked by parsing the file.

**Graders and rubrics** (all `gpt-4-turbo`, temperature 0; `evals/quality_eval/run_eval.py:193-197 @ 38bfe68`):
- `citation_faithfulness` (no LLM): |domains cited in the body ∩ domains listed in References| / |listed|. The report is split at a `References/Sources/Citations/Bibliography` heading. A second figure, `citation_coverage`, is explicitly marked descriptive only (`evals/quality_eval/metrics.py:50-127 @ 38bfe68`).
- `source_diversity` (no LLM): unique-domain ratio plus Shannon entropy (`evals/quality_eval/metrics.py:134-166 @ 38bfe68`).
- `source_authority`: fixed rule tiers (.gov 1.0, .edu 0.9, academic whitelist 0.9, major news 0.8, wikipedia 0.75). All other domains go to one batched LLM call that rates "authority ... on a scale of 0.0 to 1.0". Without a grader the fallback is .org 0.65, .com 0.5, other 0.4 (`evals/quality_eval/metrics.py:173-296 @ 38bfe68`).
- `subtopic_coverage`: the LLM first generates 2-7 subtopics, scaled to how broad the question is. Each subtopic is then judged independently ("clearly and substantively addressed ... not merely mentioned in passing") against the first 12,000 characters of the report (`evals/quality_eval/metrics.py:303-385 @ 38bfe68`).
- `unsupported_claim`: the LLM extracts 3-10 verifiable claims. Each claim is scored independently against the context: 1.0 "supported"; 0.3-0.9 "inferred", "NEVER to data claims"; 0.0 "unsupported". The prompt adds "do not use your own knowledge". The reported values are `avg_claim_score`, `unsupported_claim_rate` and `inferred_claim_rate` (`evals/quality_eval/metrics.py:392-539 @ 38bfe68`).
- Optional hallucination check: reuses `HallucinationEvaluator` on the first 8,000 characters of context, and is skipped if `judges` is missing (`evals/quality_eval/run_eval.py:39-43 @ 38bfe68`, `evals/quality_eval/run_eval.py:111-132 @ 38bfe68`).

**Framework.**
- `EvalSample(query, report, sources, context, reference)` holds one report. `MetricResult` carries name, group, aligned_with, a score where higher is better, reason, breakdown and skipped. `BaseMetric.measure()` is the per-metric entry point (`evals/quality_eval/base.py:37-84 @ 38bfe68`).
- `suite.evaluate()` converts a metric exception into a skipped result instead of aborting the run (`evals/quality_eval/suite.py:133-156 @ 38bfe68`). `metrics.evaluate_report()` is the backward-compatible dict view (`evals/quality_eval/metrics.py:555-583 @ 38bfe68`).

**Metric reliability test.**
- `perturbation.py` degrades one input at 0/25/50/75/100%: it removes body links, swaps in low-authority URLs, collapses domains, drops sections, or corrupts a fixed claim set (polarity flips, number swaps, decoy words). It then asserts the matching metric changes monotonically (`evals/quality_eval/perturbation.py:36 @ 38bfe68`, `evals/quality_eval/perturbation.py:76-180 @ 38bfe68`, `evals/quality_eval/perturbation.py:187-273 @ 38bfe68`).
- The subtopic and claim sets are generated once and reused, to avoid "re-generation drift" (`evals/quality_eval/perturbation.py:245-273 @ 38bfe68`).
- The authors note this proves reliability, not validity, and that "claim_score is known to reward extractive ... over abstractive" writing (`evals/quality_eval/perturbation.py:11-16 @ 38bfe68`).
- The README says this test caught batch-scoring contamination, which was fixed by scoring each claim independently (`evals/quality_eval/README.md:58-65 @ 38bfe68`, `evals/quality_eval/metrics.py:507-513 @ 38bfe68`).

**How it runs.**
- Single run: `python -m evals.quality_eval.run_eval --num_examples N [--no-subtopic --no-hallucination --no-unsupported-claim]` writes `logs/quality_eval_<ts>_n<N>.jsonl` (`evals/quality_eval/run_eval.py:274-316 @ 38bfe68`).
- `benchmark.py` runs 4 configs (single and multi agent × gpt-4o and gpt-4o-mini) and supports `--compare LOG_A LOG_B [--detail]`, `--summary-only`, `--resume` and `--max-topics` (`evals/quality_eval/benchmark.py:16-21 @ 38bfe68`, `evals/quality_eval/benchmark.py:543-582 @ 38bfe68`).

**Results.** No logs are committed: there is no `evals/quality_eval/logs/` directory at this commit. The README example output gives avg_citation_faithfulness 0.94, authority 0.597, claim score 0.428 and unsupported rate 0.535 over 5 queries (`evals/README.md:231-253 @ 38bfe68`). It is presented as example output, not as a tracked run.

### context_filter (benchmark that chose the context filter)

**Measures.** Which chunk filter should decide what scraped text reaches the writer, and whether any filter is needed at all given long context windows (`evals/context_filter/README.md:5-13 @ 38bfe68`).

**Data.** 28 tasks: 20 SimpleQA questions with answers (`sqa00`-`sqa19`) and 8 open-ended questions (`open0`-`open7`), hardcoded in `queries.json` (`evals/context_filter/queries.json:1-161 @ 38bfe68`). The README says "fixed seed" for the SimpleQA questions (`evals/context_filter/README.md:17-20 @ 38bfe68`), but the questions are stored literally and no seed code exists (inferred).

**Method.**
1. `collect.py` monkeypatches `ContextManager.get_similar_content_by_query` to record every `(sub_query, pages)` call during `conduct_research()` (`evals/context_filter/collect.py:23-64 @ 38bfe68`).
2. `replay.py` rebuilds the context per strategy from the recorded pages. It then calls `write_report(ext_context=...)`, so only the filter varies (`evals/context_filter/replay.py:68-153 @ 38bfe68`). The 12 strategies are listed in `evals/context_filter/README.md:25-40 @ 38bfe68`.

**Graders** (`evals/context_filter/judge.py:1-17 @ 38bfe68`):
- SimpleQA accuracy reuses `GRADER_TEMPLATE` from simple_evals (`evals/context_filter/judge.py:29 @ 38bfe68`, `evals/context_filter/judge.py:42-45 @ 38bfe68`).
- Context precision: `gpt-5.4-mini` is given numbered passages and returns the RELEVANT ones. It is told that "passages that are only on the same general topic, navigation, boilerplate or unrelated are NOT relevant" (`evals/context_filter/judge.py:52-69 @ 38bfe68`).
- Pairwise preference: blind `gpt-5.4` comparison with "factual accuracy and specificity first, then relevance ..., then completeness. Length alone is not a merit." It is run in both orders, and a win counts only if both orders agree. Anything else is a tie (`evals/context_filter/judge.py:72-96 @ 38bfe68`).

**Metrics.** SimpleQA correct / incorrect / not-attempted counts, mean precision, pairwise W/T/L against a baseline, median filter seconds, context tokens and write seconds, and mean filter and write cost (`evals/context_filter/judge.py:132-156 @ 38bfe68`).

**How it runs.** collect, then replay, then judge. Keys needed: OpenAI, Tavily, TypeSafe. The README estimates collect at about $0.40 and 20 minutes (`evals/context_filter/README.md:155-164 @ 38bfe68`).

**Results (self-reported)** (`evals/context_filter/README.md:52-143 @ 38bfe68`):
- Precision: jev 0.73, embeddings 0.46, truncate control 0.33.
- Pairwise: jev beats embeddings 15/10/3 (sign test p ≈ 0.008).
- SimpleQA is 18-20 out of 20 for every strategy, which the README calls "saturated".
- `none` costs 65% more per report. It wins open-ended questions against embeddings 8/0/0.
- `bm25_wide` (shipped as `keyword`) beats embeddings 14/8/6 (p ≈ 0.12) at roughly 50× faster filtering.
- The committed summaries match the README for embeddings and jev, for example jev precision 0.728 and W/T/L 15/10/3 (`evals/context_filter/results/summary_vs_embeddings.json:3-30 @ 38bfe68`).
- Caveats, in the authors' words: 28 questions, one judge family that also writes the reports, one report type (`evals/context_filter/README.md:145-153 @ 38bfe68`).
- Stated total spend: about $40, plus an estimated $8-15 for judging (`evals/context_filter/README.md:170-172 @ 38bfe68`).

## Hooks elsewhere in scope that the evals rely on

- `GPTResearcher.get_source_urls()` returns `visited_urls`, and `get_costs()` returns `research_costs`. Every runner calls both (`gpt_researcher/agent.py:766-788 @ 38bfe68`). `add_costs()` attributes each cost to the current step (`gpt_researcher/agent.py:806-811 @ 38bfe68`).
- `write_report(ext_context=...)` substitutes an external context; context_filter's replay depends on it (`gpt_researcher/agent.py:486-516 @ 38bfe68`).
- `ContextManager.get_similar_content_by_query` is the single point every scraped page passes through. It calls `select_context`, which collect.py patches (`gpt_researcher/skills/context_manager.py:38-64 @ 38bfe68`).
- `select_context` / `resolve_context_filter` implement the strategies the benchmark validated. The docstring points back to `evals/context_filter`, and the keyword threshold of 0.5 and max of 25 are commented as "Chosen by evals/context_filter" (`gpt_researcher/context/select.py:1-46 @ 38bfe68`, `gpt_researcher/context/select.py:79-101 @ 38bfe68`). The default `CONTEXT_FILTER` is `auto` (`gpt_researcher/config/variables/default.py:7 @ 38bfe68`).
- Jev's 4-level rubric runs from "Unrelated to the question" to "Directly answers the question with specific facts". The defaults are `JEV_MIN_SCORE` 1.5, `JEV_CHUNK_SIZE` 1000 and `JEV_CONCURRENCY` 64 (`gpt_researcher/context/jev_filter.py:37-53 @ 38bfe68`, `gpt_researcher/context/jev_filter.py:139-154 @ 38bfe68`). BM25 uses k1=1.5, b=0.75 and a relative threshold (`gpt_researcher/context/lexical.py:48-106 @ 38bfe68`).
- `multi_agents.agents.orchestrator.ChiefEditorAgent(task).run_research_task()` is the multi-agent entry point used by quality_eval's benchmark (`multi_agents/agents/orchestrator.py:30-33 @ 38bfe68`, `multi_agents/agents/orchestrator.py:149 @ 38bfe68`). The benchmark monkeypatches `GPTResearcher.conduct_research` to collect every sub-researcher's URLs and context, and records multi-agent cost as `None` (`evals/quality_eval/benchmark.py:115-167 @ 38bfe68`).
- Cross-reference only: `deep_agents/` has its own benchmarks and results (DeepResearch Bench RACE/FACT, hybrid, recency, breadth). They follow "the repo's `evals/` convention" of tracking run artifacts (`deep_agents/BENCHMARK.md:155-168 @ 38bfe68`). Another report covers them.
- `skills/` contains no eval hooks (inferred from a grep for "evals" that hit only `deep_agents/` and `gpt_researcher/context/select.py`).

## Weaknesses or gaps

- **Grader parse bug (inferred).** If the grader replies with words instead of a letter, the fallback loop tests `"CORRECT" in response_text` first. "CORRECT" is a substring of "INCORRECT", so a reply of "INCORRECT" is graded CORRECT (`evals/simple_evals/simpleqa_eval.py:161-169 @ 38bfe68`). The context_filter judge avoids this by mapping only the first character (`evals/context_filter/judge.py:45 @ 38bfe68`).
- **Not reproducible.** SimpleQA samples with no seed from a remote URL, ignoring the committed CSV (`evals/simple_evals/simpleqa_eval.py:106-117 @ 38bfe68`). hallucination_eval and quality_eval also sample without a seed (`evals/hallucination_eval/run_eval.py:64-65 @ 38bfe68`, `evals/quality_eval/run_eval.py:67 @ 38bfe68`).
- **Whole report graded as the answer.** SimpleQA grades a long report as the "predicted answer", so any wrong side fact can make the grade INCORRECT, and hedges count as attempts (`evals/simple_evals/run_eval.py:80-84 @ 38bfe68`) (inferred effect).
- **Opaque, inconsistent hallucination judge.** The prompt lives in an external package. The committed results contain a `true` verdict whose reasoning says there is no hallucination (`evals/hallucination_eval/results/aggregate_results.json:16-19 @ 38bfe68`). quality_eval's runner admits "hallucination detection itself might be wrong" (`evals/quality_eval/run_eval.py:248 @ 38bfe68`). The README sample shows `confidence_score`, but `evaluate_response` never returns one (`evals/README.md:325 @ 38bfe68`, `evals/hallucination_eval/evaluate.py:44-49 @ 38bfe68`).
- **Claim verification sees only 4,000 characters of context** (`evals/quality_eval/metrics.py:439 @ 38bfe68`, `evals/quality_eval/metrics.py:457 @ 38bfe68`). Real contexts run to roughly 40k characters (`evals/hallucination_eval/results/aggregate_results.json:11 @ 38bfe68`; length checked by parsing). Claims backed by later context will tend to be scored unsupported (inferred).
- **Prompt text and code disagree.** The claim-extraction prompt says "first 3000 characters", but the code passes 12,000 (`evals/quality_eval/metrics.py:404 @ 38bfe68`, `evals/quality_eval/metrics.py:491 @ 38bfe68`). Docs say "~2 calls", but coverage and claims make 1 + N calls each (`evals/quality_eval/metrics.py:348 @ 38bfe68`, `evals/quality_eval/metrics.py:373-375 @ 38bfe68`, `evals/quality_eval/metrics.py:511-513 @ 38bfe68`).
- **Docs out of sync with code.**
  - The evals README says authority scores `.com=0.5` by rule. The code sends .com to the LLM (`evals/README.md:192 @ 38bfe68`, `evals/quality_eval/metrics.py:212-224 @ 38bfe68`).
  - quality_eval's "Zero-cost" command leaves hallucination switched on (`evals/quality_eval/README.md:73-74 @ 38bfe68`).
  - The run_eval docstring still calls the citation metric "Citation Ratio" (`evals/quality_eval/run_eval.py:7 @ 38bfe68`).
  - The quality_eval suite says 5 metrics; the top-level README says 6 (`evals/quality_eval/suite.py:133-144 @ 38bfe68`, `evals/README.md:188-195 @ 38bfe68`).
- **Single-family judging and small samples.** context_filter states this itself (`evals/context_filter/README.md:147-149 @ 38bfe68`). Pairwise results also vary between judge runs (inferred): the standalone `pairwise_jev_vs_none.json` counts 6 wins, 11 ties, 11 losses (`evals/context_filter/results/pairwise_jev_vs_none.json:1-30 @ 38bfe68`), while the README and summary report 6/12/10 (`evals/context_filter/README.md:77 @ 38bfe68`).
- **No committed quality_eval runs**, so its README numbers cannot be checked. The single-agent vs multi-agent comparison is never reported, and multi-agent cost is not tracked (`evals/quality_eval/benchmark.py:167 @ 38bfe68`).
- **Hard-coded developer-local API key file paths** in the runners (`evals/quality_eval/perturbation.py:278-282 @ 38bfe68`, `evals/quality_eval/benchmark.py:584-593 @ 38bfe68`).
- **No CI or regression gate.** Every suite is a manual script that needs paid OpenAI and Tavily keys (inferred: no runner, threshold or assertion beyond perturbation's printed PASS/FAIL; `evals/quality_eval/perturbation.py:194-197 @ 38bfe68`).

## Files to read to build something similar

- `evals/simple_evals/simpleqa_eval.py`: the three-way factuality grader prompt and how its reply is parsed.
- `evals/simple_evals/run_eval.py`: end-to-end runner, the accuracy/F1/answer-rate formulas, and the structured JSONL run log with git commit and model metadata.
- `evals/quality_eval/base.py`: a minimal metric, sample and result abstraction with group and concept tags.
- `evals/quality_eval/metrics.py`: ground-truth-free metrics and their judge prompts (claim support scale, adaptive subtopics, authority tiers).
- `evals/quality_eval/suite.py`: metric registry and an evaluate loop where a failed metric is skipped instead of aborting the run.
- `evals/quality_eval/perturbation.py`: a monotonicity test that checks metric reliability before trusting the metric.
- `evals/quality_eval/benchmark.py`: config × topic matrix, log diff with `--compare`, and monkeypatch capture of multi-agent sources.
- `evals/context_filter/collect.py` and `replay.py`: record pipeline inputs once, then replay them to isolate a single component.
- `evals/context_filter/judge.py`: a pairwise judge run in both orders, plus a context-precision judge.
- `evals/context_filter/README.md`: a model write-up with method, cost and quality tables, sign tests, and caveats.
- `gpt_researcher/context/select.py`: how a benchmark result became a default setting with fallbacks.
- `gpt_researcher/agent.py` (lines 486-516, 766-811): the cost, source and external-context hooks that evals need from the agent.
