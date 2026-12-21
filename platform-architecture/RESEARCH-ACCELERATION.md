# Acceleration research — for after scored run 2

Gathered 2026-12-21, before run 2. **Do not implement before run 2 completes** — the frozen run must first measure whether two-pass verification fixed the 73% random-sample score. Changing the pipeline now would confound the measurement.

## What exists (verified findings)

1. **No existing framework does what zi-platform does** (verified claims record with evidence binding, multi-pass independent verification, gap hunting, audit). Closest research analog: SAFE (Google DeepMind) — atomic-fact decomposition + independent verification — but for text factuality, not code. https://arxiv.org/abs/2403.18802

2. **Semgrep/Mandoline production evidence** — the key speedup lesson:
   - Models alone miss up to 90% of endpoints when choosing where to look; deterministic enumeration feeding model judgment is the biggest result driver
   - Deterministic call-graph/dataflow answers in milliseconds, zero tokens; token cost cut 65%; 2x+ true positives vs frontier models alone
   - https://semgrep.dev/blog/2026/3-5x-more-true-positives-how-we-benchmark-ai-powered-detection/
   - https://semgrep.dev/blog/2026/agentic-appsec-platform-vs-prompting-a-model/

3. **tree-sitter + SCIP** — open-source deterministic structure extraction (symbols, imports, call graphs, references) across Python/TS/Go/Rust/Java. Exactly the structural claim kinds (part, connection (imports), data). These claims could be generated deterministically, not written by LLMs, and they are already script-verified. Est. a third to a half of claim volume leaves the LLM pipeline.
   - https://novela.work/blog/2026-04-16-insighthub-code-intelligence-codex?lang=en
   - https://github.com/aleh-op/codeintel

4. **Cost-ordered checks** — falsifiable-claims research: cheap deterministic checks first, expensive LLM checks only where they discriminate. https://doi.org/10.36074/logos-20.11.2026.036

5. **Program-slice packets** — build verifier packets from dataflow slices (source→sink context) instead of ±15 flat lines. Better verifier accuracy → fewer dispute rounds → faster convergence.

## Adoption order after run 2

1. tree-sitter/SCIP deterministic structural extraction (biggest volume cut)
2. Semgrep OSS endpoint/sink enumeration feeding gap hunters (completeness AND speed)
3. Slice-based verification packets (fewer grinding rounds)

## Honest ceiling

Judgment claims (behavior, security reasoning, owner intent) are irreducibly LLM work — deterministic tools cannot verify "this leaks private data". Expected total cost reduction ~40-60%, not 95%. At that point 2-4k-file projects become comfortably feasible.
