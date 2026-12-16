# Research: how factory-core can resolve imports through barrel files so one re-export hub does not tie everything together

- Question: How can factory-core follow `export … from` and `export *` re-exports to the file that defines each imported name, so a barrel file stops linking every importer to everything, without dropping any real dependent, and how do the ECMAScript spec, TypeScript, bundlers and change-detection tools resolve barrels?
- Slug: factory-core-gap-7-barrels
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 7 of 9, plan Wave 2); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, counted re-exports in a public clone of Actual with a grep script kept outside this repository, read TypeScript 6.0.3's compiled source, and read the documentation listed under Sources on 2026-12-15. Measurements and readings outside this repository are tagged `[inferred]`. Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. Seeding impact with Grafana's `packages/grafana-data/src/index.ts` gives 4,491 direct importers, 8,169 candidates and a 4.6 MB answer. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:60-60] `8,169 | 4.6 MB`
- F2. On Outline, the base-class siblings that matter rank like any other file sharing a common import. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:162-162] `are ranked like any other file sharing a common import`
- F3. Outline's full lists hold 538 to 709 files at about 2% precision. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:186-186] `It holds 538 to 709 files`
- F4. `export … from` is matched by the same pattern list as a plain import. [verified: factory-core/lib/map/extract.js:10-10] `from\s*(['"])([^'"]+)\1/g,`
- F5. Imported names are already parsed into an import table. [verified: factory-core/lib/map/extract.js:30-61] `map.set(local || orig, { spec, imported: orig });`
- F6. The import edge is added file to file, without the names. [verified: factory-core/lib/map/build.js:99-105] `add(p.file, target, 'imports', `
- F7. Every reached file is queued for the next hop up to the depth limit, so a barrel is a transit hub. [verified: factory-core/lib/impact.js:64-64] `if (hop < depth) queue.push(node);`
- F8. An importer's score is divided by `1 + log10(fan-in)`. [verified: factory-core/lib/impact.js:51-51] `const fan = (n) => 1 + Math.log10(Math.max(1, n));`
- F9. Every importer of a file gets the same weight `1 / fan(importers.length)`. [verified: factory-core/lib/impact.js:70-70] `1 / fan(importers.length)`
- F10. Scores are rounded to two decimals before sorting, and ties sort by path. [verified: factory-core/lib/impact.js:199-201] `Math.round(c.score * 100) / 100`
- F11. So every importer of Grafana's barrel scores 1/(1+log10 4491) × 0.6 = 0.129, and after rounding they tie exactly and sort alphabetically. [inferred: from F1,F8,F9,F10]
- F12. Actual has 521 re-exports (56 `export *`) and 1,048 namespace imports; `loot-core/src/types/models/index.ts` has 27 `export *` lines and 435 importers, and single-line imports of it name 1.1 symbols on average. [inferred: from the researcher's grep over a public clone of Actual]

### How others resolve barrels

- F13. ECMA-262 `ResolveExport(name, resolveSet)` returns null for a repeated (module, name) pair (a cycle); checks local, then indirect exports, with `* as ns` giving a namespace binding; never passes `default` through `export *`; and returns "ambiguous" for two different star results; test262 covers each case (instn-named-star-cycle, instn-iee-err-ambiguous, instn-iee-err-dflt-thru-star). [docs: https://spectranaut.github.io/proposal-export-ns-from @ 2026-12-15]
- F14. TypeScript applies the same rules (`extendExportSymbols` skips `default` and flags duplicate star names; `visitedSymbols` guards cycles; `export type *` is tracked apart), and its find-references splits `directImports` from `indirectUsers`, recursing through bare `export *` into the re-exporter's importers. [inferred: from the researcher's reading of TypeScript 6.0.3 `lib/typescript.js` lines 54481-54545 and 172614-172760]
- F15. Webpack's `sideEffects` flag skips a barrel whose re-exports are used while still analysing its dependencies. [docs: https://webpack.js.org/guides/tree-shaking/ @ 2026-12-15]
- F16. Rolldown's lazy barrel optimization resolves named exports first and star targets only when no named export matches; namespace imports, `import()` and `require()` defeat it; it warns above 5,000 re-exports; antd went from 2,986 to 250 modules. [docs: https://rolldown.rs/in-depth/lazy-barrel-optimization @ 2026-12-15]
- F17. Next.js `optimizePackageImports` follows nested barrels and `export *` down to the first file that is not a barrel. [docs: https://vercel.com/blog/how-we-optimized-package-imports-in-next-js @ 2026-12-15]
- F18. Storybook 10 records `importedNames` per edge and follows `export *` hops with oxc, so unrelated stories are not marked affected when one component in a large barrel changes. [docs: https://fastly.jsdelivr.net/npm/storybook@10.5.8/dist/oxc-parser/index.d.ts @ 10.5.8]
- F19. Knip counts `ns.x` as using `x` only, and passing, spreading, enumerating or re-exporting `ns` as using everything. [docs: https://knip.dev/guides/namespace-imports @ 2026-12-15]
- F20. Kythe counts a re-export site as a definition, aliased to the original. [docs: https://www.kythe.io/docs/schema/modules.html @ 2026-12-15]
- F21. dependency-cruiser and madge stay module-to-module. [docs: https://raw.githubusercontent.com/sverweij/dependency-cruiser/HEAD/doc/options-reference.md @ 2026-12-15]
- F22. Atlassian removed barrel files and unit tests per CI build fell from 1,600 to 200, because the affected-test set dropped. [docs: https://www.atlassian.com/blog/atlassian-engineering/faster-builds-when-removing-barrel-files @ 2026-12-15]
- F23. Biome's `noBarrelFile` rule allows type-only re-exports. [docs: https://biomejs.dev/es/linter/rules/no-barrel-file @ 2026-12-15]
- F24. Python re-exports are `import X as X`, `from Y import X as X`, or `*` with `__all__`, and `__all__` overrides the rest. [docs: https://typing.python.org/en/latest/spec/distributing.html @ 2026-12-15]
- F25. In Go the package is the barrel; gopls `typerefs` computes symbol-level reachability from syntax only, over-approximating on purpose, and gives dot imports edges to every candidate. [docs: https://go.googlesource.com/tools/+/3e491913401c266a6e709646ec9be5c67a47fe20/gopls/internal/cache/typerefs/doc.go @ 3e491913]
- F26. Parser options: oxc-parser 0.163.0 (MIT, 3.2 MB plus 2.9 MB native) gives a full import/export record; es-module-lexer 3.0.6 (MIT, 15 KiB) parses about 720 KiB per millisecond but gives no imported names for plain imports; @swc/core (Apache-2.0, native) gives an AST only. [inferred: from the researcher's `npm view` output on 2026-12-15]
- F27. es-module-lexer documents its speed and its record format. [docs: https://unpkg.com/es-module-lexer@3.0.5/README.md @ 3.0.5]
- F28. Mature tools resolve each imported name to its defining module by the spec algorithm, keep the barrel as a real but weak node, and fall back to linking everything only when a name cannot be resolved. [inferred: from F13,F14,F16,F17,F18,F19,F20]

## What I could not verify

- U1. Grafana's full-build baseline for the speed gate [unknown] Resolve by: timing v4 and the new build in the same run.
- U2. Whether co-change through barrels carries real signal [unknown] Resolve by: a replay ablation with weak-edge weight 0, 0.1 and 0.3.
- U3. How often the regex record disagrees with oxc (multi-line `export {}`, Vue and Svelte files, `export import`) [unknown] Resolve by: parity across the five benchmark repositories.
- U4. Whether type-only imports deserve less weight [unknown] Resolve by: replay recall split by `typeOnly`.
- U5. Python and Go precision of the resolver [unknown] Resolve by: rerunning these gates on NetBox and Grafana `pkg/` after gap 3 lands.

## Confidence

High for F1 to F10: the testers' reports and the v4 source in this repository. Medium-high for F13 and F15 to F25: the spec proposal, official documentation and upstream source. Medium for F12, F14 and F26: the researcher's own counts and readings outside this repository. Medium for F11 and F28: arithmetic and design conclusions from the findings above.

## Recommendation

Option B: a spec-exact `ResolveExport` with zero dependencies, keeping the barrel as a weak edge; oxc as an optional record source (option C); the TypeScript checker only as the evaluation oracle (option D). This is a Wave 2 step in `docs/plans/factory-core-plan.md`; it uses the gap 2 contract for names it cannot resolve.

### Options

| Option | Gain | Cost |
|---|---|---|
| A. Down-weight barrels, no hop through them | Fan-out falls | Leaf-to-real-user links stay lost; ties remain |
| **B. Spec-exact `ResolveExport`, zero dependencies; barrel kept as a weak edge** | Precise, every hop has a line, deterministic | Regex edge cases; needs a parity test |
| C. B, with oxc as an optional record source | Exact syntax | About 6 MB native, 0.x churn; must stay optional |
| D. TypeScript checker or SCIP at runtime | Compiler truth | Slow at 30k files, TS only, needs project config; used as the evaluation oracle only |

### Design

- **`lib/map/exports.js`** builds one record per parsed file from the stripped code: `{ local:[n], named:{exp:{spec,imported}}, stars:[spec], nsExports:{n:spec}, sideEffects:bool, typeOnly:{n:true}, cjs:bool }`. `importTable` keeps `{spec, names[], ns, typeOnly, line}` for every import. For `import * as ns`, the syntactic `ns.X` reads are collected; if `ns` escapes, the value is `'*'` (Knip's rule, F19).
- **`resolveExport(file, name, seen)`** follows ECMA-262 exactly (F13): local name, then named indirect, then `* as ns` (a namespace result); `default` gives null through stars; stars give one distinct answer, or `ambiguous` keeping all of them; a pair already in `seen` is a cycle. Memoized on `file\0name`; star export sets cached lazily, like TypeScript's `resolvedExports`. Budgets count steps, not time: depth 32 and 5,000 star targets; over budget falls back.
- **Edges in the one map.** `imports` edges point at the **defining** file and carry `{names, via:[chain], res:'exact'|'namespace'|'ambiguous'|'syntactic'}`. The importer-to-barrel edge stays, marked `weak:true, barrel:true`, with the same `at` line. `syntactic` is the fallback for skipped targets, `export =`, CommonJS re-exports, external `export *`, `import()`, unknown names and over-budget lookups: it links to the barrel **and** everything the barrel reaches, at tail weight, with the reason shown. An import whose name cannot be resolved is ranked lower but never dropped or reported as unaffected.
- **`impact.js`.** Exact edges drive reverse traversal, with fan-in counted per symbol. Weak barrel edges are offered at hop 1 but never queued for depth 2. Siblings ignore weak edges. A barrel seed gives a "re-export surface" tier; with `--diff`, the changed export lines become names and only those names' importers are strong. Sorting uses full-precision scores (rounded for display only, fixing F10), then `res` (exact first), then names shared, then path.
- **Optional `exports-oxc.js`**, used only if `oxc-parser` resolves from the target project; it emits the same record and has a parity test.
- **Python and Go** reuse the resolver once gap 3 parses them: `__init__.py` re-exports and `pkg.X` through the namespace rule; Go top-level `func/type/var/const` per file, so `alias.Ident` goes to the declaring file; dot imports and unknown names keep the package link.
- **Determinism and speed.** Sorted inputs and outputs, no wall-clock budgets, the existing single read. Cost is about imports × chain memo hits over Grafana's 55,627 links (benchmark report line 56).

### Proof gates

| Check | Projects / setup | Gate |
|---|---|---|
| Oracle parity (TypeScript as an evaluation devDependency, `getAliasedSymbol`) | Actual, Outline, Grafana TS | ≥ 99% agreement on `exact`; < 0.5% exact-but-wrong; fallback rate reported |
| Fan-out | Leaf seeds in `grafana-data/src/types/`, `loot-core/src/types/models/` | Median candidates down ≥ 70% vs v4; full set ⊇ v4's; ≥ 25 distinct scores in the top 50 |
| Replay | Actual, Outline | Top-20 pooled recall ≥ v4; median hit rank ≤ v4; full-list recall ≥ v4 − 0.01 |
| Determinism | Shuffled file list | Byte-identical map |
| Speed | Grafana | Build ≤ +15% time and ≤ +20% peak memory |

- **Planted faults (in a fork of Actual):** (1) add `plantedFn` to `types/models/rule.ts` and import it through `#types/models` in one deep file: that file is in the top 5 (today it ties with 434 others); (2) a duplicate star name gives `ambiguous` with both files; (3) a star cycle: the build terminates, no crash; (4) `send(ns)`: all definers linked; (5) `default` through `*`: unresolved. All five also become fixtures named after their test262 cases.

## Sources

- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`, `factory-core/eval/reports/2026-12-15-replay-v4.md`
- `factory-core/lib/map/extract.js`, `factory-core/lib/map/build.js`, `factory-core/lib/impact.js`
- TypeScript 6.0.3 `lib/typescript.js` (npm package)
- https://spectranaut.github.io/proposal-export-ns-from
- https://webpack.js.org/guides/tree-shaking/
- https://rolldown.rs/in-depth/lazy-barrel-optimization
- https://vercel.com/blog/how-we-optimized-package-imports-in-next-js
- https://fastly.jsdelivr.net/npm/storybook@10.5.8/dist/oxc-parser/index.d.ts
- https://knip.dev/guides/namespace-imports
- https://www.kythe.io/docs/schema/modules.html
- https://raw.githubusercontent.com/sverweij/dependency-cruiser/HEAD/doc/options-reference.md
- https://www.atlassian.com/blog/atlassian-engineering/faster-builds-when-removing-barrel-files
- https://biomejs.dev/es/linter/rules/no-barrel-file
- https://typing.python.org/en/latest/spec/distributing.html
- https://go.googlesource.com/tools/+/3e491913401c266a6e709646ec9be5c67a47fe20/gopls/internal/cache/typerefs/doc.go
- https://unpkg.com/es-module-lexer@3.0.5/README.md
