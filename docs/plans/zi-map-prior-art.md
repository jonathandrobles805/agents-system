# How established systems break down a project, and what /zi-map should copy

Researched on 2026-12-22. The sources are linked at the end.

## Two kinds of system

| kind | examples | what it produces | questions to a person |
|---|---|---|---|
| A. Map / graph | Aider repo map, CodeSee and GitKraken Codemaps, CodeViz, Nogic (VS Code), dependency-cruiser and Madge graphs | which file uses which, ranked by importance (Aider uses tree-sitter plus PageRank) | none: it is computed from imports |
| B. Labels / ownership | GitHub CODEOWNERS, Backstage catalog, Nx tags, deptrac and dependency-cruiser layers | who owns a part, or what kind of part it is (ui, util, data) | written by people once, a few lines, per folder or per project, never per file |

## Where /zi-map stands
- **It does both.** The graph part is `factory map build` and `rank train`. It is automatic, takes about 3 seconds and asks nothing. That part is already the same as kind A.
- **All the questions come from the label part (sections).** /zi-map guesses a label for each file, then asks the person to confirm. No established system does that.
- **Why /zi-map needs labels at all:** later steps send each change to a specialist (ui agent, data agent, security reviewer) and attach risk checks. Map-only tools don't need labels, because nothing is routed.

## What the label systems do, and what we copy
1. **Label units, not files.**
   - Nx puts tags on a project (`"tags": ["type:ui", "scope:shared"]` in package.json or project.json).
   - Backstage describes one component per catalog-info.yaml.
   - deptrac collects layers by directory.
   - **Copy:** the unit is a package or top folder. One decision per unit gives roughly 5-20 decisions, not 150.
2. **Folder lines with exceptions, where the later line wins.** CODEOWNERS puts one pattern per line, gives a folder to one owner, and lets a later, more specific line take precedence for a subfolder. **Copy:** a section is a short list of folder lines plus explicit exceptions, so it is readable by a person.
3. **Use what the repo already declares.** CODEOWNERS, Nx tags, Backstage files and workspace manifests already hold these decisions. **Copy:** read them first. A repo that has them needs almost no questions. Init already reads CODEOWNERS; Nx tags and catalog-info are not read yet.
4. **Rules are checks, not questions.** dependency-cruiser and Nx enforce "ui may not import data" as lint rules. **Copy:** risk tags such as migrations, auth and payments come from content rules (file kinds, imports), the way a linter works. The person is asked only when the rules conflict.

## What this changes in the plan
- M1 to M4 stay. They fix wrong labels: overlaps, multi-framework units, migration detection, child folders.
- M5 becomes **unit-first labelling**. Init proposes one section per unit (a workspace package, or a top folder for a single package), using the M2 import weighting. Inside a unit, an exception is raised only for a whole subfolder with strong evidence, such as migrations or server-only code. Single-file exceptions are listed as data and are not asked about.
- M6 stays: no risk tags from words in generated file names.
- M7 becomes **read existing declarations, then cap**: read Nx tags and Backstage component files if present, then show the person at most 20 unit-level decisions.
- The outcome test is unchanged. It already measures the result: 20 or fewer questions on 3 real repos, migrations filed as data, and no crash.

## Sources
- Aider repo map: https://aider.chat/2023/10/22/repomap.html
- Nx tags and module boundaries: https://nx.dev/docs/features/enforce-module-boundaries
- GitHub CODEOWNERS: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners
- Backstage descriptor format: https://backstage.io/docs/next/features/software-catalog/descriptor-format
- deptrac concepts: https://github.com/qossmic/deptrac/blob/2.0.x/docs/concepts.md
- dependency-cruiser: https://github.com/sverweij/dependency-cruiser
- CodeSee codebase maps: https://codesee.io/codebase-maps

## Code comparison with the specialist repos (2026-12-22)
We read the source of aider (repomap.py), dependency-cruiser (extract), nx (project-graph), github-linguist (generated.rb, vendor.yml) and hmarr/codeowners. Each gap below was reproduced in /tmp unless it is marked as read only. The full report is in /home/claude/rootcause/prior-art-code.md.

| part | gap | fix, about how many lines | goes into |
|---|---|---|---|
| Risk tags (init.js:44) | A file marked `@generated` or "DO NOT EDIT" is still tagged auth. Linguist skips such files. | skip generated files, 5 | M6 |
| Migrations (init.js:37) | `password-migration.ts` loses its other risk tags, and `db/migrate/..sessions.rb` is tagged auth | match migration folders, not words in file names, 3 | M3 |
| Sections (ladder.js:60) | `apps/web/migrations/*.sql` stays in ui | let `.sql` folders claim data, 3 | M3 |
| CODEOWNERS (evidence.js:610) | `**/migrations/ @dba` is ignored | match wildcard folder lines, 4 | M3 |
| Questions (zi-map SKILL.md:17) | questions split down to single files (read only) | one question per item, 1 | M8 |
| Workspaces (classify.js:98) | flow-style or commented pnpm lists find no packages | use the existing YAML parser, 3 | M7 |
| Imports (packages.js:300) | a package's `main` field is ignored | 2 | M7 |
| Nx tags (evidence.js:167) | not read (read only) | 5 | M7 |

Verdict: the architecture holds. No new files and no parser swap are needed. CODEOWNERS precedence, path resolution and hub damping already match the specialists. The gaps add up to about 26 lines across existing files.
