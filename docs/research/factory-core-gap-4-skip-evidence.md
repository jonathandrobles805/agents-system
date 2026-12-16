# Research: how factory-core can decide vendored, generated and build output from evidence instead of folder names

- Question: How should factory-core decide which files to skip as vendored, generated or compiled, so that first-party code in folders named `vendor` or `build` is never dropped silently, and how do Linguist, Go, Sourcegraph, CodeQL, Semgrep and Nx decide?
- Slug: factory-core-gap-4-skip-evidence
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 4 of 9, plan Wave 1 foundation); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, read the upstream source files and documentation listed under Sources on 2026-12-15, and ran a prototype classifier on public clones of Mercur (fd2167a), Grafana (8f1d9339) and Rabby (c261e7a) with scripts kept outside this repository. Prototype measurements and upstream source readings without a fetchable URL are tagged `[inferred]`. Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. v4's default ignore list removes `build`, `dist`, `out`, `vendor` and `__generated__` folders from the file list, with no node and no warning. [verified: factory-core/lib/init.js:19-42] `'**/vendor/**',`
- F2. A second path rule marks any `vendor`, `vendors`, `third_party` or `.yarn` path as skipped "vendored". [verified: factory-core/lib/map/build.js:40-52] `if (VENDORED.test(f)) return 'vendored';`
- F3. Generated code is caught only when `@generated` is on the first line. [verified: factory-core/lib/map/build.js:85-88] `if (/@generated\b/.test(firstLine)) {`
- F4. On Mercur, the default ignore drops the seller dashboard (`packages/vendor/`) and the seller API (`packages/core/src/api/vendor/**`): 2,153 files. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:92-92] `2,153 files in all`
- F5. With that ignore removed, 1,998 files are still skipped as "vendored", and there is no override. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:93-93] `1,998 are still skipped as "vendored"`
- F6. That is 31% of Mercur's TypeScript. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:123-123] `31% of its TypeScript`
- F7. Grafana's `pkg/build/` (365 first-party Go files) and Rabby's `build/` scripts and tests are dropped silently. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:115-115] `365 first-party Go files`
- F8. Decision 0020 forbids deciding vendored and generated code from folder names alone. [verified: docs/decisions/0020-factory-core-impact-map.md:20-20] `never from folder names alone`
- F9. v4 already lists files with `git ls-files -co --exclude-standard`, so untracked build output is excluded before any ignore rule runs. [verified: factory-core/lib/repo.js:39-39] `'--exclude-standard'`
- F10. Mercur's own `.gitignore` already lists `build` and `dist`, so v4's `build/` default only ever removes tracked, team-owned files there. [inferred: from the researcher's reading of Mercur's `.gitignore` lines 28-29 at fd2167a, and F9]
- F11. Prototype counts: code files hit by v4's path rules Mercur 2,001, Grafana 218, Rabby 20; of these, evidence would skip Mercur 0, Grafana 44 (attribute or marker), Rabby 1 (`.yarn/releases`, over 1 MB); `.gitattributes` linguist paths Mercur 0, Grafana 872, Rabby 0; `Code generated ... DO NOT EDIT.` files that v4 scans as hand-written Mercur 0, Grafana 351, Rabby 0; classifier time 0.19 s, 0.78 s and 0.07 s. [inferred: from the researcher's prototype run on the three public clones]
- F12. Grafana's `pkg/build/wire` is a maintained fork of google/wire, a module listed in `go.work`, and 196 of its files are `testdata/`. [inferred: from the researcher's inspection of the Grafana clone]
- F13. Rabby's `_raw/vendor/bitbox02/*.js` is first-party glue holding a `chrome.runtime.onMessage` listener: the cross-process link kind of gap 6. [inferred: from the researcher's inspection of the Rabby clone]

### How others decide

- F14. Linguist combines path lists with content checks: `vendor.yml` has 168 regexes (including the generic `(^|/)vendors?/`, `dist/` and `testdata/`), and `generated.rb` has about 75 checks, mostly on content (the Go `^// Code generated` header in the first 40 lines, protobuf/Thrift/ANTLR "DO NOT EDIT" headers, minified files with average line over 110 characters for js/css, a trailing source-map comment, and Go vendoring only as `vendor/<domain>.com/...`). [inferred: from the researcher's reading of github-linguist/linguist `lib/linguist/generated.rb` lines 53-132, 188-206, 371-376 and 482-484, `lazy_blob.rb` lines 57-71 and `vendor.yml` lines 16-115]
- F15. Linguist's `.gitattributes` attributes `linguist-vendored` and `linguist-generated`, including un-vendoring with `-linguist-vendored`, replace its heuristics per path. [docs: https://github-redirect.dependabot.com/github-linguist/linguist/blob/master/docs/overrides.md @ 2026-12-15]
- F16. Linguist is MIT-licensed, so its rules can be ported with attribution. [inferred: from the researcher's reading of the linguist LICENSE file]
- F17. Go defines a generated file as one with a `^// Code generated .* DO NOT EDIT\.$` line before the first non-comment text. [inferred: from the researcher's reading of golang/go `src/cmd/go/alldocs.go` lines 593-600 and `src/go/ast/ast.go` lines 1119-1144]
- F18. The go command uses `vendor/` only at the module root, as made by `go mod vendor`. [inferred: from the researcher's reading of golang/go `src/cmd/go/alldocs.go` lines 199-201 and 1459-1473]
- F19. Sourcegraph Zoekt indexes vendored, generated and test files with a `FileCategory` (from go-enry, a Linguist port) and down-ranks them as low priority; only real skips drop content, each with a `SkipReason` (`TooLarge`, `Binary`, `TooManyTrigrams`), and counts per reason are kept in index metadata. [inferred: from the researcher's reading of sourcegraph/zoekt `index/file_category.go` lines 44-93, `index/builder.go` lines 594-700 and `api.go` lines 881-905]
- F20. CodeQL's JavaScript extractor excludes very little by default (`node_modules`, `bower_components`, `*.min.js`/`*-min.js`, `*.lock`), has no `vendor` or `build` rule, and applies user `include:`/`exclude:` filters after the defaults, so they can re-include anything. [inferred: from the researcher's reading of github/codeql `javascript/extractor/src/com/semmle/js/extractor/AutoBuild.java` lines 178-184 and 381-435]
- F21. Semgrep is the counter-example: its built-in ignore list holds `build/`, `vendor/`, `dist/` and `test/` with its own comment that "PHP composer uses vendor/ and C++ conan uses build/", a root `.semgrepignore` replaces the defaults wholesale, and it stopped loading `.gitignore` because that ignored git-tracked files. [inferred: from the researcher's reading of semgrep/semgrep `src/targeting/default.semgrepignore` and `Semgrepignore.ml` lines 30-43 and 104-135]
- F22. Nx has no folder-name heuristics: `.nxignore` removes files from the workspace file list it uses for project discovery and file hashing. [docs: https://nx.dev/reference/nxignore @ 2026-12-15]
- F23. Content checks need care: a strict licence-header check flagged 7 of 10 third-party Grafana flot files and 0 of Mercur's 2,002 vendor-named files; a loose `(c)` pattern gave 14 false positives; weak markers ("autogenerated") hit 82 files; and Linguist's generic regexes would also mark Mercur `vendor/`, which is fine for language statistics but wrong for impact. [inferred: from the researcher's prototype runs]
- F24. The tools that get this right classify instead of dropping, decide from ecosystem evidence and repository overrides, and list every real skip with a reason. [inferred: from F14,F15,F17,F18,F19,F20,F21,F22,F23]

## What I could not verify

- U1. How many noisy links scanned third-party JS adds [unknown] Resolve by: counting links from `suspect-vendored` files on the 5 benchmark repositories; make `vendored-probable` a skip only if those links are 5% or more of all links and an audit finds them to be noise.
- U2. How workspace members are found for Python, Gradle, Maven and Bazel [unknown] Resolve by: adding NetBox, one Gradle repository and one Bazel public repository, then auditing rule-2 coverage.
- U3. The 82 weak generated markers [unknown] Resolve by: auditing all 82 and adopting only exact generator headers that show 0 false positives.
- U4. Nested `.gitattributes` handling and `git check-attr` speed at 100k+ files [unknown] Resolve by: a nested-attributes fixture and a timed run on a 100k-file public repository.
- U5. Path-hit counts on scaffold-eth-2 and NetBox, not measured [unknown] Resolve by: running the prototype on both in the testers' harness.

## Confidence

High for F1 to F9: the v4 source and the testers' reports in this repository. Medium-high for F14 to F22: upstream source and documentation read by the researcher, cited by file and line but not fetchable from this repository. Medium for F10 to F13 and F23: the researcher's own prototype, not yet reproduced by the independent testers. Medium for F24: a design conclusion.

## Recommendation

Adopt option C: an evidence classifier that classifies instead of dropping, lists every skip with its evidence, and honours Linguist-compatible `.gitattributes` overrides. This is a Wave 1 foundation in `docs/plans/factory-core-plan.md`: it feeds gap 2's `vendored:<evidence>` and `generated:<evidence>` reasons, and Mercur's seller side and Grafana's `pkg/build` must be mapped before Wave 2 packs are measured on them.

### Options

| Option | Effect | Trade-off |
|---|---|---|
| A. Shorter name lists | Fixes both cases now | The next domain word breaks again; skips stay unlisted |
| B. Port Linguist rules as-is | Mature | Generic regexes repeat the Mercur bug (F23) |
| **C. Evidence classifier, classify-don't-drop, every skip listed, Linguist-compatible overrides** | Fixes both cases; tags 1,149 Grafana generated files; every decision auditable | About 300 lines of rules; suspect third-party code (flot) is scanned, adding some noise |
| D. Build-system truth (`go list`, tsc references, Bazel query) | Exact ownership | Needs toolchains, slow; later, as extra evidence |

### Design

- **Module.** `lib/map/classify.js`, pure, no dependencies. Inputs: file list and sizes, the first 4 KB of each code file (which `build.js` reads already), workspace manifests, and one `git check-attr --stdin -z linguist-vendored linguist-generated factory-scan` call. Each file node gets `{ "class": "first-party|generated|fixture|vendored|compiled|large|binary|submodule", "read": "scanned|skipped", "evidence": [{ "rule": "go-mod-vendor@1", "detail": "vendor/modules.txt" }] }`.
- **Rules, first decisive one wins:**
  1. **User intent.** `sections.json` `ignore`, then `.gitattributes` `factory-scan` / `-factory-scan`, then `linguist-vendored` / `linguist-generated` (including `=false`). Linguist semantics, so GitHub diffs and the map agree. User rules extend the defaults; unlike Semgrep (F21) they never replace them.
  2. **First-party proof.** A path under a declared workspace member (`package.json` workspaces, `pnpm-workspace.yaml`, `go.work use`, Cargo or uv workspace) turns rules 3 and 6 off for it. This rescues Mercur `@mercurjs/vendor` and Grafana `pkg/build/wire`.
  3. **Ecosystem vendoring proof, skip:** `vendor/modules.txt` beside `go.mod`, `vendor/autoload.php` or `vendor/composer/installed.json`, Linguist's `vendor/<domain>.<tld>/`, `node_modules`, `bower_components`, `.yarn/{releases,plugins,sdks}`.
  4. **Generated markers in the leading comments:** the Go regex (F17), `@generated`, and exact protoc/grpc/Thrift/ANTLR headers (ported with attribution). These files are **scanned**: their links get `provenance: "generated"` plus the generator name, and they are down-ranked. Generated code carries real links (CUE to Go/TS, missed at benchmark report line 114). `testdata/` and `__fixtures__/` are `fixture`: scanned and tagged test.
  5. **Compiled output, skip:** the current minified rule, an average line over 110 characters for js/css, `sourceMappingURL` in the last 300 bytes, `*.min.*` / `*.bundle.*`, files over 1 MB, and binary files.
  6. **Name-only suspicion** (`vendor|third_party|dist|build|out`, no proof): **scan**, tag `suspect-vendored` (or `vendored-probable` if most of the folder has strict foreign licence headers), and list it with a paste-ready `.gitattributes` line. Noise beats blind spots.
- **Defaults.** In git repositories, drop `build`, `dist`, `out`, `vendor` and `__generated__` from `DEFAULT_IGNORE`, because `--exclude-standard` already removes untracked output (F9). Keep them only for non-git walks, and list them there too.
- **CLI and output.** `factory map skips [--reason R] [--json]` lists every skipped or suspect file, grouped by reason, with counts and evidence. `factory sections` warns when a workspace member is skipped or more than 10% of code is skipped. `map.json` gets `coverage.by_class`, `coverage.by_reason` and `classifier_version`. Skipped nodes stay in the map; impact reports them, and suspect files in affected sections, as unknown through the gap 2 contract, never "safe" (decision 0020 item 2).
- **Determinism and speed.** Fixed rule order, sorted files, fixed reason set; one git process plus head reads (0.78 s for 26k files, mostly reads `build.js` already does).
- **Dependencies.** None; Linguist regexes ported with a NOTICE and a test pinned to an upstream commit.

### Proof gates

The independent testers run the five benchmark repositories plus a planted fixture.

- **Mercur:** 0 of the 2,153 benchmark files missing; 0 of the 2,001 path-hit code files skipped.
- **Grafana:** all 366 `pkg/build` files mapped, with the 196 `testdata` files tagged fixture; at least 1,100 files tagged generated; flot listed with a reason.
- **Rabby:** `build/` (15), `__tests__/build` (3) and `_raw/vendor/bitbox02` scanned, and the bitbox02 `onMessage` listener linked (with gap 6); `.yarn/releases/*.cjs` skipped with a reason.
- **NetBox and scaffold-eth-2:** an audit of 50 files per skip reason finds 0 first-party files skipped.
- **Planted faults** (`test/fixtures/skip-evidence`): (1) `go mod vendor` output is `vendored`; (2) a 200 KB one-line `src/app.js` is `compiled`; (3) `src/build/routes.ts` with an Express route, called from elsewhere: the link exists; (4) a licence comment, then `// Code generated by x. DO NOT EDIT.`: `generated`; (5) `packages/vendor/** linguist-vendored`: skipped with reason `gitattributes`, and `-linguist-vendored`: scanned; (6) a vendor folder with no evidence: scanned, `suspect-vendored`, and listed.
- **Determinism and cost:** byte-identical rebuilds; Grafana build at most 5% over 9.9 s (benchmark report line 30).

## Sources

- `factory-core/lib/init.js`, `factory-core/lib/map/build.js`, `factory-core/lib/repo.js`
- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- `docs/decisions/0020-factory-core-impact-map.md`
- github-linguist/linguist: `lib/linguist/generated.rb`, `lib/linguist/lazy_blob.rb`, `lib/linguist/vendor.yml`, `LICENSE`
- https://github-redirect.dependabot.com/github-linguist/linguist/blob/master/docs/overrides.md
- golang/go: `src/cmd/go/alldocs.go`, `src/go/ast/ast.go`
- sourcegraph/zoekt: `index/file_category.go`, `index/builder.go`, `api.go`
- github/codeql: `javascript/extractor/src/com/semmle/js/extractor/AutoBuild.java`
- semgrep/semgrep: `src/targeting/default.semgrepignore`, `Semgrepignore.ml`
- https://nx.dev/reference/nxignore
