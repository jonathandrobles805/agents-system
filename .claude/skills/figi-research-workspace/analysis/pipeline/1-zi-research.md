# Stage notes: deleted zi-research (commit 7367377^)

All cites are deleted files at `7367377^`:
- SKILL = `kit/skills/zi-research/SKILL.md`
- RES = `kit/agents/researcher.md`
- FETCH = `kit/skills/zi-research/scripts/fetch.js`
- EVAL = `docs/skill-format/evals/zi-research.json`

`kit` is an external CLI. Its code is not in these files, so every `kit ...` step is a call I could not inspect.

## S1 SCAN: PARTLY

- Only when the user gave no questions: SKILL:54-55 "Still no questions: read the goal (lane run) and the files the topic names. Run one `WebSearch` on the topic or lane and keep its top 5 results (title, URL, snippet)."
- Repo scan of existing research comes after questions are fixed: SKILL:64 "`kit lane index lookup '<question>' --repo . --json`, once per question." Also RES:26 "Read `docs/research/INDEX.md` first. If the question is already answered at this commit, say so and stop."
- Enforcement: instruction only for the read and the WebSearch. The index lookup is a `kit` call, enforced by that CLI (not read).
- Gap: when the user supplies questions, nothing scans the repo or the web before they are fixed.

## S2 PLAN: DONE (instruction-level)

- Who writes questions: the zi-research skill itself (the main agent), not a planner. SKILL:53-56 and SKILL:59 "Write 2 to 4 questions a planner needs answered before a spec".
- User-given: SKILL:39-45 splits on `;` outside single quotes.
- Spec unknowns: SKILL:46-53, up to 8 items via `kit lane unknowns`; "More than 8: stop".
- Cap: SKILL:60 "More than 4 given or derived questions (never spec unknowns): too wide; name the split, stop."
- Enforcement: the caps and split rules are model instructions. The unknowns list comes from `kit`.

## S3 GATHER: DONE (parallel by instruction; dedupe partly script-enforced)

- Parallel: SKILL:79 "Spawn a `researcher` for each `new` and `reverify` slug, all in one turn, in parallel". Instruction only.
- Dedupe of answers: SKILL:64-67 lookup returns `reuse` / `reverify` / `new`; `reuse` is not re-researched. `kit` enforces the decision (not read).
- Dedupe of sources: FETCH:7 "The store is keyed by the normalized URL"; FETCH:78 `SOURCE_FRESH_DAYS = 30`; FETCH:722-724 reads the saved copy and returns `cached: true` if younger than 30 days. Script-enforced.
- Gap (INFERRED from FETCH:722-726): the cache check and the download are not locked. Two researchers fetching the same new URL at once would both download. Not verified by running.
- Gap: RES:4 gives researchers `WebFetch` and `WebSearch`. SKILL:87-93 says to fetch sources only via `fetch.js`, so WebFetch bypasses the cache and limits. The only restriction is the instruction.

## S4 RANK/FILTER: PARTLY

- Source preference (instruction): RES:32 "Libraries: find the version in the lockfile, read the installed source or the official docs for THAT version, cite `[docs: URL @ version]`."
- Search results: SKILL:55 "keep its top 5 results". Order is the search engine's; the skill does not rank them.
- Read limits (script-enforced in FETCH): FETCH:50 `rawBytes: 10 * 1024 * 1024`; FETCH:52 `textBytes: 2 * 1024 * 1024`; FETCH:62-63 `minHtmlChars: 400` ("HTML that yields under 400 characters of text is a redirect stub or a JS-rendered shell").
- Brevity (instruction): RES:42 "6. Keep it short: findings the planner can act on, not a tour."
- Relevance cut: NOT FOUND. FETCH converts HTML to plain text (FETCH:428 `htmlToText`) and keeps all of it. I did not read its body. Nothing filters text by relevance to the question.

## S5 DEEPER: NOT FOUND (no automatic follow-up)

- Explicit ban: RES:39 "3. Do not widen the question. If answering needs a second question, write it under "What I could not verify"."
- Unknowns are reported, not researched: SKILL:145-146 "Read `## What I could not verify` in each new, re-verified and Recovered file that passed; list each `U<n>` with its `Resolve by`."
- Manual loop only: SKILL:169-170 "Failed questions from spec unknowns (step 1.2): the re-run is `/zi-research <lane>` instead"; SKILL:165-167 re-run lines for failed slugs. A person re-runs; the skill does not.
- Stop rules that bound the loop (script or instruction): unknowns cap 8 (SKILL:52-53); respawn budget 2 per slug (SKILL:98).

## S6 WRITE/SYNTHESIZE: PARTLY

- Each answer is a separate file: SKILL:15 "Write only research files: `docs/research/<slug>.md` and `docs/research/INDEX.md`"; RES:46 "Write `docs/research/<slug>.md`, then append one row to `docs/research/INDEX.md`".
- Index rows: SKILL:128 `kit lane index add ...` (kit CLI, not read).
- No merging step. The run's Output block (SKILL:151-160) lists slugs, counts, failures and unknowns, not combined content.
- Handoff to the next stage is by reference: SKILL:159 "Next: </zi-plan <lane> | ...>". The planner itself is outside this slice (INFERRED from the Next line).
- Enforcement: the file and index write rules are instructions. `kit validate_docs` checks each file (SKILL:108-109). RES:7 and the SubagentStop hook (RES:7-10, `validate_docs.js --hook`) also check it.

## Files read

- `kit/skills/zi-research/SKILL.md` at 7367377^, lines 1-189 (whole file)
- `kit/agents/researcher.md` at 7367377^, lines 1-47 (whole file)
- `docs/skill-format/evals/zi-research.json` at 7367377^, lines 1-35 (whole file)
- `kit/skills/zi-research/scripts/fetch.js` at 7367377^, lines 1-150, 711-740, 761-768, plus a grep of all function and keyword lines. Lines 151-710 and 769-779 were not read in full.

## Searches run

- `cat -n` on each deleted file (via `git show 7367377^:<path>`).
- `grep -nE` on fetch.js for `function`, `Promise.all`, `parallel`, `cache`, `cached`, `rank`, `score`, `dedup`, `limit`, `SOURCE_FRESH|SOURCE_DIR`, `process.argv`, `main(`.
- Scratch file: I wrote a copy of fetch.js into the pipeline folder for the grep and deleted it right away.
