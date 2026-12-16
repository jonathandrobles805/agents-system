# Research: how factory-core can report files it cannot read as unknown, instead of letting them look safe

- Question: How should factory-core record, report and act on files it did not read, so that silence never means "no dependents", and how do established analysis and build tools report partial coverage?
- Slug: factory-core-gap-2-unread-fail-safe
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 2 of 9, plan Wave 1 foundation); decision 0020

## Method

A researcher read factory-core v4's evaluation reports in `factory-core/eval/reports/` and the v4 source, then read the documentation, schemas and source files listed under Sources on 2026-12-15 (source files pinned to a commit in the URL). Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. The map reads only part of the code: NetBox 3.1%, Grafana 58.9%, Mercur 68.6%. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:34-34] `(55/1,787)`
- F2. Never read: Go 7,895 files, Python 1,310, Solidity 6, and 1,998 TypeScript files under `vendor/`. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:36-36] `Python 1,310`
- F3. `impact pkg/api/api.go`, Grafana's Go HTTP router, returned 0 dependents. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:62-62] `the Go HTTP router`
- F4. The testers concluded that a blind spot looks exactly like "no dependents". [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:122-122] `A blind spot looks exactly like "no dependents"`
- F5. The default `vendor` ignore drops Mercur's seller side with no warning. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:92-92] `2,153 files in all`
- F6. The default `build` ignore drops Grafana's first-party `pkg/build/`. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:115-115] `365 first-party Go files`
- F7. The earlier gap record already states that an unread file cannot be told from a file with no dependents. [verified: docs/research/factory-core-impact-map-gaps.md:18-18] `An unread file is indistinguishable from a file with no dependents`
- F8. The earlier gap record concludes that coverage must be a reported state of every file. [verified: docs/research/factory-core-impact-map-gaps.md:42-42] `Coverage must be a reported state of every file`
- F9. Decision 0020 already requires impact to list unread files in affected sections as unknown. [verified: docs/decisions/0020-factory-core-impact-map.md:20-20] `lists unread files in affected sections as unknown`
- F10. Every file gets a map node with no skip field. [verified: factory-core/lib/map/build.js:67-70] `nodes[f] = { kind: 'file', section: section || null };`
- F11. A file outside the JS/TS extension set is passed over by the scanner, so a Go file looks "scanned, zero links". [verified: factory-core/lib/map/build.js:77-78] `if (!CODE_EXT.test(f)) continue;`
- F12. Ignored files are removed from the file list before the map sees them. [verified: factory-core/lib/repo.js:60-60] `matchesAny(f, ignore)`
- F13. Impact then throws for an ignored file instead of answering. [verified: factory-core/lib/impact.js:31-33] `is not in the map`
- F14. Impact's text output never reads a skip state and prints "nothing found" or "none" for empty lists. [verified: factory-core/lib/impact.js:233-247] `nothing found`
- F15. Import extraction keeps only literal specifiers, so a non-literal `import(x)` is dropped without a note. [verified: factory-core/lib/map/extract.js:15-25] `seen.set(m[2], lineOf(m.index))`
- F16. A relative specifier that resolves to no file adds no edge and no note. [verified: factory-core/lib/map/build.js:99-105] `for (const target of resolveAll(p.file, imp.spec))`
- F17. The `.env.example`, `.prisma` and `.sql` reads have no try/catch, so one unreadable file stops the build. [verified: factory-core/lib/map/build.js:236-258] `readFileSync(join(root, f), 'utf8')`

### How others report partial coverage

- F18. CodeQL counts a file as scanned "if some lines of code in that file were processed", shows coverage as a percentage by language, and offers CSV lists of the files analysed. [docs: https://docs.github.com/en/code-security/concepts/code-scanning/tool-status-page @ 2026-12-15]
- F19. CodeQL treats a few extractor errors as healthy. [docs: https://docs.github.com/en/code-security/reference/code-scanning/troubleshoot-analysis-errors/extraction-errors-in-the-database @ 2026-12-15]
- F20. Semgrep gives every skipped file a `skipped_target {path, reason, details}` record with a reason from a closed list (`exceeded_size_limit`, `analysis_failed_parser_or_internal_error`, `wrong_language`, `binary`, `insufficient_permissions`), marks parse errors `PartialParsing`, and shows the skipped list only with `--verbose` (schema lines 997-998 and 1087-1150 at commit dcb7960c). [docs: https://github.com/semgrep/semgrep-interfaces/blob/dcb7960c/semgrep_output_v1.atd @ dcb7960c]
- F21. SARIF's `invocation` holds `executionSuccessful` and `toolExecutionNotifications`, and `result.kind` includes `open` besides `pass` and `fail`. [docs: https://github.com/oasis-tcs/sarif-spec/blob/d428b42f/sarif-2.1/schema/sarif-schema-2.1.0.json @ d428b42f]
- F22. Kythe's `AnalysisResult.Status` has `COMPLETE`, `INCOMPLETE` ("ended after partial results") and `INVALID_REQUEST`. [docs: https://android.googlesource.com/platform/external/kythe/+/60c3b835/kythe/proto/analysis.proto @ 60c3b835]
- F23. A SCIP `Index` holds only `metadata`, `documents` and `external_symbols`, with no field listing files that were not indexed (`scip.proto` lines 20-38 and 74-106 at c3a4ab4d). [docs: https://github.com/sourcegraph/scip/blob/c3a4ab4d/scip.proto @ c3a4ab4d]
- F24. Sourcegraph makes up for it at read time: precise navigation can be unavailable or fall back to search-based results. [docs: https://sourcegraph.com/docs/code-navigation/precise-code-navigation @ 2026-12-15]
- F25. `bazel query` exits 3 for "Partial success, but the query encountered 1 or more errors" and 7 for failure. [docs: https://bazel.build/run/scripts @ 2026-12-15]
- F26. Pants exposes `unowned_dependency_behavior = error | warning | ignore`. [docs: https://pantsbuild.org/dev/reference/subsystems/python-infer @ 2026-12-15]
- F27. Nx returns every project name when a lock-file diff cannot be pinned to packages (`lock-file-changes.ts` lines 30-57 and 114-126 at 43b198ad). [docs: https://github.com/nrwl/nx/blob/43b198ad/packages/nx/src/plugins/js/project-graph/affected/lock-file-changes.ts @ 43b198ad]
- F28. Turborepo considers all packages changed when the checkout is too shallow. [docs: https://turborepo.dev/docs/reference/run @ 2026-12-15]
- F29. "Virtually all published whole-program analyses are unsound", and the authors ask tools to identify clearly the nature and extent of their unsoundness. [docs: https://www.doc.ic.ac.uk/~livshits/papers/pdf/cacm15.pdf @ 2026-12-15]
- F30. Coverage has to travel inside the answer itself: where it is absent (SCIP) or opt-in (Semgrep), a missing file passes as a negative answer, and the tools that fail safe widen the answer or exit with a different code. [inferred: from F18,F20,F21,F22,F23,F24,F25,F27,F28,F29]

## What I could not verify

- U1. How noisy section-scoped unknown lists are on mixed-language repositories [unknown] Resolve by: the noise-budget run on Grafana and NetBox.
- U2. Precision of the text-search `mentions` [unknown] Resolve by: an audited 50-hit sample per repository.
- U3. Whether the factory's Step 3 honours `status` [unknown] Resolve by: a contract test feeding it `partial` and `unknown` answers.
- U4. Which callers rely on today's 0/1 exit codes [unknown] Resolve by: grepping hooks, CI templates and docs before release.
- U5. Cost of a zero-dependency SCIP reader [unknown] Resolve by: a timed spike on scip-go output for Grafana.

## Confidence

High for F1 to F17: testers' verbatim reports and the v4 source in this repository. Medium-high for F18 to F29: official documentation and schemas pinned to commits, read through the researcher's report. Medium for F30: a design conclusion drawn from them.

## Recommendation

Adopt option C, the coverage contract: every file gets one read state, every impact answer carries a `status`, and `factory impact` exits 0 for complete, 3 for partial and 4 for unknown (the owner's decision of 2026-12-15, after Bazel in F25). This is a Wave 1 foundation in `docs/plans/factory-core-plan.md`: gaps 3 to 9 report their own unread or undecidable files through it.

### Options

| Option | Gain | Trade-off |
|---|---|---|
| A. A warning line in the text | Trivial | JSON consumers still read silence as safe |
| B. Node levels plus a coverage report | Good for people | The answer itself still carries no coverage (the SCIP weakness, F23) |
| **C. Coverage contract** | Silence never means safe | Longer output; exit codes change; noisy until extractors land |
| D. Precise indexes only | Most accurate | Needs builds and toolchains everywhere; breaks zero dependencies |

### Design

- **One state per file**, on its map node, with a `reason`:
  - `precise`: from an imported compiler index (a future SCIP reader); only documents actually in the index get it.
  - `syntactic`: an extractor ran. Today's JS/TS scanner is `syntactic` with `extractor: "js-scan@4"`. Its `unresolved: [{line, kind}]` entries (non-literal import, unresolved relative specifier, unresolved URL) set `partial: true`.
  - `text-only`: no extractor, but the file is valid UTF-8, so it can be searched.
  - `unread`, with one closed reason: `no_extractor:<lang>`, `too_large`, `binary` (a NUL in the first 8 KB), `decode_error`, `unreadable`, `vendored:<evidence>`, `generated:<evidence>`, `minified`, `parse_error`, `extractor_crash`, `ignored_by_config:<pattern>`.
  - `not_code`: a closed extension table only; unknown extensions never qualify.
- **Ignored files.** `listFiles` returns them separately and they are written to `factory/map/coverage.json` as `{pattern, count, files[]}`. Impact on one answers `unknown` instead of throwing (F13).
- **Modules.** New `lib/map/coverage.js`: language table, binary and UTF-8 tests, level and reason, per-section and per-language roll-ups, policy check. `build.js` wraps every extractor call so a throw becomes `extractor_crash` (F17). `impact.js` adds the fields below. `bin/factory.js` adds the exit codes and `factory coverage [--json]`, like CodeQL's status page (F18). No dependencies: `Buffer`, `TextDecoder({fatal:true})`, `git grep -F -l -z`. Byte caps only, never time caps, so output stays deterministic.
- **Every impact answer carries a `status`**, for example `{"status":"partial","coverage":{"scope":["backend","ui"],"read":{"syntactic":11896,"text-only":7895,"unread":403}},"candidates":[...],"unknown":{"mentions":[{"file":"pkg/api/api.go","read":"text-only","hit":"/api/datasources","at":"pkg/api/api.go:312"}],"unresolved_callers":[{"file":"src/loader.ts","at":"src/loader.ts:40","kind":"dynamic-import"}],"by_reason":{"no_extractor:go":7895}}}`.
  - `complete`: every target is `precise` or `syntactic`, and the scope has no non-allow-listed `unread`, `text-only` or `partial` files.
  - `unknown`: the target itself is below `syntactic`.
  - `partial`: anything in between.
  - The scope is the sections involved, plus the sections that consume them per the cards, plus each target's package.
  - Text-only fallback: `git grep` for the target's basename, exports, routes and env/table names over the scope's text-only and partial files. Hits go to `unknown.mentions`, labelled search-based (as Sourcegraph labels its fallback, F24), never merged into candidates.
- **Text output.** A banner after the header line, for example `COVERAGE: PARTIAL. 7,895 files in scope not read (no_extractor:go). Lists below are a lower bound.` or `UNKNOWN: pkg/api/api.go was not read (no_extractor:go). The map cannot say what depends on it.` A bare "nothing found" becomes "nothing found among read files (N unknown, see below)". Unknowns are grouped by section, reason and folder; `--json` lists every path (0020 forbids silent caps).
- **Failing closed.**
  1. `factory impact` exits 0 for `complete`, 3 for `partial`, 4 for `unknown`. `--allow-partial` maps 3 and 4 to 0 for interactive use.
  2. The factory's Step 3 contract: anything other than `status == "complete"`, including a missing `status`, widens the plan to section level (the Nx and Turborepo "everything" rule, scoped, F27 and F28) or sends the unknown list to review.
  3. `factory check` (CI) exits 1 when a code file in a section is below `syntactic` with no `settings.json` entry `coverage.allow: [{glob, reason}]`; when a section's unread count rises above the committed `coverage.json` baseline (a ratchet); or when `extractor_crash`, `unreadable` or `parse_error` counts exceed the repository's budget (default 0).
  4. An ignore pattern matching over 50 files without `.gitattributes` vendored evidence warns in `sections` (errors with `--strict`): the Mercur case (F5).
- **Scale.** One `stat` and an 8 KB read per non-JS file; the grep runs per query, inside the scope only. About 0.75 MB added to Grafana's 18.6 MB map.

### Proof gates

Projects: the five benchmark repositories, plus Outline and Actual for replay.

| Gate | Pass condition |
|---|---|
| Totality | Coverage records equal the `git ls-files -co --exclude-standard` count: 100% on all 5 |
| Known blind spots | Grafana `impact pkg/api/api.go` and NetBox `impact netbox/dcim/models/devices.py`: `unknown`, exit 4, with the reason. `impact public/app/core/services/backend_srv.ts`: `partial`, with `pkg/api/api.go` in `mentions` |
| Planted faults (Rabby and Outline clones) | 7 dependents of a target T: a chmod-000 file, a file over 1 MB, a NUL byte, invalid UTF-8, `import(varName)`, a first-party `vendor/` folder, and a forced extractor throw (`FACTORY_FAULT=extract:<path>`, test builds only). Each is in `candidates` or `unknown`, never under `complete`; the throw makes `check` exit 1. Required: 0 of 7 silent misses per repository |
| Replay safety | Outline and Actual held-out commits plus 50 Grafana Go+TS commits: 0 `complete` answers missing an unread co-changed file |
| Noise budget | Rabby, with at most 10 allow entries: at least 90% of replayed queries `complete`, and median `unknown` size at most 30 |
| Determinism and cost | Byte-identical rebuilds including `coverage.json`; Grafana build ≤ 10.9 s (+10%), memory ≤ +10% |
| CI gate | Grafana and NetBox on defaults: `factory check` exits 1, naming unread languages and counts; passes after allow entries with reasons |

## Sources

- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- `factory-core/lib/map/build.js`, `factory-core/lib/map/extract.js`, `factory-core/lib/repo.js`, `factory-core/lib/impact.js`
- `docs/research/factory-core-impact-map-gaps.md`, `docs/decisions/0020-factory-core-impact-map.md`
- https://docs.github.com/en/code-security/concepts/code-scanning/tool-status-page
- https://docs.github.com/en/code-security/reference/code-scanning/troubleshoot-analysis-errors/extraction-errors-in-the-database
- https://github.com/semgrep/semgrep-interfaces/blob/dcb7960c/semgrep_output_v1.atd
- https://github.com/oasis-tcs/sarif-spec/blob/d428b42f/sarif-2.1/schema/sarif-schema-2.1.0.json
- https://android.googlesource.com/platform/external/kythe/+/60c3b835/kythe/proto/analysis.proto
- https://github.com/sourcegraph/scip/blob/c3a4ab4d/scip.proto
- https://sourcegraph.com/docs/code-navigation/precise-code-navigation
- https://bazel.build/run/scripts
- https://pantsbuild.org/dev/reference/subsystems/python-infer
- https://github.com/nrwl/nx/blob/43b198ad/packages/nx/src/plugins/js/project-graph/affected/lock-file-changes.ts
- https://turborepo.dev/docs/reference/run
- https://www.doc.ic.ac.uk/~livshits/papers/pdf/cacm15.pdf
