---
name: zi-research
description: "Answers the questions a lane or a topic needs before planning: one researcher per question, reusing or re-verifying research the index already holds, and writes only research files. Use before /zi-plan, or to research a topic on its own. Not for writing the spec (use zi-plan) or showing where research stands (use zi-status)."
argument-hint: "<lane or topic> [question 1; question 2; ...]"
allowed-tools: Read, Grep, Agent, WebSearch, Bash(command -v kit), Bash(kit lane index lookup *), Bash(kit lane index claims *), Bash(kit lane index add *), Bash(kit lane unknowns *), Bash(kit validate_docs *), Bash(kit lane roadmap-set *), Bash(git rev-parse *), Bash(git status --porcelain *), Bash(node ~/.claude/skills/zi-research/scripts/fetch.js *), Write
---

# Research

Requires: Claude Code. Needs: `kit` (`command -v kit`). It fails: name it and stop.

Run: $ARGUMENTS

## Rules
- Write only research files: `docs/research/<slug>.md` and `docs/research/INDEX.md`. Never
  write a spec, never edit source.
- Never answer a question yourself; a `researcher` answers each one, with tagged evidence.
- `<lane>` is the lane or topic argument; `<slug>` is only ever a research file's name.
- Relay every `kit` refusal or error verbatim, then stop. Never work around it. Exceptions:
  `kit validate_docs` violations (step 4) and the exit code of `kit lane unknowns` (step 1).
- In a zi-research run only this skill writes INDEX rows; a file that fails `kit validate_docs`
  or its claim check is never registered and never reported as passed.
- The claim check is the `claim-checker`'s alone. Never write a verdict, never tell the checker
  what you think of the research, never argue with its result.
- Single-quote each question and keyword value; inside a quoted value write each ' as '\''.
- Anything not covered here: stop and show it verbatim.

## Workflow
Copy and tick:
- [ ] 1. Questions
- [ ] 2. Look up each question
- [ ] 3. Spawn researchers
- [ ] 4. Validate and check each file
- [ ] 5. Register
- [ ] 6. Roadmap
- [ ] 7. Report

## Steps

### 1. Questions
1. `docs/goals/<word>.md` exists for the first word, a trailing `;` stripped: it is `<lane>`,
   a lane run; the rest, split on `;`, are the questions (even one). Else a topic run: `<lane>`
   is the text before the first `;` (all of it when there is none); the parts after it are the
   questions. Trim each question, drop one pair of enclosing single quotes and turn each `'\''`
   back into `'`, so a re-run question equals its file's `- Question:` header exactly.
   Split only on a `;` outside single quotes (one inside a quoted question does not split it);
   drop empty parts.
2. No questions given and docs/specs/<lane>.md exists, a re-run for zi-plan:
   `kit lane unknowns docs/specs/<lane>.md --repo . --json`. Its exit code is not an error.
   Each entry of its `items` array is one question, all researched up to 8: its `text`
   without the leading bullet, the `[unknown]` tag and any `Resolve by: ...` part; its
   `method` (may be null) is its Resolve by. `text` is cut at 160 characters: complete a cut
   question from its spec line (`line`) before step 2. `items` empty: go on to step 3. More
   than 8: stop with `stopped: <n> unknowns; run /zi-plan <lane> and have the planner cut
   them to 8 or fewer`.
3. Still no questions: read the goal (lane run) and the files the topic names. Run one
   `WebSearch` on the topic or lane and keep its top 5 results (title, URL, snippet). Write 2
   to 4 questions a planner needs answered before a spec, from the goal, the code files the
   topic names and those 5 results: how the relevant code works (name the module), how an
   external API or library behaves at the pinned version, what calls what, which tests exist.
   Each question names the module or the source page (URL) it targets.
4. More than 4 given or derived questions (never spec unknowns): too wide; name the split, stop.
5. Each question is answerable with evidence; no "is it a good idea" questions.

### 2. Look up each question
1. `kit lane index lookup '<question>' --repo . --json`, once per question.
2. Its `decision` is `reuse`, `reverify` or `new`; the existing slug is `match.slug`.
3. `reuse`: do not research it again; note `match` (its question, keywords, files, commit).
   `reverify`: note `match.slug`, its `stale_files` and its `stale_sources` (URLs, may be none).
4. `new`: Grep `^- Question: ` in `docs/research/` to find a file `docs/research/<slug>.md`
   with no INDEX row whose `- Question:` header
   equals the question exactly: that slug is Recovered; it goes to step 4 (validate, then
   register), no researcher. Else choose a slug, kebab-case, at most 40 characters. It
   already exists as `docs/research/<slug>.md` or repeats another new slug: append `-2`,
   then `-3`.

### 3. Spawn researchers
1. Nothing to spawn (only `reuse` and Recovered): go to step 4, or step 5 when none Recovered.
2. `git rev-parse --short HEAD` gives `<commit>`, for both kinds of spawn and step 5.
3. Each `reverify` slug: Read `docs/research/<slug>.md` and keep its text; step 4 may restore it.
4. Spawn a `researcher` for each `new` and `reverify` slug, all in one turn, in parallel:
   - `reverify`: "re-verify only the citations in docs/research/<slug>.md that touch
     <stale files>; for <stale sources>, re-run the fetch command on each and re-check the quotes
     that cite them; keep every other finding; write the same file; bump the Commit to
     <commit>".
   - `new`: the question, `<slug>`, `<commit>` and the path `docs/research/<slug>.md`, and
     "write the question verbatim as `- Question:`"; its `method` is not null: "Resolve by:
     <method>".
   - `new` and `reverify`, here and in step 4: "for each outside source run exactly
     `node ~/.claude/skills/zi-research/scripts/fetch.js <url> <slug> --repo .`, as written
     with nothing appended (no ;, &&, |, $?), and quote only from the saved file it names (a
     shared store, docs/research/.sources/; a `(cached)` line is as good as a new one); cite
     the URL you passed it, each backticked quote in a [docs] finding must occur once in
     that file, and a web link goes only in a [docs: URL @ version] tag; a source that
     cannot be fetched stays [unknown], with the script's reason".
   - Every spawn, here and in step 4: "do not add an INDEX row; zi-research registers it
     after validation".

### 4. Validate and check each file
One budget per slug: at most 2 respawns in this step, shared by 4.1, 4.2, 4.4 and 4.8.
1. No file at `docs/research/<slug>.md` after its researcher returns: spawn a `researcher`
   again with its original instruction plus "zi-research's lookup found no reusable
   answer; write the file". Budget spent, still no file: that slug failed ("no file
   written"); keep the researcher's last message for Failed. Go on with the others.
2. A `reverify` file whose `- Commit:` header is not `<commit>`: spawn a `researcher` again:
   "re-verify the citations that touch <stale files> and <stale sources>, and bump the Commit
   to <commit>".
   Budget spent, still not `<commit>`: that slug failed ("not re-verified"); go straight
   to 4.6, without validating it.
3. `kit validate_docs docs/research/<slug>.md --repo .` for each new, re-verified or
   Recovered file.
4. Violations: spawn a `researcher` again with the path and the violation list: "fix only
   these violations". Validate again.
5. Still failing when the budget is spent: that slug failed. Keep its violations for step 7.
   Go on.
6. A `reverify` slug that failed, here or in step 5: Read `docs/research/<slug>.md` again
   (Claude Code refuses a write to a file changed since it was read), then Write its kept
   text back to it; Failed shows "old file restored".
7. Claim check, for each file that passed 4.3: `kit lane index claims --slug <slug> --repo .`
   prints the path of an input file. Spawn one `claim-checker` per path, all in one turn, each
   with only "Check <path>". A hook saves its verdict.
8. A verdict with a `not_supported` finding or `complete` false: spawn a `researcher` again with
   the path and those entries of the verdict: "fix only these: make the claim say what its
   evidence says, find evidence that shows it, or move it to What I could not verify; research
   what is missing". Then 4.3 and 4.7 again. Budget spent: that slug failed ("claim check:
   <finding: why>"), and a `reverify` slug is restored as in 4.6.

### 5. Register
1. Each new, re-verified or Recovered slug that passed: first
   `git status --porcelain -- <cited files>`. No repo files cited: skip the check (an empty
   path list would list the whole repo). Any output: that slug failed ("cites uncommitted
   changes: <files>; commit or discard them, then re-run") and is not registered; a
   `reverify` slug is restored as in 4.6.
2. Else add its row. `<q>` is the question, `<k>` 5-8 comma-separated keywords (with
   `<lane>` in a lane run), `<f>` the files the file cites, comma-separated, `<c>` the
   `<commit>` (a Recovered slug: its file's `- Commit:` header):
   ```
   kit lane index add '<q>' --repo . --slug <slug> --keywords '<k>' --files '<f>' --commit <c>
   ```
   Run it as written; do not change it or add flags. A failed slug is never registered.
   Adding a `reverify` or `reuse` slug again replaces its old row; it is not a duplicate.
3. Lane run, even when nothing was spawned: each `reuse` slug whose keywords lack `<lane>`
   gets the same command with that row's own question, files and commit, and its keywords
   plus `<lane>` (at most 8: drop the last one to fit).
4. Each `index add` prints `index: added <slug>`: that slug is Registered. An error: relay
   it; Next is `stopped: index add failed for <slug>`; every passing slug not yet registered
   goes under Failed as "not registered".

### 6. Roadmap
Lane run: `kit lane roadmap-set <lane> researching --repo .`. Refused: Roadmap shows
`refused: <verbatim>`; Next is `stopped: roadmap-set refused`; stop. Topic run: skip; a topic
has no roadmap row.

### 7. Report
1. Read `## What I could not verify` in each new, re-verified and Recovered file that passed;
   list each `U<n>` with its `Resolve by`.
2. Show the Output. Do not write a spec.

## Output
At every stop:
```
Research: <lane>
Reused: <slugs | none> · Re-verified: <slugs | none> · New: <slugs | none>
Recovered: <slugs | none>
Registered: <slugs | none>
Failed: <slug: reason; "old file restored" | none>
Unknowns: <slug U<n>: item. Resolve by: method | none>
Roadmap: <researching | skipped: no goal file | refused: <verbatim> | not run>
Next: </zi-plan <lane> | none: a topic | stopped: <reason> | fix Failed first: <per slug>>
```
Failed reasons: violations verbatim; "claim check: <finding: why>"; "no file written" with the researcher's last message
quoted; "not re-verified"; "cites uncommitted changes: <files>; commit or discard them, then
re-run"; "not registered" (index add stopped first). Roadmap `not run`: a stop before step 6.
Next `stopped: roadmap-set refused`: step 6 was refused.
Fix Failed first, per slug. Next then gives the re-run with the exact questions of every
failed and not-registered slug, single-quoted, so step 2 recovers their files (a `;` right
after `<lane>`, in a lane or a topic run): `/zi-research <lane>; '<question>'; '<question>'`.
A stop for another reason with Failed not none: Next is `stopped: <reason>`, then this re-run.
Failed questions from spec unknowns (step 1.2): the re-run is `/zi-research <lane>` instead;
step 1.2 re-reads the spec, passed ones come back `reuse`, failed files are Recovered.

## Example
Input: `/zi-research csv-export` (goal `docs/goals/csv-export.md` exists; no spec)
Step 1: two questions; step 2: one `reuse` (`csv-writer`, keywords without `csv-export`),
one `new` (`csv-export-route`). Step 3: one researcher, told not to add an INDEX row. Step 5:
`git status --porcelain` on its cited files prints nothing; `kit lane index add` for
`csv-export-route` (its claim check passed) with `csv-export` among its keywords; `csv-writer` added again with its
keywords plus `csv-export`.
Output after step 7:
```
Research: csv-export
Reused: csv-writer · Re-verified: none · New: csv-export-route
Recovered: none
Registered: csv-export-route, csv-writer
Failed: none
Unknowns: csv-export-route U1: max export size. Resolve by: read the gateway config
Roadmap: researching
Next: /zi-plan csv-export
```
