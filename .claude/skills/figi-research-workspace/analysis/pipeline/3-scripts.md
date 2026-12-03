# 3. Scripts and data: what the kit pipeline still has for research

Repo: /Users/jonathanrobles/Documents/agents-system-skill-test (HEAD 271bfa4). Commit 7367377 deleted the research stage
files. Deleted files are cited as path:line@7367377^.

## What research_width does

Exactly nothing in code. It is a boolean inside `size_gated` in four workflow tables:

- kit/workflows/feature.json:30-33 `"size_gated": { "research_width": true, "critic": true }`
- kit/workflows/architecture.json:25-27 `"size_gated": { "research_width": true }`
- kit/workflows/investigation.json:15-17 `"size_gated": { "research_width": true }`
- kit/workflows/refactor.json:27-29 (same shape, present)

Checks made:

- `grep size_gated kit/scripts/*.js`: no hit. `grep critic`: only `ci_audit.js` LEVELS ("critical"). No script reads `size_gated`, `research_width` or `critic`.
- `grep -rn research_width kit docs .claude`: only the four JSON files.
- `grep -rn "width" kit/scripts kit/skills kit/agents`: no reader of a research width.
- Git history: `git log -S research_width --all` gives b158eed and 9dce647 (both "Step 7: workflow table"). It was never read by a script at 7367377^ either; `git grep ... 7367377^ -- kit docs` shows only the same JSON files plus prose.
- The only meaning is prose. kit/templates/goal.md:12-15 (at 7367377^ too): "Size changes research width and whether the critic runs; it never removes a stage risk adds." The same sentence is in kit/skills/zi-fix/SKILL.md:27 and zi-incident/SKILL.md:27, and in docs/KIT-SPEC.md:554@7367377^ ("Size sets research width (§3.2 of the operating model)"). Nothing says how wide, and the section §3.2 it points to is not in the current repo. Its "research width" was an instruction to a model, not a value a script enforced.

Conclusion: research_width is an unread flag. Size does not change how many research questions or sources run.

## Current state of each file asked for

### kit/scripts/lane.js (current)

- Header usage, lines 8-22: `lane.js unknowns <draft spec>` (line 8, exit 0 none / 3 resolve / 2 research insufficient); `lane.js index lookup|add` (lines 11, 24-25); `lane.js template <goal|spec|research|review|lesson>` (line 22).
- `unknowns()` lines 1823-1862. `MAX_UNKNOWNS = 3` (1825). Counts `[unknown]` tags (K.TAG_UNKNOWN) plus open-question bullets (1831-1849). Decision at 1851: `count === 0 ? 'none' : count > MAX_UNKNOWNS ? 'research' : 'resolve'`. Message at 1858: "research insufficient; stop planning and run /zi-research". Enforced by script. The "one researcher per item" is text only (1857). The CLI exit mapping is at 2728: `{ none: 0, resolve: 3, research: 2, missing: 1 }`. The `/zi-research` target no longer exists.
- `STAGES` (1865): `['start','research','plan','approve','lane','test','build','review','wait-merge','retro','done']`.
- `NOT_BUILT_STAGES = ['inspect', 'report', 'verify-ui']` (1895). `research` is NOT in this list, so the script treats it as built.
- `notBuilt()` (1897-1910): refuses a work type when an agent named in the profile is not a file in kit/agents (line 1906-1908: `K.isFile(path.join(kitDir(), 'agents', `${a}.md`))`). kit/agents has no `researcher.md` (kit/agents has debugger, implementer, planner, retro, reviewer, spec-critic, tester). Enforced by script.
- `nextStepFeature()` (2170-2201). Stage order by facts, not by a planner:
  - line 2176: `const research = indexRows(root).filter((r) => r.status === 'current' && (...))`
  - line 2200: `if (research.length) return { slug, stage: 'plan', reason: `${research.length} research file(s) indexed; no spec` };`
  - line 2201: `return { slug, stage: 'research', reason: 'no research indexed for this feature' };`
  So "research" is entered only when no current index row matches the slug. Nothing in this stage runs research; the reason string is all it says.
- `indexRows()` 2280-2296 reads docs/research/INDEX.md, 7 columns: question, slug, keywords, files, commit, date, status.
- `staleSources()` 2318-2346. Lists [docs] URLs in docs/research/<slug>.md whose saved copy in docs/research/.sources/ is missing or older than `K.SOURCE_FRESH_DAYS` (30). Reads `K.SOURCE_STORE`. Enforced by script. Written by a fetch.js that no longer exists.
- `indexLookup()` 2349-2391. Scores word overlap (`words()` at 2295, STOP_WORDS at 2293). Threshold 0.5 (lines 2371 and 2382). Returns `new` / `reuse` / `reverify`. `reverify` comes from `filesChangedSince()` (cited files changed since the row's commit) or `staleSources()`. Enforced by script.
- `indexAdd()` 2393-2405. Appends a row with status `current` and marks earlier rows with the same slug `superseded`. Creates INDEX.md from kit/templates/index.md when missing. Enforced by script.
- `templateText()` 2242-2257. `TEMPLATE_NAMES = ['goal','spec','research','review','lesson']` (2241). Fills `{{slug}}`, `{{date}}`, `{{commit}}` only on header lines (`- Key:` form, and `## {{date}} ` lesson heading), never `by:` lines. Reads kit/templates/<name>.md.
- `TEMPLATE_NAMES` has no entry for `index`, though `indexAdd` reads kit/templates/index.md directly.

### kit/scripts/kitlib.js (current)

- `TAG_VERIFIED_LINES` line 21: `/\[verified:\s*([^\]\s:]+):(\d+)(?:-(\d+))?\]/`
- `TAG_VERIFIED_CMD` line 22: `/\[verified:\s*cmd\]/`
- `TAG_DOCS` line 23: `/\[docs:\s*(\S+)\s*@\s*([^\]]+)\]/`
- `SOURCE_FRESH_DAYS = 30` line 29 (comment line 28: "A guess; to be measured by the quality eval.")
- `SOURCE_STORE = 'docs/research/.sources'` line 30. Comment line 25 says it is "written by kit/skills/zi-research/scripts/fetch.js". That file is deleted (7367377 removed kit/skills/zi-research/scripts/fetch.js).
- `normalizeSourceUrl()` 33-40, `sourceFileName()` 41-42 (sha256 first 16 hex + .txt).
- `TAG_INFERRED` line 43: `/\[inferred:\s*from\s+([^\]]+)\]/`
- `TAG_UNKNOWN` line 44: `/\[unknown\]/`
- `ANY_TAG` line 45.

### kit/scripts/validate_docs.js (current)

- Required sections, line 19-27: `research: ["findings", "what i could not verify", "confidence", "recommendation", "sources"]`. Header fields `RESEARCH_HEADER = ["question","slug","date","commit"]` line 28.
- `TEMPLATE_OF` line 86 maps research to the research template.
- `research(p, lines)` 587-600: placeholder check, header check, required sections, `checkTaggedBullets` with tags verified/docs/inferred on Findings, `checkDocsQuotes`, `checkCmdBlocks`, then "what i could not verify" bullets (must be tagged [unknown]). Enforced by script.
- `checkDocsQuotes` 515-560 (approx.). Each [docs] finding needs a backticked quote of at least QUOTE_MIN_CHARS (40, line 314) and QUOTE_MIN_WORDS (6, line 315), and a saved source in `.sources/` whose hash matches. Messages at 530 and 546 name `${CLAUDE_SKILL_DIR}/scripts/fetch.js`, which is gone. The research checks still run as written. They would fail on any [docs] claim, because the saved-source store has no writer left.
- `GRANDFATHERED_RESEARCH` lines 321-325 lists three files: docs/research/claude-code-features.md, claude-code-hook-attribution-probe.md, claude-code-skill-probe.md. 7367377 deleted all three (plus docs/research/*). The exemption is now for files that do not exist.
- Line 359 and 362-363: path rules for research docs (`.sources/` skipped; files under `/docs/research/` typed as research, INDEX.md excluded).

### kit/workflows/*.json (current)

Stages and agents as checked by a small node script:

| work_type | stages not built | agents named but missing in kit/agents |
|---|---|---|
| architecture | - | researcher |
| docs | inspect | researcher |
| feature | - | researcher |
| fix | - | - |
| incident | - | - |
| investigation | report | researcher |
| migration | - | researcher |
| refactor | - | researcher |
| security | - | researcher |
| skill-development | - | researcher, skill-smith |
| ui | inspect, verify-ui | researcher |

So every profile that has a research stage names an agent that does not exist. `notBuilt()` (lane.js 1897-1910) makes those work types refuse with "it names 'researcher', which is not in kit/agents". Only fix and incident are runnable, and they use the repro path (`nextStepRepro`, 2136).

Also: kit/workflows/feature.json:17-24 `agents.research: "researcher"`; architecture.json:15-20; investigation.json:10-13 (`research: researcher`, `report: planner`); refactor, migration, security, skill-development likewise.

### kit/templates/research.md, spec.md, goal.md, index.md (current)

- research.md: header `- Question/Slug/Date/Commit/Requested by` (lines 3-7). Sections Findings (9-18, tags verified/docs/inferred, hedge words banned), What I could not verify (20-24, `[unknown] Resolve by:`), Confidence (26-28), Recommendation (30-32), Sources (34-36). Comments in the template (lines 11-16, 22) are the only rules for the model. The template is what validate_docs enforces.
- spec.md: one research line, line 6 `- Research: {{comma-separated research slugs}}`. Only that link is in the spec; nothing else about research.
- goal.md: size rule and research width prose at lines 12-15 (see above). The `Size:` field line 9. `Work type:` line 7 lists feature|fix|ui|refactor|docs|investigation|security|architecture|migration|incident, which excludes skill-development and includes the two stages not built.
- index.md: header comment line 3: "Maintained by /zi-research." The skill is gone; the file is maintained by `lane.js index add` (indexAdd, lane.js 2393-2405). Table header line 5 matches `indexRows` (7 columns).

## Stale references to deleted pieces

- kit/scripts/lane.js:1829 and 1858: "back to /zi-research" / "run /zi-research". No such skill now (kit/skills has zi-* list without zi-research).
- kit/scripts/lane.js:2320 comment: "written before fetch.js existed".
- kit/scripts/validate_docs.js:318-320, 359, 510, 530, 546: fetch.js, `${CLAUDE_SKILL_DIR}/scripts/fetch.js`, and GRANDFATHERED_RESEARCH names.
- kit/scripts/kitlib.js:25: "written by kit/skills/zi-research/scripts/fetch.js".
- kit/templates/index.md:3: "Maintained by /zi-research."
- kit/scripts/lane.js:2238 comment: `Bash(kit lane template *)` rule. Not checked further.

## Verdict on this slice (for the six-stage question)

- Scripts that enforce something research-related still exist: the `[unknown]` budget (`unknowns`), the index lookup/reuse/reverify/superseded logic (`indexLookup`, `indexAdd`, `staleSources`), the research-file validator (`validate_docs` research()), the template filler.
- Nothing in these scripts runs research, plans questions, fans out, ranks sources, or goes deeper. The research agent is missing, so the workflows that need it refuse to run.
- research_width is an unread flag (see above).

## Files read

- /Users/jonathanrobles/Documents/agents-system-skill-test/.claude/skills/figi-research-workspace/analysis/pipeline/BRIEF.txt
- kit/scripts/lane.js (grep, plus lines 8-75, 1823-1870, 1871-1932, 2170-2260, 2278-2410)
- kit/scripts/kitlib.js (lines 15-50 and grep)
- kit/scripts/validate_docs.js (lines 15-30, 315-330, 505-550, 580-600 and grep)
- kit/workflows/feature.json, investigation.json, architecture.json (full, or lines 1-30); other workflows by grep and a node check of stages and agents
- kit/templates/research.md, index.md, goal.md (full), spec.md (grep)
- git: `git show --stat 7367377`, `git log -S research_width --all`, `git grep` of research_width and width at 7367377^

## Searches run

- `grep -n -i -E "research|unknowns|index|staleSources|nextStep|template|research_width" kit/scripts/lane.js`
- `grep -n -E "TAG_|SOURCE_" kit/scripts/kitlib.js`
- `grep -n -i research kit/scripts/validate_docs.js`
- `grep -rn -i research kit/workflows/`
- `grep -rn "research_width" kit docs .claude`
- `grep -rn "width" kit/scripts kit/skills kit/agents`
- `grep -rn "size_gated\|critic" kit/scripts/*.js`
- `git log -S research_width --all`; `git grep -n "research_width|research width" 7367377^ -- kit docs`
- `ls kit/agents kit/skills kit/scripts kit/templates kit/workflows`
- node check of workflow stages and agent files (read-only)
