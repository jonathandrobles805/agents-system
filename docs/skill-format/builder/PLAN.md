# Skill creator: the plan

The one plan for the micro pipeline that builds the kit's skills and agents. It replaces the earlier
drafts `skill-builder-plan.md` and `skill-builder-structure.md` (never in the repo).

Status (2026-12-01): **waiting for the owner's decisions in section 9**. No file content and no code yet.
A box is ticked only after the owner approves it. Revised the same day after four independent reviews
(Anthropic's best practices, Claude Code's skills and sub-agents pages, the repo's facts, the plan's own
consistency); what changed is in section 10.

## 1. Goal and scope

**Goal.** One pipeline that builds or rewrites any of the 14 kit skills (the S10 list: 13 built, plus
zi-quick, not built yet) and 8 kit agents to the same standard, so the owner stops re-explaining the
rules and every piece comes out equally strong.

**Why pieces come out uneven today.**
- The rules are given in chat each time and fade. After compaction Claude Code keeps the first 5,000
  tokens of each invoked skill, all re-attached skills share 25,000, and older ones can be dropped
  entirely [CC: Skill content lifecycle].
- Some rules are only prose. check.js enforces the `(auto)` items; the `(review)` items depend on the
  author. Leftover context from writing a skill "will mask gaps in the written instructions", so it is
  tested in a fresh session [CC: Evaluate and iterate on a skill]; one instance writes a skill and
  another tests it in real tasks [BP: Claude A / Claude B].
- There is no piece to copy. "Examples convey the desired style and level of detail to Claude more
  clearly than descriptions alone" [BP: Examples pattern].
- Evidence (check.sh on 97d37ca): zi-start (with 2 TODOs), zi-run and zi-research pass; 11 skills and
  8 agents are "not yet rewritten". zi-research's recorded evals
  (evals/results/zi-research.2026-11-30.json): every model failed at least one case on the Output
  block; other failures were the skill not loading and a fixture defect.

**In scope.** A new or rewritten skill or agent, its eval cases, any script it bundles, its records.
**Not in scope.** Running evals (the owner runs them; see decision 12); merging; changing `kit/scripts`
(a future.md line instead); domain skills.

**What the pipeline proves.** Without an eval run it proves only that a piece passes the gate and an
independent review. BP's method also measures a baseline without the skill and iterates against it;
decision 12 settles whether an eval result is required before Stop 3.

**What justifies the pipeline.** BP: "You don't need special system prompts or a 'writing skills'
skill to get Claude to help create Skills." So this pipeline does not teach format. It adds the house
rules, the script checks, the craft study and the independent review.

## 2. Sources

BP = platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices.
CC = code.claude.com/docs/en/skills.
SA = code.claude.com/docs/en/sub-agents.

- **Read in full:** BP (and re-checked against a Haiku agent's list of 102 quoted rules, and again by a
  reviewer on 2026-12-01); CC and SA in full as raw markdown by a reviewer on 2026-12-01; Anthropic's
  skill-creator SKILL.md; in the repo: checklist.md, check.js, check.sh, gen_registry.js, decisions
  S1–S10, context.md, future.md, anthropic-guide.md, add-remove/README.md, the evals and results,
  zi-start, zi-run, zi-research, researcher.md, zi-new-skill, skill-development.json,
  research/gpt-researcher/summary.md, research/zi-research-gaps/plan.md.
- **Reported by Haiku agents with path:line, not re-checked:** assafelovic/gpt-researcher `.claude/` at
  38bfe68; zazencodes/zazencodes-season-3 at 7704596.
- **Not read yet:** the other 11 skills and 7 agents; how lane.js refuses skill-development (only
  zi-new-skill/SKILL.md:3, :16 says it does); code.claude.com/docs/en/hooks (the stop-hook loop risk);
  the owner's four OWASP files (outside the repo); 13 of the 15 research notes (headings only).

What BP does not cover (from CC, SA or my design): agents, the orchestrator, the stops, `VERDICT:` lines.

## 3. Architecture

**Standalone first, integrated later.** The big pipeline cannot build the pieces it depends on. So the
skill creator runs by hand first, finishes the pieces in pipeline order (researcher, zi-plan, planner,
reviewer, zi-review, then the work types), and later plugs into the kit's `skill-development` work type
(kit/workflows/skill-development.json). That work type does not match one to one:

| skill-development | This pipeline |
|---|---|
| start | intake, Stop 1 (no human stage there) |
| research + plan (researcher; skill-smith) | spec |
| approve (human) | Stop 2 |
| lane | none: the branch and worktree are made by hand |
| build (skill-smith) | script, build, gate |
| review (the kit's reviewer) | review (piece-reviewer) |
| wait-merge (human) | approve (an agent), close, Stop 3 |
| done | none |

It also names one agent (`skill-smith`) where this plan has six, and it covers "a new or changed kit
skill", not agents. Integrating needs a change to the work type, which is a kit change (decision 14).

**Where it lives: `.claude/` in the repo.** It is a tool for building the kit, not something users
install (install.sh:45-48 links every `kit/skills/*/` except `domains` and `workflows` into
`~/.claude/skills`), and a `.md` reference file under `kit/skills/` breaks 6 tests
(add-remove/README.md:30). No `.claude/` exists in the repo yet.

What loads where [CC: Load skills in monorepos; Resolve skills that share a name]:
- A worktree with no `.claude/skills` at its root loads the main checkout's project skills, so every
  `skill/<piece>` branch is cut from a branch that already holds `.claude/`.
- Personal skills win over project skills, and `~/.claude/skills/zi-*` link into the main checkout. A
  draft in a piece's worktree is never what `/zi-...` runs; step D and any eval of a draft load the
  worktree copy explicitly.

**Branch and worktree.** Branch `skill/builder` from `docs/skill-format`, in its own worktree
(`agents-system-builder`), merged back into `docs/skill-format` first. Each piece then gets its own
branch `skill/<piece>` and worktree. Pieces merge one at a time; registry.md and architecture.json are
regenerated on the piece's branch at close (stage 8), just before the merge, never resolved by hand.

**Files: 15, in 3 levels.** Counted: the files below. Not counted: builder.js's test file
(`scripts/builder.test.js`, next to the script) and each piece's records (section 4, "Records").
```
.claude/
├── skills/
│   ├── building-kit-pieces/           SKILL 1: the orchestrator
│   │   ├── SKILL.md                   file 1
│   │   └── scripts/builder.js         file 2
│   └── authoring-kit-pieces/          SKILL 2: the knowledge
│       ├── SKILL.md                   file 3
│       ├── reference/method.md        file 4
│       ├── reference/skill.md         file 5   (holds the skill template)
│       ├── reference/agent.md         file 6   (holds the agent template)
│       ├── reference/script.md        file 7
│       ├── reference/quality.md       file 8
│       └── assets/brief.template.json file 9
└── agents/                            files 10–15
    ├── piece-intake.md
    ├── piece-spec-writer.md
    ├── piece-script-writer.md
    ├── piece-builder.md
    ├── piece-reviewer.md
    └── piece-approver.md
```

**Reused, not new.**
| File | Role |
|---|---|
| docs/skill-format/checklist.md | the standard; linked, never copied |
| docs/skill-format/check.sh → check.js | the gate (plus the tests of any script written) |
| docs/skill-format/gen_registry.js, registry.md | regenerated at close |
| docs/skill-format/context.md, future.md, decisions.md | one `· Done:` line; gaps found; changes to the standard only by an S-decision |
| docs/skill-format/evals/<piece>.json | the piece's eval cases |
| npm run architecture:update / :check | after any frontmatter change |

**Limits (a change needs an owner decision).**
- 15 files, 3 levels, counted as above. Nothing is added without removing something.
- Each SKILL.md under 200 lines. Reason: at the 100-character line cap that is about 5,000 tokens, the
  part of a skill kept after compaction (an estimate; measured in step D). BP's own limit is 500.
- Each reference file under 150 lines (a table of contents over 100, as BP asks); each agent file under
  80. Both are house choices with no source; the owner confirms them in decision 1.
- Links: each reference file is linked directly from its SKILL.md [BP: one level deep]. Agents and
  reference files may name checklist.md and sections of skill 2's reference files; no file is reached
  only through another file.
- Every reference section opens with **Read:** (exact source) and **Show:** (one good, one bad real example).
- No rule that checklist.md or check.js already holds is written again.

## 4. Stages and the human's stops

| # | Stage | Who acts | Writes | Human stop |
|---|---|---|---|---|
| 1 | intake | piece-intake | card.json | **Stop 1**: accept, or answer NEEDS-INFO, or accept a REJECT |
| 2 | spec | piece-spec-writer | brief.json, evals/<piece>.json | **Stop 2**: decide each craft row; approve the brief and its eval cases |
| 3 | script (only if the brief lists one) | piece-script-writer | the scripts and their tests | |
| 4 | build | piece-builder | the piece | |
| 5 | gate | `builder.js gate` | gate.txt | |
| 6 | review | piece-reviewer | review.md | |
| 7 | approve | piece-approver | approval.md | |
| 8 | close | `builder.js close` | registry.md, architecture.json | **Stop 3**: merge, changes, or stop (the owner merges) |

**Transitions** (builder.js implements this table and nothing else):
| Stage · result | Next |
|---|---|
| intake · ACCEPT | Stop 1, then spec |
| intake · NEEDS-INFO | Stop 1: the owner answers; intake runs again with the answer |
| intake · REJECT | Stop 1: the owner ends the piece, or overrules with a reason and intake runs again |
| spec · brief fails `builder.js brief` | spec again (at most 2 rounds), then Stop 2 with the failures |
| Stop 2 · approved | script if the brief lists one, else build |
| gate · FAIL | back to the owner of the failing file: script or its tests → script writer; the piece → builder; at most 3 rounds |
| gate · FAIL after round 3 | approve, which says NEEDS-HUMAN |
| review · CHANGES (first) | build with the report only, then gate, then review again |
| review · CHANGES (second) | approve, which says NEEDS-HUMAN |
| review · PASS | approve |
| approve · MERGE or NEEDS-HUMAN | close, then Stop 3 showing the note |
| Stop 3 · changes | spec if the brief changes, else build; rounds start again |
| Stop 3 · stop | the branch stays; state.json records why |

**Records** (one writer each; not counted in the 15 files): `docs/skill-format/briefs/<piece>/`
(decision 11) holds card.json (piece-intake), brief.json (piece-spec-writer), state.json (builder.js
only: stage, rounds, verdicts, the owner's craft decisions and approvals), gate.txt (builder.js),
review.md (piece-reviewer), approval.md (piece-approver).

**How the orchestrator runs it** [SA; CC]:
- A subagent spawned from the main conversation runs in the background, and its result arrives as a
  notification in a later turn [SA: Which subagents run in the background]. The loop is: run `next`,
  spawn, end the turn, continue on the notification.
- No subagent has `AskUserQuestion` [SA: Available tools]. Every question for the owner goes in the
  agent's output; the orchestrator asks it at the stop.
- A skill's `allowed-tools` grant "clears when you send your next message" [CC: Pre-approve tools for
  a skill]. After every stop, Resume re-invokes the skill, which also restores its full content after
  compaction [CC: Claude stops following a skill].

Basis. From sources: impact first (context.md), agreeing every value (zi-start), evaluations before the
draft (BP), a reviewer who is not the author (checklist.md:84), testing in a fresh session (CC), the
close steps (checklist.md). My design: the records, the fixed first lines, the approver, the number of
stops, the transitions.

## 5. Order of work

- [ ] 0. Owner decisions (section 9)
- [ ] A. Reading: the other 11 skills and 7 agents; lane.js's refusal; the hooks page
- [ ] B. Matrix of all 22 pieces (who starts it, asks the human, spawns agents, runs scripts, writes
      files, cannot be undone, loops, output) → skill types (feeds 4.5 below)
- [ ] C. Checker fixes, one commit each:
  - [ ] check.js checks only commands starting `kit|git|gh|cd|bash` or `"${CLAUDE_SKILL_DIR}/`
        (check.js:163): `cp` in zi-run:89 and `node` in zi-research:88 are never checked
  - [ ] check.js:125 says "9 skills"; the list (check.js:12-15) has 14
  - [ ] gen_registry.js `KEPT` (:11) lists 8 names; add the 5 S10 skills (13; zi-quick stays under
        "Skill to build", :52)
  - [ ] zi-start: `gh auth status` (:10) and `kit lane agent-for` (:106) are not in allowed-tools (:5)
  - [ ] no script check for "file references one level deep" (checklist.md:70, BP checklist)
  - [ ] no check for a `Requires:` line (checklist.md:21)
  - [ ] no cap on `description` + `when_to_use` at 1,536 characters, the listing limit [CC: frontmatter]
  - [ ] agent frontmatter: unknown or misspelled fields are ignored without error [SA: Frontmatter
        reference]; check them against the documented list
  - [ ] check.js scope: it checks only its SKILLS and AGENTS lists and requires `^zi-` names; add the
        pipeline's own `.claude/` files with their own name rule
  - [ ] the fixed first line of every kit skill's Output block (if decision 10 says yes)
- [ ] 1. File 3, frontmatter and Rules only · 2. File 4 · 3. File 9 · 4. File 5 · 5. Files 7, 8 ·
      6. File 6 · 7. File 2 and its tests · 8. Files 10–15 · 9. File 1, and File 3's Vocabulary and
      Reference
- [ ] D. First real run on one piece, with the draft loaded from its worktree (section 3); record which
      files each agent read and each SKILL.md's size in tokens; cut a file never read
- [ ] E. inventory.md: one row per piece (kind, status, evals file, last eval result, first real use
      and what changed after it, open future.md lines)

## 6. Files and their sections

### SKILL 1: `building-kit-pieces` (the orchestrator)

**File 1. `SKILL.md`.** Runs the pipeline: asks the script for the next stage, spawns that agent, stops
for the owner. Writes nothing itself except through `builder.js record` (the role zi-run has in the kit).
- [ ] 1.1 Frontmatter and header (`Requires:`, `Run: $ARGUMENTS`); `disable-model-invocation: true`
      ("for workflows with side effects" [CC: Control who invokes a skill]); `allowed-tools` with the
      builder.js grant (7.4)
- [ ] 1.2 `## Rules`, the most important first [CC: Claude stops following a skill]: orchestrate only;
      the script decides the stage; spawn only the agent named; relay every refusal; the owner's
      decisions only on their yes; never merge. Which of these also become hooks: decision 13
- [ ] 1.3 `## Workflow`: the loop as a copy-and-tick list (run `next`, spawn, end the turn, continue on
      the notification), with the stage table
- [ ] 1.4 `## Steps`: one `###` per stage (8): the exact command, the agent and its instruction, what to
      show the owner, the transition on each result (section 4), `builder.js record` at the end
- [ ] 1.5 `## Resume`: re-invoke the skill after every stop, then `next`
- [ ] 1.6 `## Output` (the exact block at every stop) and `## Example`

**File 2. `scripts/builder.js`.** The fixed work and the state, so no agent guesses the stage or skips a
check. Node built-ins only.
- [ ] 2.1 Header comment: usage, output, exit codes; constants with reasons; errors as
      `<what failed>. Fix: <what to do>`
- [ ] 2.2 `next <piece>`: the one stage and agent to run, from state.json and the transition table, or
      a refusal with its reason
- [ ] 2.3 `impact <piece>`: registry entry, files that name it, sibling descriptions, the card's sources
- [ ] 2.4 `brief <piece>`: required fields; everything named exists; every value has a source and every
      quoted line is in that file; at least 3 eval cases, one per observed gap (8.1)
- [ ] 2.5 `gate <piece>`: check.sh and the tests of any script written; writes gate.txt
- [ ] 2.6 `verdict <report>`: the fixed first line; every cited path:line exists
- [ ] 2.7 `record <piece> <stage> <result>`: the only writer of state.json (results, rounds, the owner's
      craft decisions and approvals)
- [ ] 2.8 `close <piece>`: re-checks gate.txt is current, then gen_registry, architecture:update,
      check.sh in order; stops at the first failure
- [ ] 2.9 Its tests (`scripts/builder.test.js`)

### SKILL 2: `authoring-kit-pieces` (the knowledge)

**File 3. `SKILL.md`.** What every agent must share and nothing more. Preloaded into each agent.
- [ ] 3.1 Frontmatter: `user-invocable: false` ("background knowledge" [CC: Control who invokes a
      skill]), never `disable-model-invocation` ("You can't preload skills that set
      disable-model-invocation: true" [SA: Preload skills into subagents]). Preloading injects SKILL.md
      only; agents still Read the reference files they need
- [ ] 3.2 Vocabulary: piece, card, craft table, brief, gate, verdict (written last, step 9)
- [ ] 3.3 `## Rules`: a claim needs a source; say what was not read; fixed work goes to scripts; one writer
      per file; checklist.md is the standard and is read in full
- [ ] 3.4 `## Reference`: which agent reads which file, each with its "read when" (written last, step 9)

**File 4. `reference/method.md`.** Format does not make a strong skill. How to work with evidence and
capture what each skill uniquely teaches. Read by the spec writer and the reviewer.
- [ ] 4.1 Read when; why the kit has skills, in five lines (**the owner writes or approves**)
- [ ] 4.2 Evidence rules: `path:lines @ commit` or a named doc section; list what was not read
- [ ] 4.3 The craft study, seven steps: scope → trace (every claim cited) → re-check → coverage →
      compare table (their practice · ours · gap · risk · decision) → order rule (measure, then script
      checks, then agent checks) → rejected with reason
- [ ] 4.4 Three worked examples (situation → what was done → why): a tool returned a summary, not the page;
      an agent's file contradicted its skill; a finished-looking skill failed its evals
- [ ] 4.5 Skill types and what each adds (**blocked: step B**)

**File 5. `reference/skill.md`.** The house shape of a kit skill. Read by the builder when the piece is a
skill. Format rules stay in checklist.md.
- [ ] 5.1 Read when; the standard is checklist.md (link, not a copy)
- [ ] 5.2 The template block: frontmatter, title, Requires, Run, Rules, Workflow, Steps, Output ("ALWAYS
      end with exactly this block; nothing after it"), Example, optional Gotchas. Only what the piece
      needs: BP asks for "just enough content to address the gaps"
- [ ] 5.3 Where the craft goes: adopted rows become Rules, one worked Example, the Gotchas table
- [ ] 5.4 The piece to copy and what to copy from it; Show: good vs bad

**File 6. `reference/agent.md`.** The house shape of a kit agent. The fields are settled by SA; the house
choices per agent wait for steps A and B.
- [ ] 6.1 Read when; frontmatter fields [SA: Frontmatter reference]: only `name` and `description` are
      required; camelCase; unknown fields are ignored silently. House choices: `tools` without `Agent`
      (a type list in `Agent(...)` is ignored, so it cannot be limited) and without `AskUserQuestion`;
      `skills: [authoring-kit-pieces]`; `omitClaudeMd: true` for the reviewer and approver; never
      `isolation: worktree` (it branches from the default branch, not `docs/skill-format`)
- [ ] 6.2 The template block: role line, inputs, rules, output
- [ ] 6.3 Agreement with the skill that spawns it. Hooks: `Stop` in agent frontmatter becomes
      `SubagentStop`; frontmatter hooks are skipped until the folder is trusted and in `-p` sessions
      [SA: Hooks in subagent frontmatter], so nothing depends on them alone. The stop-hook loop risk:
      from the hooks page (not read yet, step A)
- [ ] 6.4 The piece to copy; Show: good vs bad

**File 7. `reference/script.md`.** How to generate a script. Read by the script writer; by the spec
writer to decide whether one is needed.
- [ ] 7.1 Read when; when a script is required; bundled, or a kit command (then a future.md line only)
- [ ] 7.2 Generating it, in order: contract → error messages → constants with reasons → the work →
      tests (who writes the tests: decision 3)
- [ ] 7.3 The skeleton block
- [ ] 7.4 How the skill calls it: "Run", the exact command, and the grant in the same text, e.g.
      `Bash(node "${CLAUDE_SKILL_DIR}/scripts/builder.js" *)` [CC: Available string substitutions].
      `${CLAUDE_SKILL_DIR}` is substituted only in a skill's body and its allowed-tools, so agents use
      the repo-relative path and a project allow rule. Safety for network and files
- [ ] 7.5 The piece to copy (fetch.js); Show: good vs bad

**File 8. `reference/quality.md`.** How a piece is proved. Read by the spec writer (eval cases) and the
reviewer (items to grade).
- [ ] 8.1 Read when; eval cases first. Triggering: trigger, no-trigger (a sibling's request), ambiguous.
      Behaviour: at least one case per gap observed when the task is run without the skill [BP: Build
      evaluations first]. `expected` is observable and ends with the Output block; `baseline` is the same
      query in a fresh session with the skill off (`skillOverrides`) [CC: Evaluate and iterate on a
      skill]; the JSON shape
- [ ] 8.2 Format review: the `(review)` items of checklist.md and BP's checklist (section 7), plus BP
      rules no checklist holds: only context Claude lacks; degrees of freedom matched to fragility; a
      default, not a list of options; MCP tools as `ServerName:tool_name`; descriptive file names;
      whether a file is to be run or read
- [ ] 8.3 Craft review: the brief's adopted rows are the items; a security review when the card says high risk
- [ ] 8.4 Report format: first line `VERDICT: PASS` or `VERDICT: CHANGES`, then item · result · path:line

**File 9. `assets/brief.template.json`.** The templates of card.json and brief.json; builder.js owns the
shape of state.json.
- [ ] 9.1 Card: purpose, place, type, sources to read
- [ ] 9.2 Craft table: each row with its source (the owner's decision is recorded in state.json)
- [ ] 9.3 Brief: triggers and "not for"; inputs, outputs; steps, each marked script / judgement / human;
      commands, agents and scripts (with contracts); never-do list and stops
- [ ] 9.4 Eval cases (3–5), as 8.1
- [ ] 9.5 Source of every value: asked, read (path:lines), or computed

### AGENTS (files 10–15)

Each file has the same seven parts: frontmatter (6.1), role line, inputs, read, rules, output with a
fixed first line, never. One box per agent. No agent asks the owner anything; a question goes in its
output for the orchestrator.

| ✓ | Agent | Why | Writes | Reads | First line of its output | Never |
|---|---|---|---|---|---|---|
| [ ] | 10 piece-intake | stops work that should not start | card.json | `builder.js impact`, registry, decisions, future, the old piece | `DECISION: ACCEPT / NEEDS-INFO / REJECT` + why | write a brief or draft |
| [ ] | 11 piece-spec-writer | decides what the piece teaches and does, and how it is tested | brief.json, evals/<piece>.json | method.md, quality.md 8.1, script.md 7.1, the card's sources | brief passes `builder.js brief` | decide a craft row for the owner; draft |
| [ ] | 12 piece-script-writer | fixed work belongs in a script | the scripts the brief lists (and their tests, if decision 3 says so) | script.md; on a retry gate.txt only | one line per script with its command | write kit/scripts; edit the skill |
| [ ] | 13 piece-builder | drafts from the approved brief only, to pass its eval cases | the piece | skill.md or agent.md, the piece to copy; on a retry gate.txt or review.md only | one line when done | change the brief; add an unadopted rule; run evals |
| [ ] | 14 piece-reviewer | the author cannot grade its own work | review.md | quality.md 8.2–8.4, method.md 4.2, checklist.md; the piece and brief only | `VERDICT: PASS / CHANGES` | edit a file; pass what it could not check |
| [ ] | 15 piece-approver | one summary of what is left for the owner | approval.md | brief.json, gate.txt, review.md | `DECISION: MERGE / NEEDS-HUMAN` + why | merge; override a FAIL |

## 7. Anthropic's "Checklist for effective Skills": where each item is enforced

BP's 22 items, verbatim. They apply to every piece the pipeline writes and to the pipeline's own files.
check.js does not yet cover the `.claude/` files (step C); until then the reviewer grades every row for
them, and the owner reviews files 1–15, which no piece-reviewer sees.

| BP item | Enforced by |
|---|---|
| **Core quality** | |
| Description is specific and includes key terms | reviewer; the trigger eval cases |
| Description includes both what the Skill does and when to use it | check.js (when, :139; "Not for", :143); reviewer (what) |
| `SKILL.md` body is under 500 lines | check.js (:177) |
| Additional details are in separate files (if needed) | reviewer |
| No time-sensitive information (or in "old patterns" section) | check.js (:188), stricter: no "old patterns" exception |
| Consistent terminology throughout | check.js ('feature' only, :181); reviewer |
| Examples are concrete, not abstract | check.js (Example present only, :171); reviewer |
| File references are one level deep | reviewer; a check.js rule to add (step C) |
| Progressive disclosure used appropriately | reviewer |
| Workflows have clear steps | check.js (a Workflow checklist if present, :174-175); reviewer |
| **Code and scripts** | |
| Scripts solve problems rather than defer to Claude | reviewer (when a script is written) |
| Error handling is explicit and helpful | reviewer (when a script is written) |
| No "voodoo constants" (all values justified) | reviewer (when a script is written) |
| Required packages listed in instructions and verified as available | reviewer; a check.js rule for `Requires:` to add (step C) |
| Scripts have clear documentation | reviewer (when a script is written) |
| No Windows-style paths (all forward slashes) | check.js (:192) |
| Validation/verification steps for critical operations | reviewer: the piece has them for its own critical operations (every piece) |
| Feedback loops included for quality-critical tasks | reviewer: the piece has them (every piece; BP's first example has no code) |
| **Testing** | |
| At least three evaluations created | spec stage; `builder.js brief`; check.js (:112, skills only, not agents) |
| Tested with Haiku, Sonnet, and Opus | the owner's eval run, outside the pipeline (decision 12) |
| Tested with real usage scenarios | step D; each piece's first real use, recorded in inventory.md |
| Team feedback incorporated (if applicable) | the owner's feedback after real use, recorded in inventory.md |

The pipeline's own gate and gate loop (section 4) check the pipeline; they do not satisfy the two
validation and feedback rows for a piece.

House choice: the repo's eval fields are `type`, `query`, `expected`, `baseline`. BP's example uses
`skills`, `query`, `files`, `expected_behavior`, and skill-creator has its own `evals/evals.json` ("The
two formats aren't interchangeable" [CC: Evaluate and iterate on a skill]). The repo's format matches
neither.

## 8. From the reference repos (proposed)
- A fixed first line on output, checked by a script (zazencodes: `VERDICT:` read by regex). Used above for
  the agents; proposed also for every kit skill's Output block, as a check.js rule.
- One script owns the state; refusals name the cause (zazencodes `bin/job`). Used: `builder.js`.
- A Gotchas table of mistake → correct form (gpt-researcher). Optional in the skill template.
- A table of contents on every reference file; a router SKILL.md (gpt-researcher). Used.

## 9. Owner decisions (nothing is written before these)
1. The 15-file list and what is not counted, the limits and their reasons (the 150 and 80 have none),
   the location `.claude/` and the names (BP suggests gerund names; the kit's are `zi-` names).
2. S9 asks for approval part by part. Either a stop per part inside build, or a new S11 that amends S9
   for pipeline-built pieces and keeps three stops.
3. Who writes a script's tests: the kit's tester agent (a new stage and agent), or the script writer.
4. The reviewer's model, and when a second reviewer is added.
5. Keep the approver as an agent, or the owner does that step (14 files).
6. Who commits at each stage and who merges (today only the owner merges).
7. The piece to copy: zi-start now, or zi-research after its Output block is fixed.
8. inventory.md: generated by gen_registry.js, or kept by hand.
9. Order of work as in section 5: checker fixes (step C) before the files.
10. The fixed first line on every kit skill's Output block, and the Gotchas table (section 8).
11. Where the records are kept: proposed `docs/skill-format/briefs/<piece>/`.
12. Running evals: an owner eval run (baseline and Haiku, Sonnet, Opus) before Stop 3 with its result
    in state.json, or keep evals out and narrow the goal to "passes the gate and an independent review".
    checklist.md:85 asks for the last eval date and result in the registry; say how close treats none.
13. Which rules become hooks in `.claude/settings.json` (e.g. block `gh pr merge`; block a write outside
    an agent's role), since a rule that must always hold belongs in a hook [CC: Claude stops following
    a skill]; the rest stay prose, with the reason.
14. Integrating with skill-development: change the work type (a kit change: stages, six agents, agents
    as pieces) or run the six agents inside one `skill-smith`.

## 10. Changes after review (2026-12-01)

Four independent reviewers read this plan; these are the errors they found and the fixes made.
- **Citations.** "Claude follows examples more closely than rules" is not in BP; replaced with its
  words. BP and CC never ask for a reviewer who is not the author; that is checklist.md:84. CC's section
  is "Evaluate and iterate on a skill". The compaction claim now gives both limits.
- **Repo facts.** check.js:159 → :163; KEPT grows to 13, not 14 (zi-quick is not built); "14 skills"
  explained; zi-research's eval failures described as recorded; 13 of 15 research notes unread, not 11;
  the two replaced drafts are not in the repo.
- **Section 7.** Items copied verbatim. check.js was named for `Requires:` (it has no such check), for
  "what it does" and for concreteness (it checks presence only); the validation and feedback rows were
  given to the pipeline's gate, which does not check the piece; check.js does not cover `.claude/`.
- **Consistency.** The brief had four writers; now one file per writer and `builder.js record`. Added
  the `gate` command, the transition table, gate retries routed to the file's owner, close before Stop
  3. The file count, the linking rule and the line limits no longer contradict later sections. File 3's
  Vocabulary and Reference move to the end of the order.
- **Claude Code and sub-agents.** The sub-agents page is read; agent fields unblocked. Added: agents run
  in the background, cannot ask the owner, and cannot be limited in what they spawn; the skill grant
  clears at each stop (Resume re-invokes); preload injects SKILL.md only; hooks are skipped in untrusted
  and `-p` sessions; worktrees and personal skills change which copy loads.
- **New owner decisions.** 12 (evals), 13 (hooks), 14 (integration); 2 now names S9.
