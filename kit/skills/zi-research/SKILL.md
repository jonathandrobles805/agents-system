---
name: zi-research
description: "Answers the questions a feature or topic needs before planning, one researcher per question, reusing or re-checking research that already exists. With approved platform rules, the question is written and locked before any search. Writes only research files. Use before /zi-plan, or on a topic of its own."
argument-hint: "<topic or feature slug> [question 1; question 2; ...]"
allowed-tools: Bash, Read, Write, Edit, Agent, AskUserQuestion
---

Research for: $ARGUMENTS

## Step 1: questions
If the arguments contain `;`-separated questions, use them. If the human asked one clear question, that is the question; do not pad it. Otherwise derive 2–4 concrete questions that a planner would need answered before writing a spec for this topic: how the relevant existing code works (name the module), how any external API or library behaves at the pinned version, what calls what, what tests exist. Each question must be answerable with evidence; no "is it a good idea" questions.

Then look for platform rules:
```
kit platform rules --repo .
```
- It says none exist: skip to Step 2. Mention once, in the final report, that `/zi-platform` would give research fixed rules and priorities to work within.
- It prints rules: do Step 1b first. Search nothing until it is done.

## Step 1b: write and lock the brief (only with platform rules)
The brief fixes what is asked before anybody sees an answer, so the question cannot drift towards what was easy to find.
```
kit platform brief-new <slug> --repo .
```
Fill `docs/research/briefs/<slug>.md`. It comes with the platform's priorities and the rules in scope: keep every rule, delete a priority only when it has no bearing on this question, and keep the order. If the brief exists from an older revision, the same command brings its priorities and rules up to date. From the goal file, the platform's Purpose, and the human, write:
- **Purpose**: why the platform needs this now, for example what a migration is for. If no file says, ask the human.
- **Type**: `choice` (which option?), `fact` (is it true?) or `how` (how does it work?).
- **Question**: every slot. System is this platform with its versions. Change is what is being considered. Options and Compared with name real alternatives, the current system among them. Outcome is what will be measured, following the priorities. A serious option that a rule excludes belongs in Options too, so that the human hears what the rule costs them; it is reported and cannot be adopted. Out of scope is what the researcher must not wander into.
- **Objectives**: each with `Decided when:`, the observation that settles it. If no result could change the decision, drop it.
- **Questions**: one question each. Split one that needs an "and"; narrow one that a book could be written about; widen one that only a single page could answer. Every objective is covered.
- **Search plan**: the queries and sources for each question, in words that follow from the question. Include one search for evidence against the expected answer.

```
kit platform brief-check <slug> --repo .
```
Fix what it reports. Then read each planned search next to its question and ask: would a perfect result for this search answer that question? Rewrite it if not.

When a human is present, show the question, the objectives and what is out of scope, and ask whether this is the right question. Do not lock on silence. In an unattended run, lock it and say in the report that nobody confirmed the question.
```
kit platform brief-lock <slug> --repo .
```
This adds a line to `docs/research/briefs/LOCKS.jsonl`; commit it with the brief. A target in the Outcome that nobody gave you ("twice as fast") is your assumption: say so in the report.
After locking, the brief changes only with a reason: `kit platform brief-lock <slug> --repo . --amend "<why>"`. Claude Code asks the human before it runs. "The results point elsewhere" is a new question for the human, not a reason. Research already done under the old brief is checked again.

## Step 2: check the index before spawning anything
For each question:
```
kit lane index lookup "<question>" --repo . --json
```
- `reuse`: do not research again. Note the slug. With platform rules, treat it as `reverify` when the file's `- Platform:` line is missing or names an older revision.
- `reverify`: spawn a `researcher` with the instruction "re-verify only the citations in docs/research/<slug>.md that touch <stale files>; keep every other finding; write the same file; bump the Commit".
- `new`: spawn a `researcher` with the question, a slug (kebab-case, ≤ 40 chars), the current commit (`git rev-parse --short HEAD`), and the output path `docs/research/<slug>.md`.

With platform rules, also give each researcher, for `reverify` too, the brief's slug and its one question id (`Q1`), and pass the question word for word as the brief has it.

Spawn all researchers in parallel in one turn. Do not answer the questions yourself.

## Step 3: register
When a researcher finishes and its file passes `kit validate_docs` (below), add its row if the index does not have it yet:
```
kit lane index add "<question>" --repo . --slug <slug> --keywords "<5-8 words>" --files "<files cited, comma-separated>" --commit <short sha>
```
Then run `kit validate_docs docs/research/<slug>.md --repo .` for each new file. A file that fails goes back to its researcher with the violation list; it is not registered until it passes.

## Step 4: report
List: reused, re-verified, new, and every `[unknown]` across the new files with its resolution method. With platform rules, list too every option that breaks a rule, with the rule: it was reported, not adopted, and only the human can change the rule. Set the feature's ROADMAP status: `kit lane roadmap-set <slug> researching --repo .` if the slug has a ROADMAP row. Do not write a spec.
