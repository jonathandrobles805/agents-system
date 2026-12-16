# Research: how factory-core can read code in any language, not only JavaScript and TypeScript

- Question: How can factory-core extract imports, definitions and references from Python, Go, Solidity, Rust, Java and other languages while its core stays zero-dependency, and how do GitHub, Sourcegraph, Google, Meta and analysis tools read many languages?
- Slug: factory-core-gap-3-any-language
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 3 of 9, plan Wave 2); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, read the documentation listed under Sources on 2026-12-15, and benchmarked web-tree-sitter in Node 22 on public clones of NetBox, Grafana and OpenZeppelin with scripts kept outside this repository. Those measurements are tagged `[inferred]`. Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. Only JS/TS-family files are scanned. [verified: factory-core/lib/map/source.js:5-5] `export const CODE_EXT = /\.(?:[cm]?jsx?|[cm]?tsx?|vue|svelte)$/;`
- F2. Every other file is passed over by the scanner. [verified: factory-core/lib/map/build.js:77-78] `if (!CODE_EXT.test(f)) continue;`
- F3. The import resolver knows only Node and TypeScript rules. [verified: factory-core/lib/map/packages.js:1-15] `Resolving imports the way Node and TypeScript do`
- F4. The map reads 3.1% of NetBox's code and 58.9% of Grafana's. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:34-34] `(11,896/20,194)`
- F5. It does not read Python (1,310 files), Go (7,895) or Solidity (6). [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:36-36] `Go 7,895`
- F6. The Go router `pkg/api/api.go` shows 0 impacted files. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:62-62] `the Go HTTP router`
- F7. `table:dashboard` returns 2 files, while about 162 Go files under `pkg/` mention the table. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:64-71] `about 162 Go files under`
- F8. A blind spot looks exactly like "no dependents". [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:122-122] `A blind spot looks exactly like "no dependents"`
- F9. Regex matching already produced fake JS links where code sits inside strings that a template writes out. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:48-48] `sits inside Solidity source text`

### How others read many languages

- F10. Tree-sitter grammars ship `queries/tags.scm` with `@role.kind` captures (`@definition.function`, `@reference.call`), and GitHub's search-based code navigation is named as a notable application. [docs: https://tree-sitter.github.io/tree-sitter/4-code-navigation.html @ 2026-12-15]
- F11. The npm grammar packages for Python, Go, Java, Rust and Solidity each include `tags.scm`. [inferred: from the researcher's inspection of the installed npm grammar packages on 2026-12-15]
- F12. GitHub's stack-graphs was archived on 9 Sep 2025. [docs: https://github.com/github/stack-graphs @ 2026-12-15]
- F13. GitHub's Semantic was archived on 1 Apr 2025 and is "no longer supported or updated by GitHub". [docs: https://github.com/GitHub/semantic @ 2026-12-15]
- F14. Tree-sitter itself is maintained: web-tree-sitter 0.27.3 shipped on 2026-12-14. [inferred: from the researcher's `npm view web-tree-sitter` output on 2026-12-15]
- F15. SCIP is "a language-agnostic protocol for indexing source code" (protobuf, Apache-2.0), with indexers for Java/Scala/Kotlin, TypeScript, Rust (rust-analyzer), C/C++, Ruby, Python, C#, Dart and PHP. [docs: https://github.com/sourcegraph/scip @ 2026-12-15]
- F16. scip-go needs "a checkout whose dependencies resolve" and runs once per `go.mod`. [docs: https://sourcegraph.com/docs/code-navigation/index-go @ 2026-12-15]
- F17. scip-python is built on Pyright, runs in a virtualenv with dependencies installed, and indexed Django at about 595 lines per second. [docs: https://sourcegraph.com/blog/scip-python @ 2026-12-15]
- F18. Kythe extractors write `.kzip` compilation units and indexers emit graph entries from them: one producer per language, one store. [docs: https://kythe.io/examples/ @ 2026-12-15]
- F19. Glean keeps schemas per language, adds a language-neutral abstraction layer in the schema itself, and aims for indexing cost of O(changes). [docs: https://engineering.fb.com/2024/12/19/developer-tools/glean-open-source-code-indexing/ @ 2026-12-15]
- F20. Semgrep translates each tree-sitter CST into its generic AST. [docs: https://docs.semgrep.dev/contributing/adding-a-language @ 2026-12-15]
- F21. `@ast-grep/napi` builds in only JS/TS/HTML/CSS; other languages go through `registerDynamicLanguage`. [docs: https://ast-grep.github.io/reference/api.html @ 2026-12-15]
- F22. Linguist detects language by extension, then heuristics and a classifier for ambiguous cases such as `.h`. [docs: https://github.com/github/linguist/blob/master/CONTRIBUTING.md @ 2026-12-15]
- F23. Python namespace-package portions may reside in different locations, and relative imports use leading dots. [docs: https://docs.python.org/3/reference/import.html @ 2026-12-15]
- F24. A Go package path is the module path joined with the subdirectory; `go.work` `use` excludes nested modules, and local `replace` and `vendor/` change targets. [docs: https://go.dev/ref/mod @ 2026-12-15]
- F25. Each Solidity `remappings.txt` covers its own directory tree, and the closest one wins. [docs: https://hardhat.org/docs/guides/writing-contracts/remappings @ 2026-12-15]
- F26. Cargo path dependencies inside the workspace automatically become members, and members accept globs. [docs: https://doc.rust-lang.org/cargo/reference/workspaces.html @ 2026-12-15]
- F27. web-tree-sitter in Node 22, single thread, running an imports + definitions + calls query: NetBox 1,310 `.py` in 4.0 s (3.1 ms per file, 359 MB RSS driven by one 6 MB file the existing 1 MB cap skips, 0 files with ERROR nodes); Grafana `pkg/` 6,408 `.go` in 12.7 s (2.0 ms, 121 MB, 218 ERROR files); OpenZeppelin 458 `.sol` in 0.33 s (0.7 ms, 93 MB, 0 ERROR files). [inferred: from the researcher's benchmark on public clones, scripts not kept in this repository]
- F28. Output hashes were identical on web-tree-sitter 0.25.10 and 0.27.3. [inferred: from the same benchmark]
- F29. Every Go parse error sampled was Go 1.26 `new(expr)`, which tree-sitter-go 0.25.0 does not parse yet. [inferred: from the same benchmark]
- F30. The community bundle `tree-sitter-wasms` (Unlicense, 52 MB) fails to load on web-tree-sitter 0.27 (`getDylinkMetadata`); the per-grammar npm packages ship working `.wasm` files, all MIT: Python 458 KB, Go 217 KB, Solidity 509 KB, Java 415 KB, Rust 1.1 MB. [inferred: from the same benchmark]
- F31. At 30k files, tree-sitter parsing costs about 60-90 s cold on one core and 15-25 s on 4 workers; a warm rebuild reparses only changed hashes, close to today's 9.9 s. [inferred: from F27]
- F32. A shared syntax layer (tree-sitter queries) plus one resolver per language gives exact file-level imports, and compiler-backed SCIP indexes add precision only where a working build exists, so the syntax layer is the floor and SCIP an opt-in tier. [inferred: from F10,F15,F16,F17,F18,F19,F20,F23,F24,F25,F26]

## What I could not verify

- U1. tree-sitter-go support for `new(expr)`, which affects 3.4% of Grafana `pkg/` [unknown] Resolve by: testing upstream HEAD; patch the grammar or accept `partial`.
- U2. Worker scaling and memory at 30k files, measured so far on 2 cores, single thread [unknown] Resolve by: a full-tree Grafana run on 4 and 8 cores.
- U3. Quality of the Kotlin, C# and PHP grammars [unknown] Resolve by: the ERROR rate on one large public repository per language before each language pack ships.
- U4. How much of Django's dependency structure is string-based (`INSTALLED_APPS`, URLconf), which imports cannot see [unknown] Resolve by: a Django pack measured on NetBox's 26 `urls.py` files (benchmark report line 103).
- U5. Size and correctness of a zero-dependency SCIP reader [unknown] Resolve by: a prototype diffed against `scip print --json` on NetBox.
- U6. Upstream licences beyond npm metadata [unknown] Resolve by: vendoring each LICENSE file, with a CI check.

## Confidence

High for F1 to F9: the v4 source and the testers' reports in this repository. Medium-high for F10 to F26: official documentation. Medium for F11, F14 and F27 to F31: the researcher's own measurements outside this repository, not yet reproduced by the independent testers. Medium for F32: a design conclusion.

## Recommendation

Option B now, option C opt-in, under the owner's decision of 2026-12-15: **tree-sitter is an optional add-on.** The core stays zero-dependency. With the add-on installed, files in supported languages become `syntactic`; without it they stay `unread` with reason `no_extractor:<lang>` and impact reports `unknown` for them through the gap 2 contract, never "no dependents". This is a Wave 2 step in `docs/plans/factory-core-plan.md`, built on the shared pack interface from Wave 1.

### Options

| Option | Precision | Cost / risk |
|---|---|---|
| A. Regex per language | Breaks on strings and comments; already caused fake JS links (F9) | N regex dialects, no "partial" signal |
| B. Tree-sitter WASM + queries + resolver per language | Exact file-level imports; calls by name | 2-3 ms per file; grammars lag new syntax; one dependency (optional) |
| C. B + optional SCIP ingestion | Compiler-accurate where indexed | User runs an indexer in a working environment; stale-index risk |
| D. Kythe/Glean | Highest | Build integration and servers; not a Step-0 CLI |

### Design

- **`lib/lang/detect.js`**: extension and filename table taken from Linguist `languages.yml` (MIT) plus shebang sniffing; `.gitattributes` `linguist-language` overrides; an unknown code extension becomes `lang: "unknown"`, never dropped. Zero-dependency, part of the core.
- **`lib/lang/parser.js`** (add-on): lazy web-tree-sitter loader; `worker_threads` pool of `min(cores, 8)`, input sorted and output merged in sorted order so results do not depend on worker count; content cache `factory/map/.cache/parse/<sha256>.json` (not committed), keyed by file hash + pack version + `.wasm` hash.
- **`lib/lang/packs/{python,go,solidity,rust,java,ruby,php,csharp}.js`**, each implementing the shared pack interface; JS/TS migrates behind the same contract later. Language pack shape: `{ id: 'go', version: 1, extensions: ['.go'], grammar: { wasm: 'grammars/tree-sitter-go.wasm', sha256: '…', from: 'tree-sitter-go@0.25.0' }, project(files, read) {}, queries: { imports: '…', tags: '…' }, extract(captures) {} /* { imports:[{spec,line}], defs:[{name,kind,line}], refs:[{name,line}] } */, resolve(from, spec, model) {} /* {files:[…]} | {external:'pkg'} | {unknown:'reason'} */ }`.
- **`lib/lang/scip.js`**: zero-dependency protobuf reader for `index.scip`.
- **Resolvers.** Go: longest module prefix, then package directory, then its non-test `.go` files. Python: dotted name to `mod.py` or `__init__.py` across source roots (root, `src/`, configured), leading dots for relative imports, all portions of a namespace package. Solidity: closest remapping, then `node_modules`; `is X` adds an inheritance edge. Rust: `mod x;` to `x.rs` or `x/mod.rs`; `crate::` and member names through the Cargo workspace. Java/Kotlin: fully qualified name to `<sourceRoot>/a/b/C.java`. Definitions and references feed name-based `calls` links at low confidence.
- **Map format.** Every file node gets `lang` and a read state (aligned with gap 2: `syntactic`, `partial` when the tree has ERROR nodes, `unread` with `no_extractor:<lang>` when no pack or no add-on). The researcher's report named these `read: full | partial | none | skipped`; the plan maps them onto gap 2's states so there is one vocabulary. Every edge gets `producer` (`ts:go@1`, `scip:scip-python@0.6.8`) and `confidence` (`syntactic` or `precise`). `map.coverage` holds counts per language plus the import-resolution rate.
- **SCIP tier.** `factory map build --scip <file>` (repeatable). References become file-to-definition-file edges marked `precise`; for files the index covers they replace that language's syntactic `calls` edges. If any indexed file's hash differs from the working tree, the whole index is rejected with a warning.
- **Fail-safe rule.** `impact` returns `unknown` when the queried file or any file on a path is unread, partial or skipped, or when an import resolves to `unknown`. It never returns "0 impacted" for unread code.
- **Dependencies.** `web-tree-sitter` (MIT, 4.7 MB, actively released) is an optional add-on, never a required dependency. Grammar `.wasm` files (about 3 MB for 8 languages) ship with the add-on, with checksums and LICENSE files, built with a pinned tree-sitter CLI, not the community bundle (F30).
- **Speed.** Keep the 1 MB cap and `tree.delete()`, and abort slow parses through the progress callback (`skipped: parse-timeout`).

### Proof gates (with the add-on installed)

| Project | Gate |
|---|---|
| netbox-community/netbox | ≥ 95% of `.py` files read in full; ≥ 95% of first-party imports resolved; 50-link audit ≥ 95% REAL |
| grafana/grafana | ≥ 95% of Go files read (full or partial); `api.go` impacted > 0; cold build ≤ 30 s on 4 cores; warm ≤ 12 s; ≤ 600 MB |
| scaffold-eth-2, OpenZeppelin | 100% of `.sol` files read; 100% of `@openzeppelin/` and `forge-std/` imports resolved |
| tokio-rs/tokio, spring-petclinic | ≥ 90% of intra-repo imports resolved |

- **Without the add-on:** every file in these languages is `unread` with `no_extractor:<lang>`, and impact on Grafana `pkg/api/api.go` and NetBox models answers `unknown`, exit 4 (the gap 2 gate).
- **Against SCIP:** syntactic file edges reach ≥ 0.95 precision and ≥ 0.70 recall against the scip-python (NetBox) and scip-go (Grafana) file graphs.
- **Determinism:** `map.json` byte-identical across two runs, between 1 and 8 workers, and between a cold and a warm cache.
- **Planted faults** (each caught): (1) a new Go package imported by `pkg/api`: impact includes `api.go`; (2) a namespace package split across two roots: both portions linked; (3) an import only a nested `remappings.txt` resolves: it resolves to the nested target; (4) a `.zig` file and a Go file with a syntax error: impact says `unknown`; (5) a stale SCIP index: rejected.

## Sources

- `factory-core/lib/map/source.js`, `factory-core/lib/map/build.js`, `factory-core/lib/map/packages.js`
- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- https://tree-sitter.github.io/tree-sitter/4-code-navigation.html
- https://github.com/github/stack-graphs
- https://github.com/GitHub/semantic
- https://github.com/sourcegraph/scip
- https://sourcegraph.com/docs/code-navigation/index-go
- https://sourcegraph.com/blog/scip-python
- https://kythe.io/examples/
- https://engineering.fb.com/2024/12/19/developer-tools/glean-open-source-code-indexing/
- https://docs.semgrep.dev/contributing/adding-a-language
- https://ast-grep.github.io/reference/api.html
- https://github.com/github/linguist/blob/master/CONTRIBUTING.md
- https://docs.python.org/3/reference/import.html
- https://go.dev/ref/mod
- https://hardhat.org/docs/guides/writing-contracts/remappings
- https://doc.rust-lang.org/cargo/reference/workspaces.html
