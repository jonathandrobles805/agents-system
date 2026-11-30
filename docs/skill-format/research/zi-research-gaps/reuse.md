# zi-research gap B: reuse and lookup cost

Worker B of four. Read-only on code; this file is the only output. Commit `5c192c2` plus the working tree of
branch `docs/skill-format`. Probes, scripts and raw output are in the scratchpad
`/private/tmp/claude-501/-Users-jonathanrobles-Documents-agents-system-skills/994a9195-d934-419a-8fc0-3193be8a35b2/scratchpad/`
(`gapB/probes2.tsv`, `gapB/proto.mjs`, `rangetest.js`, `overlap.js`).

## What the code does today
- Lookup scores Jaccard over `words(question ∪ keywords)`: lowercase `[a-z0-9]+` tokens, more than 2 characters, 11 stop words, no stemming, no identifier splitting (kit/scripts/lane.js:2293-2297, 2314-2319). It answers `new` below 0.5 (lane.js:2347).
- Staleness is per file: any commit that touches a cited file turns `reuse` into `reverify` (lane.js:2299-2309, 2348-2351). Only the INDEX `Files cited` column is read. The research file's own `[verified: path:N-M]` ranges are never looked at.
- URLs: `citedFiles` treats a URL in `Files cited` as a path. `git diff --name-only` never lists it, so a `[docs]` claim never goes stale (lane.js:2311, 2299-2309).
- validate_docs re-reads every `[verified: path:N-M]` range and checks that the quoted snippet is in those lines (validate_docs.js:417-438). `[docs]` only needs a URL and a version that is not `latest` (validate_docs.js:440-447). Nothing checks that a docs page was fetched.
- A conflict that affects reuse: researcher.md:26 says "if the question is already answered at this commit, say so and stop", but zi-research counts a missing file as a failure (SKILL.md:74). researcher.md:46 also tells the researcher to add an INDEX row, which SKILL.md:64-71 forbids.

## What a researcher run costs (measured)
I read the subagent transcripts of this project in `~/.claude/projects/<project>/<session>/subagents/*.jsonl` and summed `usage`. The seven gpt-researcher area researchers made **34-61 model calls, 2.5-6.8M cache-read tokens, 0.19-0.31M cache-write tokens and 23-55k output tokens, and took 2.5-6.4 min** each. A subagent that stops almost at once (agent `aa1e5d14`) still costs **about 35k cache-read and 41k cache-write tokens and 0.2 min**: that is the base cost of any spawn. Most of the cost is turns × context, so removing a call or a large read saves its tokens again on every later turn. A cache read is billed at 0.1× the input price [docs: https://docs.claude.com/en/docs/build-with-claude/prompt-caching @ 2026-11-30].

## 1. Per-source reuse

**How much do research files overlap?** I measured the 10 files in docs/skill-format/research/gpt-researcher (1017 code citations, 130 distinct source files; `overlap.js`):
- **44% of (source file, research file) pairs** read a file that another research file had already cited (171 of 263 pairs fall on 54 shared files).
- **21% of cited lines** had already been cited by another research file (2798 of 13281).
- All ten were written **in one parallel run**, so a citation inventory would have saved them nothing. A shared map only helps the next run.

**How big would it be?** About one line per citation, roughly 70 bytes, so ~70 KB (about 18k tokens) for this corpus. Nobody should load it whole. It has to be a query that returns at most 20 lines (about 1k tokens).

**Options**
- (a) **A stored inventory** (`docs/research/CITATIONS.json`, built at `index add`). It is a second copy of facts that already sit in the research files, so the two can drift. Lanes run in worktrees, so a generated file would also conflict when they merge. It needs its own freshness rule. Rejected.
- (b) **Derive it on demand** (recommended). A new command, `kit lane index cites "<question>" --repo . [--path P]`, reads the `[verified]` and `[docs]` tags (kitlib.js:20,22) in the research files of `current` INDEX rows. It lists the rows most related to the question (word score > 0, top 3) plus any citation whose path tokens appear in the question, at most 20 lines, in the form `path:N-M (moved to A-B | changed) <- slug F3 @ commit`. It shows no claim text and no digest. Every line comes from a file that validate_docs already passed. Parsing 200 files of 25 KB takes milliseconds; it needs one `git diff -U0` per distinct (commit, path) pair. Nothing is stored, so nothing goes stale.
- (c) **Hand researchers the related research files to read.** This brings summaries into the researcher's context, which is the owner's worry. Rejected as the default; a researcher may still open slug#F3 when a pointer is not enough.

**The larger, measured gain is range-level freshness.** It uses the same hunk-mapping code and applies to lookup itself, not only to `cites`. Today a row is stale as soon as its file changes. I mapped every 20-line window of a file at an older commit through `git diff -U0 old..HEAD` hunks (`rangetest.js`). Every window the mapping called unchanged was **byte-identical at HEAD (0 mapping errors in 5 runs)**:

| file, commits back | windows unchanged (moved or not) | changed | per-file rule says stale |
|---|---|---|---|
| lane.js, 3 | 114 (90%) | 12 | 100% |
| lane.js, 10 | 73 (74%) | 25 | 100% |
| lane.js, 20 | 25 (38%) | 41 | 100% |
| validate_docs.js, 3 | 25 (68%) | 12 | 100% |
| validate_docs.js, 5 | 12 (40%) | 18 | 100% |

The new lookup rule would be:
- **every cited range unchanged** (shifted lines included): `reuse`, with a `moved` map.
- **some range changed**: `reverify` with `stale_ranges`. The researcher re-checks only the findings on those ranges, not every finding on the file.

On a busy file like lane.js, most `reverify` spawns, which cost a full researcher's base cost and more, become reuse or a much smaller reverify.

**How a researcher uses `cites` without extra prompting.** Add one rule to researcher.md, in place of line 26: "Before searching, run `kit lane index cites "<question>" --repo .`. Ranges marked unchanged are where to read first. Read the lines yourself and cite them as usual. A pointer is never a finding." The output costs about 1k tokens. validate_docs still checks every snippet against the file, so a copied citation whose lines changed fails. The skill needs no new step.

**Estimated saving (not measured).** Pointers can only cut the navigation part of a run (Grep, Glob, reading the wrong file), at the 21-44% of reads that repeat earlier ones. Five to ten fewer calls out of about 45 would cut about 10-20% of cache-read tokens and 0.5-1 min per researcher, in a later run on a codebase that already has research. The saving is **0 inside one parallel run and 0 on a new topic**. Range-level freshness saves a whole spawn each time it turns a `reverify` into a `reuse`. The table above bounds how often that happens.

**Trying to break it**
- *The cited lines are unchanged but their meaning changed*, for example a constant 200 lines away in the same file. The per-file rule catches that; the range rule does not. The per-file rule already misses the same kind of change in other files, which is more common. This is the main risk of range-level `reuse`. If the owner will not accept it, use ranges only to narrow `reverify`, and keep "file touched" as the trigger to spawn.
- *Line numbers in a reused file are wrong at HEAD.* validate_docs checks against the working tree by default (validate_docs.js:844, kitlib.js:336-345), so the file's own ranges would fail if it were re-validated. The `moved` map in lookup output fixes this for the planner. A mechanical `index rebase <slug>` that rewrites only line numbers and the Commit field, then re-runs validate_docs, would fix it for good. I am not sure it is worth the code.
- *Uncommitted edits.* These are invisible to `commit..HEAD`, the same as today.

**Files that would change**
- kit/scripts/lane.js: `rangesChangedSince`, a parser for a research file's tags, range-level `indexLookup`, and the `index cites` subcommand (the parser `choices` at about line 2524).
- kit/agents/researcher.md (lines 26 and 46).
- kit/skills/zi-research/SKILL.md: the reverify text at line 65 names stale ranges, not files.
- kit/scripts/tests/lane.test.js.

**Tests to write first (they fail today)**
1. A research file cites `src/domain/payment.ts:3-5`, then a commit inserts a line at the top. Today the decision is `reverify` (as in lane.test.js:445-463). The test wants `reuse` with `moved: 4-6`.
2. A commit that edits line 4 gives `reverify` with `stale_ranges: ["src/domain/payment.ts:3-5"]`.
3. Two research files cite the same path. `index cites --path` lists both, with no claim text, and never more than 20 lines.

**How to measure before and after.** Replay a fixed set of 6-8 questions on a fixture repo that already has 10 or more research files, once with `cites` and range-level lookup and once without. For each run, compare calls, cache-read, cache-write, output tokens and minutes, from kit/scripts/metrics.js (telemetry; metrics.js:1-10) or from the subagent transcripts as above. Also compare whether validate_docs passes and whether the findings are the same. Count spawns avoided over the last N commits of a real repo with the rule in `rangetest.js`.

## 2. Reworded questions

**Today, measured.** The scratch INDEX has 8 realistic rows (question plus 5 keywords). I ran 33 probes against it through `lane.js index lookup --json`: 8 exact re-asks and 25 paraphrases.
- **All 8 re-asks were reused (0.62-1.0). None of the 25 paraphrases was (0.06-0.44).**
- 14 negatives (questions in the same area that need different evidence) gave **0 false reuses**.
- The top-scoring row was the right one for 23 of the 25 paraphrases, so the script finds the match but cannot say yes to it.

**Script-only fixes, tested with `proto.mjs`** (identifier splitting such as `indexLookup` → `index lookup` and `hook_guard_read.js` → `hook guard read`, a light stemmer, file stems taken from `Files cited`):

| scoring | exact + paraphrase reused (/33) | false reuse (/14) |
|---|---|---|
| today, Jaccard 0.5 | 8 | 0 |
| Jaccard + stems, 0.5 | 11 | 0 |
| containment (shares of the question's words in the row) ≥ 0.75 | 19 | **2** ("CSV export route auth", "validate_docs check docs tags") |
| containment ≥ 0.5 | 29 | **2-5** |

Looser scoring always reuses wrong research, because paraphrases and near misses score in the same range (0.3-0.67). A false reuse means nobody researches the question and the planner acts on a file that does not answer it. That is exactly the owner's worry, so **no score alone should loosen reuse.**

**Options for the borderline band (containment 0.3-0.75)**
- *Embeddings.* Anthropic has no embeddings endpoint; its docs point to Voyage [docs: https://docs.claude.com/en/docs/build-with-claude/embeddings @ 2026-11-30]. That means a new key, network calls and a dependency for an index of 10-200 rows. It still needs a threshold, which brings back the same band problem. gpt-researcher's own benchmark puts embeddings below BM25 for context precision (0.46 against 0.51; docs/skill-format/research/gpt-researcher/retrieval.md:80). Rejected.
- *A cheap judge agent (Haiku) that sees only the candidate rows.* About 300 tokens of real input, but each spawn has the ~76k-token, 0.2-min base cost measured above. A "no" still leads to a full researcher, and a judge that sees only one row of text decides on a summary. Rejected.
- *The main session judges.* About 300 tokens and no extra latency. But the model that saves work by saying "same question" is the model deciding: the laziness bias in its purest form. Rejected as the only check.
- **The researcher is the judge (recommended).** In the band, lookup returns `decision: "candidate"` with the top row (it was right for 32 of 33 positives). zi-research spawns the researcher it would spawn for `new` anyway, with one more line: "read docs/research/<cand>.md first; if its findings answer this question at this commit, write nothing and return `answered-by: <cand> F2,F4`". This turns researcher.md:26 into a contract.
  - The judge has a fresh context and reads the evidence, not a summary row.
  - The script checks that every finding id named exists in the file and that the cited ranges are unchanged (part 1).
  - The report shows `Reused (judged): <cand> for "<question>": F2,F4`, so the human sees it with no prompt.
  - `kit lane index alias <slug> "<question>"` adds the new wording to the row's Question cell, so the next lookup of that wording is an exact hit with no agent.
  - **Cost per borderline lookup:** about 6k tokens to read the candidate file, roughly 1-3% of a run when the answer is no. When the answer is yes, the full run of 2.5-6.8M cache-read tokens and 2.5-6 min is saved, though the ~76k base cost and about 0.2 min are still paid.
  - **Lookups below 0.3, and every `reuse` and `new` outside the band, cost nothing extra.**

**Trying to break it.** The researcher is also lazy, and `answered-by` is the cheapest way out. Defences:
- (1) It must name finding ids that the script checks.
- (2) The answer is shown in the Output.
- (3) An eval case where the candidate is a near miss (taken from the 14 negatives) must give a new file.

I could not measure how often a real researcher wrongly answers `answered-by`. That is the main unknown.

**Files that would change**
- lane.js: `words()` gets identifier splitting and stems, Jaccard stays at 0.5, and the `candidate` band is computed by containment; a new `index alias` subcommand.
- SKILL.md:
  - step 2 adds `candidate`;
  - step 3 adds the spawn line;
  - step 4.1 makes `answered-by` an outcome, not a failure;
  - step 5 aliases the row;
  - allowed-tools gets `Bash(kit lane index alias *)`;
  - the Output gets `Reused (judged)`.
- researcher.md:26.
- lane.test.js.
- docs/skill-format/evals/zi-research.json gets a near-miss case and a true-paraphrase case.

**Tests to write first**
- The 14 negatives in `gapB/probes2.tsv` never give `reuse`. This guard passes today and must keep passing.
- "What does indexLookup in lane.js return?" against the index-lookup row gives `candidate`. Today it is `new` at 0.08.
- After `index alias`, that wording gives `reuse`.

**How to measure.** Replay `probes2.tsv` after each change and count reused, false reuse, candidate and new. Over real runs, count `candidate` spawns that end in `answered-by` against those that write a file, with tokens and minutes per outcome from metrics.js.

## 3. External sources
**Should the inventory include URLs?** Yes, as `[docs]` lines in `cites`: URL, version, slug#F, date.

What it saves is the search (WebSearch, finding the right page), not the fetch. A researcher must still fetch a page before citing it in a new file. Letting a URL be cited without fetching it would turn an old summary into evidence, and nothing in validate_docs could catch it (validate_docs.js:440-447). Whole-row `reuse` stays the only way an old docs claim is used without a new fetch.

**Staleness without fetching, decided by what the `@ version` part holds.** Versions used in practice in this repo and agents-system-step0: fetch dates (2026-11-08 ×26, 2026-11-13 ×24), product or package versions (5.5, 2.1.9, 4.19.2) and an API date (2024-06-20).
- **A version found in a tracked lockfile or manifest at the row's commit** (`git grep -F` at that commit): the claim is stale when that string is gone from the lockfiles at HEAD. Checking costs one `git grep`.
- **A date, or a version not found in any lockfile:** it goes stale after a set age. I suggest 30 days, set in `.claude/kit.json`; the value is a guess.
- Lookup then returns `reverify` with `stale_urls`, and the reverify researcher re-fetches only those pages.
- Rejected: HTTP HEAD or ETag checks (still a network call, and docs sites are often dynamic). Changing the tag to `@ <package> <version>` would make the lockfile check exact, but every research file would need migrating, so I defer it.

**Trying to break it**
- A short version string such as "5.5" can match an unrelated lockfile entry, so a stale claim looks fresh.
- A versioned docs page can be edited in place.
- An age limit is arbitrary in both directions.

**Files that would change:** lane.js (lookup, `cites`) and lane.test.js. Tests to write first:
- A row whose `[docs: … @ 2026-10-01]` is more than 30 days old gives `reverify` with `stale_urls`. Today it gives `reuse`. This needs an injectable "today", because `todayIso` is at lane.js:233.
- A `@ 4.19.2` whose string has gone from package-lock.json gives `reverify`.

## Recommendation, in order
1. **Range-level freshness in lookup.** Measured; changes no prompts; the largest saving on busy files.
2. **A `candidate` band judged by the researcher, with `alias`.** Paraphrase reuse becomes possible with no new false-reuse path that a script score alone would open.
3. **`index cites` built on demand, with no stored inventory.** A modest saving that is not yet measured.
4. **URL staleness** by lockfile check, else by age.

## What I am not sure about
- The probe set is mine. 8 rows, 25 paraphrases and 14 negatives are too few to set a threshold; real INDEX rows may score differently.
- How often a real researcher answers `answered-by` wrongly: not measured.
- The pointer saving of 10-20% is an estimate from overlap, not a replay.
- Whether the owner accepts range-level `reuse` given the meaning-moved hole.
- The 30-day age limit.
- The base cost of a spawn (~76k tokens) comes from one sample in this project and depends on the size of CLAUDE.md and the tool list.
