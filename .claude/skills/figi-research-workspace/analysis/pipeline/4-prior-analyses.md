# 4. Prior analyses: what they claim the research pipeline does or lacks

Scope: the 15 deleted analysis files at 7367377^ (9 under docs/skill-format/research/gpt-researcher/, 6 under docs/skill-format/research/zi-research-gaps/). These are analyses, not the pipeline. Every quote below is from an analysis file, cited as path:line@7367377^.

Key caveat: the gpt-researcher set describes an external repo (gpt-researcher @ 38bfe68) and says so: `docs/skill-format/research/gpt-researcher/summary.md:3@7367377^` reads "The study describes gpt-researcher alone and does not map it to our kit." Its S1-S6 claims are therefore about that repo, not the kit. The zi-research-gaps set is about the kit itself (branch docs/skill-format, commit 5c192c2), and its cited kit paths exist at 7367377^, but several line numbers do not match. Example: it cites `kit/scripts/validate_docs.js:431-437`, while `git show 7367377^:kit/scripts/validate_docs.js` has `if (snippet) {` at line 490. Treat its line numbers as stale.

## S1 SCAN (look at what exists before planning)

Verdict: PARTLY, in the zi-research set only.

- Built, per analysis: a lookup of existing research before any spawn. `docs/skill-format/research/zi-research-gaps/teaching.md:107-109@7367377^`: "The skill already decides reuse with `kit lane index lookup` (zi-research step 2); the agent re-doing it costs an INDEX read per spawn." Confirmed at `kit/skills/zi-research/SKILL.md:64@7367377^`: "`kit lane index lookup '<question>' --repo . --json`, once per question."
- Built, per analysis: a 1-line scan of research already on disk. `reuse.md:72-74@7367377^` measured 33 probes against an INDEX; all 8 re-asks reused, none of 25 paraphrases reused.
- Planned, not built: range-level freshness, `kit lane index cites`, and an INDEX alias. `reuse.md:29` ("(b) **Derive it on demand** (recommended)"), `reuse.md:43-46`, `reuse.md:92`.
- gpt-researcher: its only scan is one web search with `retrievers[0]`. `docs/skill-format/research/gpt-researcher/planning.md:9@7367377^`: "One search with the first retriever runs before planning". Its gap: `planning.md:106@7367377^`, "The planning context is thin and unshaped." Scope is web only, not the repo or the index.
- Not found: any scan of the repo or the web before questions are decided, in the zi-research set. Searched: `reuse.md`, `plan.md`, `teaching.md`, `proof.md`, `fetch-failures.md`, `evidence.md`.

## S2 PLAN (turn a goal into sub-questions; who writes them; how many)

Verdict: PARTLY. Questions come from the user or the caller, not from a planner.

- zi-research set: questions are user-supplied. `proof.md:68@7367377^`: "goal `/zi-research <lane> q1; q2; q3`." Nothing in the set describes the skill generating sub-questions.
- Built, per analysis: `zi-plan` spawns researchers for unknowns. `teaching.md:127-129@7367377^` names `kit/skills/zi-plan/SKILL.md:27` as the resolve path that spawns a researcher directly.
- Planned, not built: `zi-plan` exit 3 runs `/zi-research <slug>` instead. `teaching.md:134-140@7367377^`, "Recommend (iii)" and "exit 3: run `/zi-research <slug>`". Plan item 4 in `plan.md:27@7367377^` says the same.
- gpt-researcher: one LLM call, count not enforced. `planning.md:8@7367377^`: "Counts are requested in prompts but never enforced in code" is the summary; gap at `planning.md:102@7367377^`: "**Count is not enforced.**" Role not used in planning: `planning.md:103@7367377^`. Custom prompt families skip the planner: `planning.md:104@7367377^`.
- Not found: any count limit on zi-research questions. Searched: `teaching.md`, `proof.md`, `plan.md` for "question" and "count".

## S3 GATHER (parallel research, avoid duplicate fetches)

Verdict: PARTLY.

- zi-research set, built per analysis: parallel researchers. `teaching.md:27@7367377^`: "Parallel researchers (`zi-research` step 3.3 spawns "all in one turn") block on each other's drafts". Confirmed in `kit/skills/zi-research/SKILL.md:79@7367377^`: "Spawn a `researcher` for each `new` and `reverify` slug, all in one turn, in parallel".
- Gap, no dedup across parallel researchers: `fetch-failures.md:131@7367377^` lists "Parallel researchers fetch the same URL" with a planned guard (content-addressed names, atomic rename). Not built.
- Gap, repeat reads measured: `reuse.md:23@7367377^`, "44% of (source file, research file) pairs read a file that another research file had already cited" and `reuse.md:50@7367377^`: "The saving is **0 inside one parallel run and 0 on a new topic**."
- Gap, web sources still fetched: `reuse.md:30@7367377^` and plan item 8 in `plan.md:31@7367377^`: "a new file still fetches the page."
- gpt-researcher, built per analysis: `planning.md:10@7367377^`: "All queries then run in parallel with `asyncio.gather`". Dedup via `visited_urls`: `retrieval.md:35@7367377^`.
- gpt-researcher gaps: exact-string dedup only, `retrieval.md:124@7367377^`; `visited_urls` counts attempts not successes, `retrieval.md:123@7367377^`; deep-research subtrees run one after another, `depth.md:108@7367377^`.

## S4 RANK/FILTER (prefer sources, cut text, limit reads)

Verdict: PARTLY.

- zi-research set, built per analysis: a snippet check on citations. `evidence.md:9-17@7367377^` describes `kit/scripts/validate_docs.js` checking a snippet "only if one exists", and `evidence.md:20-33@7367377^` lists 14 cases that pass today.
- Gap: the snippet check is optional. `evidence.md:22-24@7367377^` ("nosnip … **valid** | reject").
- Planned, not built: a specific-snippet rule (at least 8 non-space chars, unique or 24+ chars), `evidence.md:47-51@7367377^` "Option B (recommended)". Also a 60-line range cap, `teaching.md:91-93@7367377^`, marked "Not sure about the number".
- Planned, not built: a claim checker (Haiku, all claims, decoys). `evidence.md:150-171@7367377^`, recommendation D. Plan item 6 in `plan.md:29@7367377^`.
- Planned, not built: a web-source quote rule (40 chars, 6 words, 300 max) and a page-quality gate. `fetch-failures.md:95@7367377^`, plus a whole design of exit codes at `fetch-failures.md:146-150@7367377^`.
- Not found: any built filter of what a researcher reads or how much. Searched: `plan.md`, `reuse.md`, `teaching.md`, `evidence.md`, `fetch-failures.md`.
- gpt-researcher, built per analysis: BM25 chunk filter, `retrieval.md:10` and `retrieval.md:52`. Curator off by default: `retrieval.md:13@7367377^`, "The LLM 'source curator' is off by default". Gaps: `retrieval.md:119@7367377^` (curator gets a string, not a list), `retrieval.md:120@7367377^` (`max_results` ignored in keyword mode), `retrieval.md:121@7367377^` (MCP output not filtered), `retrieval.md:127@7367377^` (no ranking signal), `retrieval.md:126@7367377^` (random shuffle).

## S5 DEEPER (follow-ups, stop rules)

Verdict: PARTLY.

- zi-research set, built per analysis: a re-validate and re-spawn loop, capped. `teaching.md:154-155@7367377^`: "re-validates and re-spawns at most twice (zi-research step 4.3-4.4)". Confirmed in `kit/skills/zi-research/SKILL.md:114@7367377^`, "A `reverify` slug that failed …".
- Built, per analysis: stale-triggered re-research. `reuse.md:9-11@7367377^`: "Staleness is per file: any commit that touches a cited file turns `reuse` into `reverify`."
- Gap: the stop hook can block repeatedly. `teaching.md:47-49@7367377^`: "a researcher that edits, stops, is blocked, edits again… never reaches the cap." Fix planned, `teaching.md:153@7367377^`.
- Planned, not built: a candidate band judged by the researcher, `reuse.md:92@7367377^`; claim-checker returns capped at 2, `evidence.md:164@7367377^`.
- Not found: any follow-up question generation. Searched: `plan.md`, `teaching.md`, `proof.md`, `reuse.md`.
- gpt-researcher, built: recursive deep research. `depth.md:9@7367377^` (breadth halves, depth minus 1); stop rules at `depth.md:42@7367377^`. Gaps: no adaptive stop, `depth.md:106@7367377^`; learnings not fed forward, `depth.md:105@7367377^`; fixed clarifying answers, `depth.md:107@7367377^`.

## S6 WRITE/SYNTHESIZE (combine answers into one result)

Verdict: PARTLY.

- zi-research set, built per analysis: one research file per question, with a registered INDEX row. `teaching.md:127@7367377^` and `kit/skills/zi-research/SKILL.md:128@7367377^`: "kit lane index add '<q>' --repo . --slug <slug>". Output summary at `SKILL.md:155@7367377^`: "Registered: <slugs | none>".
- Defect, built code contradicts itself: `teaching.md:125-126@7367377^` contrasts `researcher.md:40` ("Do not edit any file except your output file") with `researcher.md:46-47` ("append one row to `docs/research/INDEX.md`").
- Planned, not built: a cross-question synthesis or "Claims: <slug> 9/9 supported" line. `evidence.md:172-173@7367377^`.
- Not found: a step that combines several answers into one result. Searched: `plan.md`, `proof.md`, `teaching.md`, `reuse.md`, `evidence.md`, and the SKILL.md Output section at `SKILL.md:150-165@7367377^`.
- gpt-researcher: one streamed LLM call writes the report, `report.md:7@7367377^`. Citations are prompt-only, `report.md:8@7367377^`. `add_references` lists every visited URL, `report.md:142@7367377^`. Length not enforced, `report.md:151@7367377^`. No claim-level check, `review.md:14@7367377^`.

## Files read

- docs/skill-format/research/gpt-researcher/{summary,gaps,planning,depth,retrieval,review,report,skills,evals}.md @7367377^ (via git show, cat -n)
- docs/skill-format/research/zi-research-gaps/{plan,evidence,reuse,teaching,proof,fetch-failures}.md @7367377^ (via git show, cat -n)
- kit/skills/zi-research/SKILL.md, kit/scripts/lane.js, kit/scripts/validate_docs.js @7367377^ (spot-check only, by grep)

## Searches run

- `git ls-tree -r --name-only 7367377^ -- docs/skill-format/research/gpt-researcher docs/skill-format/research/zi-research-gaps` (15 files)
- `git cat-file -e 7367377^:<path>` for kit/scripts/lane.js, kit/scripts/validate_docs.js, kit/skills/zi-research/SKILL.md, kit/agents/researcher.md (all exist)
- grep on SKILL.md for "one turn|lookup|reverify|twice|register|index add|candidate|answered|validate_docs|Claims:"
- grep on lane.js for "Jaccard|0.5"; validate_docs.js for "if (snippet)" (found at line 490, not 431-437)
- grep on the analysis dumps for "step 3.3", "all in one turn", and for gap-bullet line numbers

Not verified: the analyses' own claims about kit behaviour beyond the spot checks above.
