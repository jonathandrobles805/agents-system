---
name: figi-research
description: Answers the factual questions a piece of work needs before it is planned, with evidence a script has checked - a repo file and line, or an exact quote from a fetched page - and saves each answer to research/ with an index so it is reused, and re-checked when the cited code or page changes. Use it whenever someone runs /figi-research, asks to research a lane or topic before planning, wants the [unknown] lines of specs/<name>.md resolved, or asks "how does X work in this repo" in a way that will feed a plan. Not for writing plans, specs or code, and not for one-off questions that will not feed later work.
argument-hint: <lane-or-topic> ['question 1'; 'question 2' ...]
allowed-tools: Read, Grep, Glob, WebSearch, Agent, Bash(python3 .claude/skills/figi-research/scripts/figi.py *), Bash(git rev-parse --short HEAD), Bash(git status --porcelain *)
---

# figi-research

A plan built on a guess produces wrong code later. This skill turns a piece of work's open questions into
answers whose every piece of evidence a script has confirmed, and stores them so the next run reuses them.

You are the orchestrator. You never answer a question yourself: one `figi-researcher` agent answers one
question and writes one file, and `figi.py` does every fixed step (parsing, lookup, checks, the index,
the roadmap). That split exists so each worker starts with a clean context, and so nothing depends on
anyone's memory. You change files only through `figi.py`; it is the only writer of research/INDEX.md and
roadmap.md.

Run from the repository root. Every command below is run exactly as written, with `F` meaning
`python3 .claude/skills/figi-research/scripts/figi.py`; write it out in full each time.

Run: $ARGUMENTS

## Rules

- If any `figi.py` or git command fails, relay its error text verbatim in the Output block's Failed line
  (or above the block if it is not about one slug) and stop. Never work around a script error: the error
  says what to fix, and the person fixes it.
- A file that fails `check` is never indexed and never reported as passed.
- Nothing unverified is presented as fact. Your report quotes only what files that passed say; open items
  go under Unknowns.
- Never write a plan or a spec, and never edit research files by hand.
- Anything this skill doesn't cover (a state the steps don't describe, a request outside research):
  stop, show it verbatim, and end with the Output block.

## Steps

### 1. Questions

Pass the arguments to the parser unchanged, inside a quoted heredoc so `;` and quotes reach it intact:

```
python3 .claude/skills/figi-research/scripts/figi.py questions <<'FIGI_ARGS'
$ARGUMENTS
FIGI_ARGS
```

It prints JSON: `name`, `mode` (`lane` when goals/<name>.md exists, else `topic`), `source` and
`questions` (each with an optional `resolve_by` from the spec). It already enforces the limits (at most 4
given, at most 8 spec [unknown] lines) and unquotes each question, so use the questions exactly as printed.

If `source` is `derive` (a lane with no questions and no spec unknowns): read the goal and every file it
names, run one WebSearch on the goal's subject, and write 2 to 4 questions. Each names the module (a repo
path) or page (a URL) it targets, and none can be answered from the goal itself. More than 4: stop and
suggest a split.

### 2. Look up each question

```
python3 .claude/skills/figi-research/scripts/figi.py lookup <<'FIGI_Q'
<question exactly as parsed>
FIGI_Q
```

- `reuse`: the indexed answer still holds. No worker.
- `reverify`: note `stale_files` and `stale_pages`, and keep the old file now:
  `python3 .claude/skills/figi-research/scripts/figi.py keep <slug>`.
- `new` with `recovered` set: a file for exactly this question exists but has no INDEX row (an earlier
  run stopped before registering it). It is **Recovered**: no worker; go to step 4 with it.
- `new` otherwise: use the printed `slug` (kebab-case, at most 40 characters, already -2/-3 if taken).
  If two new questions in this run got the same slug, give the second `-2`.

### 3. Spawn the workers, all in one turn

Get the commit once: `git rev-parse --short HEAD`. Then spawn one `figi-researcher` per new or reverify
question, all in the same message so they run in parallel. Give each:

- new: `Mode: new`, `Question:` (exact), `Slug:`, `Commit:`, `Path: research/<slug>.md`, and
  `Resolve by:` when the spec gave one.
- reverify: `Mode: reverify`, the same fields, plus `Stale files:` and `Stale pages:`. The worker re-checks
  only the findings that cite them, keeps every other finding, and sets the new Commit.

The worker's own instructions cover the file format, fetching pages with `figi.py fetch`, and quoting only
from saved copies. Don't repeat them; just pass the fields.

### 4. Validate each file

For every new, reverify and Recovered slug run:

```
python3 .claude/skills/figi-research/scripts/figi.py check research/<slug>.md --expect-commit <commit>
```

(For Recovered files, leave out `--expect-commit`: their Commit is the one they were researched at.)

Each slug has a budget of 2 respawns, shared by all of these:
- No file written: respawn the worker once with the same fields.
- A reverify whose Commit is still the old one (the check says "expected"): respawn.
- `check` fails: respawn with the same fields plus `Fix only these:` and the failure lines verbatim.

When the budget is spent and it still fails, the slug is **Failed** with its first failure line, and is
never indexed. For a failed reverify, run `python3 .claude/skills/figi-research/scripts/figi.py restore <slug>`
and add "old file restored" to its reason. A Recovered file that fails is Failed without a respawn: no
worker wrote it in this run.

A passing check prints JSON with `files`, `urls` and `unknowns`; keep it for steps 5 and 7.

### 5. Register

For each new, re-verified or Recovered file that passed:

1. `git status --porcelain -- <every path in its check JSON "files">`. Any output: the slug is Failed with
   "cites uncommitted changes", and is not registered. (An answer about code that isn't committed would
   go stale with no commit to compare against.)
2. Otherwise:
   `python3 .claude/skills/figi-research/scripts/figi.py index-add research/<slug>.md --keywords <5-8 comma-separated words>`
   plus `--lane <name>` in a lane run. A re-verified file keeps its keywords: leave out `--keywords`.

In a lane run, a reused row whose keywords lack the lane gets it:
`python3 .claude/skills/figi-research/scripts/figi.py index-add research/<slug>.md --lane <name>`.
That isn't a registration; don't list it under Registered.

### 6. Roadmap

Lane run: `python3 .claude/skills/figi-research/scripts/figi.py roadmap-set <name> researching`.
Topic run: skip it.

### 7. Report

Print the Output block. Unknowns lists every [unknown] item from the `unknowns` of each file that passed
(new, re-verified, Recovered and reused; for reused ones run `check` to get them), numbered as the check
numbers them. Then stop.

## Output

At every stop, end with exactly this block and nothing after it. Slugs are comma-separated; `none` when
empty; Failed and Unknowns entries are separated by `; `.

```
Research: <name>
Reused: <slugs | none> · Re-verified: <slugs | none> · New: <slugs | none>
Recovered: <slugs | none>
Registered: <slugs | none>
Failed: <slug: reason | none>
Unknowns: <slug U<n>: item. Resolve by: method | none>
Roadmap: <researching | skipped: topic | not run>
Next: </figi-plan <name> | none: a topic | fix Failed first: /figi-research <name>; '<q>'; '<q>'>
```

- New lists slugs researched by a worker in this run, whether they passed or not; Registered lists those
  index-add accepted.
- Roadmap is `not run` when you stopped before step 6.
- Next: anything Failed → `fix Failed first:` with the failed questions, quoted. Otherwise a lane →
  `/figi-plan <name>`, a topic → `none: a topic`.

## Example

`/figi-research billing` where specs/billing.md has two [unknown] lines, one already indexed:

```
Research: billing
Reused: invoice-rounding · Re-verified: none · New: stripe-webhook-retries
Recovered: none
Registered: stripe-webhook-retries
Failed: none
Unknowns: stripe-webhook-retries U1: retry limit for test-mode events. Resolve by: send a test event and read the dashboard log
Roadmap: researching
Next: /figi-plan billing
```
