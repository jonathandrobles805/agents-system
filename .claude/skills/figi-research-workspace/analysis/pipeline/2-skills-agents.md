# Pipeline skills and agents: research stages (slice 2)

Repo HEAD 271bfa4, branch lab/skill-test. Current files cited as path:line. Deleted files cited as path:line@7367377^.

## Summary

The research stage was deleted in 7367377 (`kit/skills/zi-research/SKILL.md`, `kit/agents/researcher.md`, `kit/skills/zi-research/scripts/fetch.js`). The current pipeline still names them in five live places, so the research stage now dangles. The only pieces that still work are the spec unknown-count gate (`kit lane unknowns`) and the next-step decision that routes a lane to `research`.

## Verdict per stage (current kit, with the deleted skill noted)

- **S1 SCAN: PARTLY.** `planner` reads ROADMAP, the research INDEX, ARCHITECTURE, DESIGN, LESSONS and other specs (`kit/agents/planner.md:25-28`). No web or index search runs in any current skill. The web scan (`WebSearch`, top 5) and index lookup lived in the deleted zi-research (`@7367377^` `kit/skills/zi-research/SKILL.md:54-59`, `:63-66`). The script `kit lane index lookup` still exists (`kit/scripts/lane.js:24`, `:2561-2562`), but no current skill calls it (grep: no `index lookup` in `kit/skills` or `kit/agents`).
- **S2 PLAN: PARTLY.** Questions come only from the planner's spec draft: `[unknown]` items with `Resolve by:` and an Open questions section (`kit/agents/planner.md:41-42`). Turning a goal into sub-questions was done by zi-research (`@7367377^` `zi-research:54-61`, 2-4 questions, cap 4). That is gone.
- **S3 GATHER (parallel, no duplicate fetch): NOT FOUND.** The only spawn instruction is `kit/skills/zi-plan/SKILL.md:27`: "For each item spawn a `researcher`...". It does not say parallel, and it has no dedupe. Its target, `researcher`, is not in `kit/agents/` (the list is debugger, implementer, planner, retro, reviewer, spec-critic, tester). Parallel spawn and dedupe were in `@7367377^` `zi-research:79-80` and `:63-67`.
- **S4 RANK/FILTER: PARTLY.** Only a count filter is live: `MAX_UNKNOWNS = 3` (`kit/scripts/lane.js:1825`), decision at `kit/scripts/lane.js:1851`. Source ranking and text cutting were in the deleted zi-research (`@7367377^` `zi-research:57`, `:60`, `:93`) and fetch.js (quote-only-from-saved-file rule, `@7367377^` `zi-research:88-92`).
- **S5 DEEPER: PARTLY.** The loop exists: `kit/skills/zi-plan/SKILL.md:27` says "Then re-run the planner with the answers and run this step again." That loop has no round cap. The only stop is the script's exit 2 when the count exceeds 3 (`kit/scripts/lane.js:1851`, exit map at `kit/scripts/lane.js:2721-2729`). Compare the critique loop, which has "Up to two rounds" (`kit/skills/zi-plan/SKILL.md:31`). Also `kit/skills/zi-run/SKILL.md:26`: "An agent returns and next-step shows the same stage: spawn it once more; still the same, stop."
- **S6 WRITE/SYNTHESIZE: PARTLY.** The planner merges research into the spec (`kit/agents/planner.md:26`, `:30-31`, template fields `:32-39`). spec-critic reads the research a spec cites (`kit/agents/spec-critic.md:14`). Writing INDEX rows was zi-research's step 5 (`@7367377^` `zi-research:124-130`). It is now only a script command (`kit/scripts/lane.js:2561-2562`), with no current caller.

## Research requests (every place research is asked for)

1. `kit/skills/zi-run/SKILL.md:42` (table): `research` → "researcher, through `/zi-research`". Dangling: skill deleted.
2. `kit/skills/zi-run/SKILL.md:65-68`: the `research` step runs `/zi-research <slug>`. Its Next must be `stopped:` or `fix Failed first:`. Dangling.
3. `kit/skills/zi-run/SKILL.md:76`: non-fix/incident plans run `/zi-plan` steps 2-4, which includes step 2b (researcher spawns).
4. `kit/skills/zi-run/SKILL.md:71-75`: fix and incident plans spawn `planner` only, with no unknown check and no researcher path. A planner exit 3 (`kit/agents/planner.md:44`) therefore has no handler in this branch.
5. `kit/skills/zi-plan/SKILL.md:17`: precondition. No research in INDEX → "stop and tell the human to run `/zi-research $slug` first". Dangling.
6. `kit/skills/zi-plan/SKILL.md:26`: exit 2 (more than 3 unknowns) → "`/zi-research $slug` must run again". Dangling.
7. `kit/skills/zi-plan/SKILL.md:27`: exit 3 (1-3 unknowns) → spawn a `researcher` per item with its `Resolve by`. Target agent deleted.
8. `kit/agents/planner.md:44-45`: exit 3 → "The plan stage spawns one researcher per item"; exit 2 → "research insufficient". The subagent cannot spawn, so the controller must act; the text matches zi-plan step 2b.
9. `kit/scripts/lane.js:1858`: message for decision `research`: "run /zi-research". Dangling.
10. `kit/scripts/lane.js:2201`: `next-step` returns stage `research` when no current INDEX row matches the slug (derivation `kit/scripts/lane.js:2171-2178`). Script-enforced, and it is live.
11. `kit/skills/zi-start/SKILL.md:89-91` and `:105-106`: next-step's stage after `start` is taken as go-on; step 6 hands off to `/zi-run`, which then routes into `research`. zi-start never researches itself (`kit/skills/zi-start/SKILL.md:17`).
12. `kit/skills/zi-investigate/SKILL.md:14`, `:16`, `:35`: profile `start → research → report → done`, but "Not built yet"; `next-step` and `start` refuse it (#57-#59).
13. `kit/workflows/*.json` (outside slice): `research` stage mapped to `researcher` in feature, refactor, migration, security, investigation, skill-development, architecture; `inspect: researcher` in docs and ui.
14. `kit/architecture.json:391`, `:396-399`, `:415`, `:678`, `:748`, `:784`, `:831`: still declare zi-research, researcher and fetch.js. Stale graph.

## Question writers (who writes questions, and who acts on them)

- **planner** (`kit/agents/planner.md:41-46`): writes the `[unknown]` items with `Resolve by:` and the Open questions section. It must leave Open questions empty when done (`:42`). It does not research them ("it lists its unknowns; it does not resolve them itself", `kit/skills/zi-plan/SKILL.md:20`).
- **zi-plan step 2b** (`kit/skills/zi-plan/SKILL.md:24-27`): passes each planner question (item text plus `Resolve by`) to a researcher. It writes no questions. Its count comes from `kit lane unknowns` (`kit/scripts/lane.js:1831-1860`).
- **zi-run research stage** (`kit/skills/zi-run/SKILL.md:67`): "Write no questions; spawn no researcher." It delegates to /zi-research (deleted).
- **zi-research** (deleted, `@7367377^` `kit/skills/zi-research/SKILL.md:38-61`): writes 2-4 questions from the goal, code files and top 5 web results, or re-reads spec unknowns (up to 8). Only pipeline stage that wrote research questions from a goal. Now gone.
- **spec-critic** (`kit/agents/spec-critic.md:25-30`): writes C-items (`C1. <gap> → `) in the spec's Critique section. These are critique questions for the planner, not research questions; no route sends them to research. Its tools are Read, Grep, Glob, Edit only (`:4`), so it cannot spawn.
- **zi-start** (`kit/skills/zi-start/SKILL.md:44-46`, `:49-52`): asks the human goal questions (AskUserQuestion). These are not research questions.
- **zi-work** (`kit/skills/zi-work/SKILL.md:12-14`): asks at most one kind-of-work question. Not research.
- **zi-investigate** (`kit/skills/zi-investigate/SKILL.md:8`): the human's sentence is the question; no questions are written. Stage not built.
- **debugger** (`kit/skills/zi-run/SKILL.md:107-110`): writes a reproduce/cause report, not questions to a researcher.

## Enforcement (script vs instruction)

- Script: `kit lane unknowns` count and exit code (`kit/scripts/lane.js:1851`, `:2721-2729`); `kit lane precheck` (`kit/scripts/lane.js:703`); next-step research stage (`kit/scripts/lane.js:2201`); `MAX_UNKNOWNS = 3` (`kit/scripts/lane.js:1825`).
- Instruction only: every spawn (zi-plan:27, zi-run:67-68), the respawn budget (deleted zi-research step 4), the uncapped step-2b loop (zi-plan:27), and the "no questions" rule (zi-run:67).
- Note: `unknowns` exits 1 for a missing file (`kit/scripts/lane.js:2729`). zi-plan step 2b handles only exits 0, 2 and 3 (`kit/skills/zi-plan/SKILL.md:26-28`).

## Gaps noted

- No skill in the current kit runs a web scan, an index lookup, parallel gather, dedupe or source ranking.
- zi-plan step 2b has no round cap on the planner loop.
- fix and incident plans have no unknown check (`kit/skills/zi-run/SKILL.md:71-75`).
- zi-plan's dangling `/zi-research` and `researcher` references (listed above).

## Files read

- `/Users/jonathanrobles/Documents/agents-system-skill-test/.claude/skills/figi-research-workspace/analysis/pipeline/BRIEF.txt`
- `kit/skills/zi-start/SKILL.md`, `kit/skills/zi-run/SKILL.md`, `kit/skills/zi-plan/SKILL.md`, `kit/skills/zi-investigate/SKILL.md`, `kit/skills/zi-work/SKILL.md`, `kit/agents/planner.md`, `kit/agents/spec-critic.md`
- `git show 7367377^:kit/skills/zi-research/SKILL.md` (cat -n, all 189 lines)
- `git show 7367377^:kit/agents/researcher.md` (cat -n, first 80 lines; full file is 47 lines)
- `kit/scripts/lane.js` lines 24, 1825-1860, 2171-2201, 2281, 2561-2562, 2721-2729 (excerpts)
- `kit/workflows/feature.json` (whole file, head 40 lines)
- `git ls-files` and `git grep` over `kit/`

## Searches run

- `git ls-files | grep -iE 'research|unknown|lane|kit/scripts|kit/bin|precheck'`
- `git grep -n -i 'research' -- kit`
- `git show --stat 7367377` (28 files deleted, including `kit/skills/zi-research/SKILL.md`, `kit/agents/researcher.md`, `kit/skills/zi-research/scripts/fetch.js`)
- `git grep -n -E "unknowns|'index'|precheck|'wip'|'next-step'|agent-for|'research'" -- kit/bin kit/scripts kit/workflows`
- `git grep -n -E "index lookup|index add|WebSearch|fetch\.js|researcher|zi-research" -- kit/skills kit/agents` (only zi-run and zi-plan and planner hits)
- `ls kit/skills kit/agents` (no zi-research, no researcher)
- `command -v kit` → `/Users/jonathanrobles/.local/bin/kit` (installed CLI, not inspected)
