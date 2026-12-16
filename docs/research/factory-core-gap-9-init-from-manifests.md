# Research: how `factory init` can place folders from the repository's own declarations instead of keyword guesses

- Question: How can `factory init` place folders into sections from workspace manifests, catalogs, architecture files and CODEOWNERS before falling back to folder keywords, so that setup needs few manual edits and never misplaces docs into code sections, and how do Nx, workspace tools, generators and catalogs declare units?
- Slug: factory-core-gap-9-init-from-manifests
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 9 of 9, plan Wave 2); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, the testers' section-assignment script (kept outside this repository), raw HEAD files of public repositories fetched on 2026-12-15, and the documentation listed under Sources. Readings outside this repository are tagged `[inferred]`. Line citations were re-checked against the copies in this repository and corrected where the researcher's report pointed at a neighbouring line.

## Findings

### The gap

- F1. On every benchmark project a person had to place folders before `factory sections` passed: 16, 23, 86, 95 and 376 decisions, with 323 to 7,088 unplaced files. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:27-28] `376 / 7,088`
- F2. On Outline, init left 80 entries for a person to place, including nearly all of `app/` and `shared/`. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:97-101] `80 folder or file entries`
- F3. The tester's edits kept Outline's `app/models` out of ui, in the section init had given it. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:103-103] `which stay in their sections`
- F3a. Those are client MobX models left in data: a wrong placement the benchmark metric does not count. [inferred: from F3 and Outline's public layout]
- F4. The testers moved doc-like folders (`contributors`, `changeLogs`, `audits`, `translations`, `contribute`) and Grafana's `*.md` files to knowledge by hand. [inferred: from the researcher's reading of the testers' assignment script, which is not in this repository]
- F5. Doc-name folder variants are recognised by one name pattern. [verified: factory-core/lib/init.js:116-116] `const KNOWLEDGE_NAME =`
- F6. That pattern counts only where no section is decided above the folder. [verified: factory-core/lib/init.js:126-126] `if (inherited === null && KNOWLEDGE_NAME.test(name)) return 'knowledge';`
- F7. Markdown files go to knowledge only through a root-file rule, so below the root a README inherits its folder's code section. [verified: factory-core/lib/init.js:208-217] `const ROOT_FILE_RULES = [`
- F8. A package whose name says nothing falls back to "mostly frontend files means ui", so a Docusaurus site lands in ui. [verified: factory-core/lib/init.js:169-175] `if (node && looksFrontend(node)) return 'ui';`
- F9. Only JS workspace manifests are read: `package.json` workspaces, `pnpm-workspace.yaml` and `lerna.json`. [verified: factory-core/lib/init.js:186-207] `lerna.json, or (when none is declared) packages/* and apps/*`
- F10. The benchmark metric counts manual decisions, not wrong placements. [inferred: from F1,F3]

### How others declare units

- F11. Nx `createNodes` globs files and returns projects keyed by root; plugins run in order, the explicit `project.json`/`package.json` plugins run last and overwrite what was inferred, and the same name at two roots is an error, not a merge. [docs: https://nx.dev/docs/extending-nx/project-graph-plugins.md @ 2026-12-15]
- F12. Turborepo builds on pnpm/npm/yarn workspaces; each package needs a `package.json`, and a package takes in all its child directories (no nesting). [docs: https://turborepo.dev/docs/crafting-your-repository/structuring-a-repository @ 2026-12-15]
- F13. Cargo workspaces use `members`/`exclude` globs, and path dependencies inside the workspace become members. [docs: https://doc.rust-lang.org/cargo/reference/workspaces.html @ 2026-12-15]
- F14. uv workspaces use `members`/`exclude` globs, and each member must have a `pyproject.toml`. [docs: https://docs.astral.sh/uv/concepts/projects/workspaces @ 2026-12-15]
- F15. Each `go.work` `use` entry names a folder with a `go.mod`. [docs: https://go.dev/blog/get-familiar-with-workspaces @ 2026-12-15]
- F16. Gradle declares subprojects with `include(...)` in settings scripts, which are Kotlin or Groovy code. [docs: https://docs.gradle.org/userguide/multi_project_builds.html @ 2026-12-15]
- F17. Gazelle directives apply to the folder and every folder below it, `# keep` protects hand edits, and `-mode diff` only prints. [docs: https://pigweed.googlesource.com/third_party/github/bazel-contrib/bazel-gazelle/+show/HEAD/gazelle-reference.md @ 2026-12-15]
- F18. Pants `tailor --check` writes nothing and exits 1 if it would change something. [docs: https://www.pantsbuild.org/dev/reference/goals/tailor @ 2026-12-15]
- F19. GitHub reads CODEOWNERS from the first of `.github/`, the root and `docs/`; the last match wins; there is no `!` negation and no `[ ]` ranges. [docs: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners @ 2026-12-15]
- F20. Grafana's CODEOWNERS has 1,351 rules and 47 teams, and the team names tell the layer (`/docs/` belongs to `grafana/docs-tooling`); Mercur's has a single catch-all rule for one maintainer. [inferred: from the researcher's raw fetch of both `.github/CODEOWNERS` files on 2026-12-15]
- F21. Backstage components have a required `spec.type` (`service`, `website`, `library`) plus `owner`, `system` and `subcomponentOf`. [docs: https://backstage.io/docs/features/software-catalog/descriptor-format @ 2026-12-15]
- F22. Structurizr's `!docs` and `!adrs` name documentation folders. [docs: https://docs.structurizr.com/dsl/language @ 2026-12-15]
- F23. ArchUnit's `layer("X").definedBy("..pkg..")` names layers. [docs: https://javadoc.io/static/com.tngtech.archunit/archunit/1.2.1/com/tngtech/archunit/library/Architectures.html @ 1.2.1]
- F24. dependency-cruiser rules name layers through `from`/`to` paths. [docs: https://raw.githubusercontent.com/sverweij/dependency-cruiser/HEAD/doc/rules-reference.md @ 2026-12-15]
- F25. Linguist classifies documentation by path at any depth (for example `(^|/)[Dd]ocumentation/`, `(^|/)README(\.|$)`, `CHANGELOG`, `CONTRIBUTING`, `^[Ee]xamples/`), and `.gitattributes` can override any path. [docs: https://raw.githubusercontent.com/github-linguist/linguist/main/lib/linguist/documentation.yml @ 2026-12-15]
- F26. Grafana and NetBox already mark generated files in `.gitattributes`. [inferred: from the researcher's raw fetch on 2026-12-15]
- F27. Truth files alone are not enough: Grafana has `go.work` (43 modules), `pnpm-workspace.yaml` and CODEOWNERS; NetBox has only `pyproject.toml`; Rabby, Outline and scaffold-eth-2 have only `package.json`. [inferred: from the researcher's raw HEAD probes on 2026-12-15]
- F28. Placement has to climb an evidence ladder (declared units and kinds first, owners and content next, keywords last and only as proposals), keep hand edits, and offer a check mode. [inferred: from F11,F12,F17,F18,F19,F21,F25,F27]

## What I could not verify

- U1. Whether CODEOWNERS team names are reliable layer hints [unknown] Resolve by: measuring hint precision on Grafana and Backstage; drop the tier below 90%.
- U2. How common catalog, Structurizr, dependency-cruiser and ArchUnit files are [unknown] Resolve by: probing the top 100 active repositories per language.
- U3. Whether the docs-type mapping works through Backstage's `backstage.io/techdocs-ref` [unknown] Resolve by: reading the TechDocs documentation.
- U4. What share of Gradle builds use dynamic settings [unknown] Resolve by: counting settings files with loops or file walks in the held-out set.
- U5. Whether two labelers agree on at least 90% of files [unknown] Resolve by: the golden-set agreement study, run first.
- U6. Whether layer sections fit domain-shaped repositories (Grafana `apps/*`) [unknown] Resolve by: a trial of option C as `children` after option B ships.

## Confidence

High for F1 to F3 and F5 to F9: the testers' reports and the v4 source in this repository. Medium-high for F11 to F19 and F21 to F25: official documentation. Medium for F4, F20, F26 and F27: the researcher's reading of files outside this repository. Medium for F3a, F10 and F28: conclusions drawn from the findings above.

## Recommendation

Option B, an evidence ladder; option D (running `nx`, `gradle` or `bazel query`) as an optional cross-check; option C later as `children`. This is a Wave 2 step in `docs/plans/factory-core-plan.md`; it reuses gap 4's workspace-member detection and reports unreadable manifests as `unread`, in line with gap 2.

### Options

| Option | Pros | Cons |
|---|---|---|
| A. More keywords | Cheap | Fragile; keywords are the cause of the gap |
| **B. Evidence ladder: manifests, then declared architecture, then owners, then content and imports, then keywords as "proposed"** | Deterministic, explainable, no setup | About 12 small parsers; layer-from-manifest is still a heuristic |
| C. Sections per team or system | Matches the organization | Breaks the 8 layer agents; Grafana would get 47 sections |
| D. Run `nx`, `gradle` or `bazel query` | Exact | Needs each toolchain installed; slow; not hermetic |

### Design

- **Modules** in `lib/init/`:
  - `units.js`: manifest readers, each returning `{root, kind, name, deps, source}`: npm/yarn/pnpm/lerna, Nx `project.json`, Cargo, `go.work`/`go.mod`, `pyproject.toml` plus uv members, Maven `<module>`, Gradle literal `include("...")`. Bazel and Pants `BUILD` files mark unit boundaries only. A dynamic Gradle settings file, or any file a reader cannot parse, is listed as `unread` with a reason, never guessed.
  - `declared.js`: Backstage `spec.type` (`website` to ui, `service` to backend, docs type to knowledge), Structurizr `!docs`/`!adrs` to knowledge, dependency-cruiser and ArchUnit layers whose names match a section id.
  - `owners.js`: CODEOWNERS, last match wins, unsupported syntax reported. Owner tokens (`docs`, `frontend`, `backend`, `platform`, `sre`, `security`, `qa`) become hints; a path whose team's other paths are at least 80% in one section is proposed for that section.
  - `kinds.js`: Linguist-style detection of docs, tests, generated and vendored files at any depth, honouring `.gitattributes` `linguist-*`.
  - `ladder.js`: merges the claims.
- **Precedence**, highest first: 0 existing `sections.json`; 1 catalog and architecture files; 2 manifests, including kind-from-manifest (React/Next to ui, Django/Express/Medusa to backend, Docusaurus/MkDocs/Sphinx to knowledge, Prisma to data); 3 CODEOWNERS; 4 file-kind majority and import neighbours (a light `extract.js` pass); 5 folder keywords. Tiers 0 to 2 are written as `confirmed`, tiers 3 to 5 as `proposed`. A higher tier wins, and every conflict between tiers goes on the review list. A unit takes in everything inside it, so folders inside a package are never left unplaced.
- **Docs never in code sections.** Knowledge owns the `kinds.js` doc patterns at any depth, and every code section excludes them, reusing the mechanism init already applies to test files (`factory-core/lib/init.js` lines 315-320). Exceptions need evidence and are listed: `.mdx` in a UI unit's routes, agent prompts under `.claude/`.
- **Data.** `sections.json` is unchanged, so validation stays strict (`factory-core/lib/sections.js` lines 29-37). A new sorted sidecar, `factory/init-provenance.json`, holds `{pattern, section, status: confirmed|proposed|unplaced, tier, evidence:[{file,line}], files}`. `factory sections` warns while `proposed` entries remain. `init --check` prints a diff and exits 1. Re-running init keeps hand edits, like Gazelle's `# keep`.
- **Review list.** init ends with at most 20 lines, sorted by file count, each with proposal and evidence, for example `public/app/features/alerting (612 files) → ui, proposed: CODEOWNERS grafana/alerting-frontend`. Overflow rolls up to parent folders.
- **Dependencies.** None. The YAML and TOML readers are restricted subsets, and input outside the subset is reported `unread`. `glob.js` is reused. `smol-toml` and `yaml` (BSD-3 and ISC, maintained) are the fallback if the subsets prove brittle.
- **Scale.** Manifests are found from the file list already loaded, each read once; the import pass reuses `extract.js`. Expected at most 3 s on Grafana (map build 9.9 s, benchmark report line 30).
- **Fail safe.** No evidence means `unplaced`, never folded into a code section. No docs file goes into a code section without a listed exception.

### Proof gates

- **Projects.** The v4 set: Rabby, scaffold-eth-2, Mercur, NetBox, Grafana, Outline. Held out, with truth files: backstage/backstage (catalog, CODEOWNERS, yarn), rust-lang/rust-analyzer (Cargo), pydantic/pydantic-ai (uv), keycloak/keycloak (Maven), spring-projects/spring-boot (Gradle).
- **Golden set.** Two labelers write `sections.json` independently (seeded from the testers' assignments); only agreed files are scored.
- **Metric.** Manual edits = pattern additions + removals + moves needed to reach the golden set. Misplaced files are counted separately.
- **Gates.**
  1. Review list at most 20 lines on every project.
  2. Grafana at most 40 edits (down from 376); Outline at most 10 (down from 80).
  3. Median drop of at least 70%, and no project worse.
  4. At most 1% of `confirmed` placements misplaced; `proposed` accuracy reported per tier.
  5. 0 docs files in code sections outside the listed exceptions.
  6. Byte-identical across runs and shuffled file order.
  7. The acceptance projects' leftovers stay at or below the documented 1 file / 2 folders (acceptance report line 73).
- **Planted faults**, each giving the stated result: (1) `packages/foo/docs/guide.md`, a Docusaurus `apps/website` and `packages/bar/README.md` go to knowledge; (2) a workspace package renamed to a meaningless word keeps its section; (3) a `!` line in CODEOWNERS is reported; (4) a dynamic `settings.gradle.kts` makes its units `unread`; (5) a Cargo `exclude` member is not a unit; (6) a catalog `website` in a folder named `server` goes to ui, with the conflict listed; (7) a top-level folder with no evidence stays unplaced.

## Sources

- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`, `factory-core/eval/reports/2026-12-15-replay-v4.md`, `factory-core/eval/reports/2026-12-15-acceptance-v4.md`
- `factory-core/lib/init.js`, `factory-core/lib/sections.js`
- https://nx.dev/docs/extending-nx/project-graph-plugins.md
- https://turborepo.dev/docs/crafting-your-repository/structuring-a-repository
- https://doc.rust-lang.org/cargo/reference/workspaces.html
- https://docs.astral.sh/uv/concepts/projects/workspaces
- https://go.dev/blog/get-familiar-with-workspaces
- https://docs.gradle.org/userguide/multi_project_builds.html
- https://pigweed.googlesource.com/third_party/github/bazel-contrib/bazel-gazelle/+show/HEAD/gazelle-reference.md
- https://www.pantsbuild.org/dev/reference/goals/tailor
- https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners
- https://backstage.io/docs/features/software-catalog/descriptor-format
- https://docs.structurizr.com/dsl/language
- https://javadoc.io/static/com.tngtech.archunit/archunit/1.2.1/com/tngtech/archunit/library/Architectures.html
- https://raw.githubusercontent.com/sverweij/dependency-cruiser/HEAD/doc/rules-reference.md
- https://raw.githubusercontent.com/github-linguist/linguist/main/lib/linguist/documentation.yml
