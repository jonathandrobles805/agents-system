# 0020 One approved platform file sets the rules that research, code and decisions follow

Date: 2026-12-15 · Status: proposed · Depends on: 0002 (rules at the strongest level), 0003 (agents communicate through files), 0011 and 0016 E.10 (the owner's approval) · Evidence: the files cited below, read at a075703

## Context

The researcher answers one question per file and tags every claim [verified: kit/agents/researcher.md:20-34], but nothing tells it what the platform needs, in which order, or which choices are already settled. Two researchers can recommend two databases, each with good sources. Nothing fixes the question before the search either, so it can drift towards what was easy to find.

What a project has today covers part of this:
- `ARCHITECTURE.md` holds the layers, invariants and high-risk paths [verified: kit/templates/architecture.md:5-28]. The layer table is checked against imports; the choice of database, ORM or queue is not recorded there.
- `dep-diff` asks that a new dependency is declared, not that it fits a decision already made [verified: kit/scripts/ci_dep_diff.js:2-4].
- The decision template has Context, Decision, Alternatives rejected and Consequences, and no check reads whether two decisions contradict each other [verified: kit/templates/decision.md:5-15].
- `architecture/model.yaml`, named in OPERATING-MODEL §7 as the source of truth, is roadmap step 9 and is not built.

## Decision

1. **One file, written once.** `/zi-platform` learns the system (code, schema, infrastructure, past decisions, then an interview for what those cannot tell), and drafts `docs/platform/PLATFORM.draft.md`: purpose, inventory, needs in priority order, whether the architecture fits each need, rules, checks, open questions. Every need carries a source; a guess is not one.
   - *The real data.* Files show the shape of data, not the data. `kit platform profile` prints read-only queries that only count (rows, growth, blanks, repeats); the owner runs them and pastes the counts. The kit never connects to a production database.
   - *What to ask.* `references/data-systems.md` is a checklist of questions by topic, in the kit's own words, after the subject areas of Kleppmann's *Designing Data-Intensive Applications*. It decides what is asked, never what is true: it is not accepted as evidence about this system.
   - *Numbers the owner does not have.* An agent that did not write the draft proposes values with their source and, where it can, measures the stack at those sizes. A proposal is marked `[proposed: …]` and cannot be approved: the owner accepts or changes it first.
   - *The thinking.* `docs/platform/REASONING.md` goes with the draft, for an owner who is not a developer: which kind of product this is and by which traits, the system drawn as it is and as recommended, each decision with its options, its second effects and its cost, every area it touches, the questions and who answered them, and a checklist with proof. `kit platform reasoning` checks that it is complete and matches the draft, and approval is refused without it. It judges eighteen parts of the system, from screens and language to backup and cost, against the stage the product must reach, so the review is of the whole platform and not of its database. A change needs proof from outside the writer's opinion, and an agent that did not write the design attacks it before the owner sees it. A script can prove that a second step was written, not that it is right.
2. **Only the owner approves.** `kit platform approve --by <name>` turns the draft into `PLATFORM.md` and writes `platform.lock.json`: the revision, the file's hash, who approved it and when, a snapshot of packages, schema and infrastructure, and the violations accepted at that time. The skill cannot be started by Claude (`disable-model-invocation`), the command is behind an ask rule and denied to lanes, and the skill tells the owner to type it.
3. **Each rule says who enforces it.** `script`: a check with one of five kinds (`forbid-dependency`, `require-dependency`, `forbid-import`, `forbid-pattern`, `require-pattern`). `review`: the reviewer agent reads the diff against it. No rule is presented as blocked when nothing blocks it.
4. **Code.** `kit platform check` runs at an agent's `git commit` (guard-bash), in `kit lane gate`, and in CI (`ci_platform.js`). `kit platform install-hook` adds it to git's own pre-commit for commits made by hand. Violations that existed at approval are a baseline that may only shrink, as 0011 does for coverage: CI compares with the base, so debt already fixed there cannot come back.
5. **Research.** A brief (`docs/research/briefs/<slug>.md`) fixes the question in named slots, the objectives, the priorities and the search plan, and is locked before any search. The research file names the platform revision, the brief and the one question it answers, checks every option against the rules, and may adopt only an option within them. An option that breaks a rule is reported.
6. **Decisions.** A decision record added or changed after approval lists the rules it follows under `## Platform rules`. One that breaks a rule is refused.
7. **Change.** A re-run of `/zi-platform` compares the snapshot with the system (`kit platform drift`), proposes changes with evidence, and leaves everything else as it was. Drift is reported, never blocking: a new table is normal work.
8. **Opt-in.** Without an approved `PLATFORM.md` every check passes and says so. Existing projects change nothing until their owner runs the skill.

How the brief answers the four questions in the owner's design:

| Question | Answer |
|---|---|
| How to keep the question from changing after the results are seen | the brief is locked by its hash; a change needs a dated reason, and research done under the old text is refused |
| How to define the objectives in advance | each objective says `Decided when:`, before the search |
| Are the questions clear, too narrow or too broad | fixed slots; one question each, serving one or two objectives; every objective covered |
| How not to search for the wrong thing when the question is right | a search plan, each query tied to its question and sharing its words, read against it before the lock |

The method follows how systematic reviews work: a question in fixed elements (PICO), a protocol written first with dated amendments (PRISMA-P), and a check of the search against the question (PRESS).

## Relation to ARCHITECTURE.md and model.yaml

- `ARCHITECTURE.md` keeps the layers and who may import whom. `PLATFORM.md` holds what the system is built on, what it needs and what is settled. Neither repeats the other.
- Roadmap step 9 (`architecture/model.yaml`: components, entry points, allowed libraries per component, owners) is still to come and is not replaced. When it is built, library rules tied to a component move there and the platform file keeps the rules for the whole system; a rule lives in one of the two.

## What this does not do

- **`review` rules block nothing by themselves.** They depend on the reviewer and the owner reading the diff.
- **The scan reads a Prisma schema or SQL migrations.** Tables defined only in code (a Drizzle or Django schema with no SQL migration in the repository) are not seen, and partial or multi-column unique rules are not tracked.
- **Pattern and import checks read text.** A package loaded under a computed name, or a wrapper published under another name, can get past them. A forbidden pattern also matches inside comments and strings. An import in JavaScript or TypeScript does not when the comment or string is on its own line; in a multi-line template, a regular expression or a Python docstring it is reported although it is only text. A few dense one-line forms (an import between two apostrophes of JSX text, after a regular expression holding `//`) are missed.
- **A decision record is checked for what it says about itself.** One that breaks a rule while claiming to follow it passes the script; the reviewer and the owner have to notice. A forbidden package under `## New dependencies` is caught either way, and so is the code.
- **The commit check looks before the command runs.** It reads the files as they stand, for what is staged or named by `git add` in the same line; a line that writes a file and commits it at once is caught by the gate and CI instead, and so is a commit made inside `bash -c`, by `find -exec git add`, or with `--interactive` or `--pathspec-from-file`. After an approval pull request is committed, `kit validate_docs` run by hand on its research compares with HEAD and refuses what CI accepts; pass `--base main`.
- **The search check compares words.** Whether a search is a good one is a judgement, made by the session and the owner before the lock.
- **The owner's machine is not a wall.** The guards stop the plain ways to write the approved files or to run `approve` in disguise. A script an agent writes could still write both the file and a matching lock: the hash proves that the two agree, not who wrote them. CI is the stronger check: a lane's branch may not change either file. Outside a lane, a new revision reaches `main` only through a merge the owner says yes to, so the owner has to read that pull request.
- **A brief's lock is a record in the repository**, so it shows a changed question and its reason; it does not prove that nobody searched before locking.

## Alternatives rejected

- Put the rules in `CLAUDE.md`: text an agent may read and ignore (0002), with no approval and no check.
- Build `model.yaml` now and put everything in it: step 9 is larger, and needs, priorities and fit are not about components.
- One decision record per rule: the rules in force would be spread over many files, some superseded, and a researcher would have to work out which count.
- Block on drift: every schema change would stop CI, and people would approve revisions without reading them.
- Let the researcher propose a rule change: the agent that gains from a looser rule would be the one asking for it.

## Consequences

Easier: research is judged by the same priorities each time; a settled choice stays settled; a migration starts from what the new system must satisfy.

Harder: the first run takes the owner's time, and a decision that breaks a rule needs a new revision first. Every research question needs a locked brief once rules are approved. A 24th skill, two scripts and two templates to maintain. Projects get the checks with `/zi-bootstrap --upgrade`.

Planted faults 74–78.

## Approval

Not approved yet. Approved by: — on — at —
