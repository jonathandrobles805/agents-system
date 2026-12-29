# Platform Architect (`/zi-platform`): Build Plan

Version: 2.2
Status: Approved
Approved by: Robles ("New direction. Precision is good (96%). The remaining problem is completeness. ... Do not ask me to approve each fix.")
Approved on: 2026-12-17

## Contents

1. How this plan stays fixed
2. What we are building
3. The owner's rules
4. Second-order thinking
5. Settled decisions
6. The skill's files
7. The files each project gets
8. Every diagram box, step by step
9. How enforcement works
10. Build stages
11. Skill quality rules
12. Needed from the owner
13. Change log

---

## 1. How this plan stays fixed

1. **The owner's rules in section 3 come first.** If any other part of this plan, the code or a chat disagrees with them, the rules win.
2. Once approved, this file is the only plan.
3. Read this file before any work. State the current stage, the files to be touched and the rules that apply.
4. Answer the six questions in section 4 before building anything.
5. Build only the current stage. Do not start the next one until every "Done when" item passes.
6. Any file may be added, changed, renamed or removed when the work needs it. The file list in section 6 describes the skill as it is; it is not a limit. The regression suite and a fresh audit decide whether the work is done, and fixes do not wait for the owner's yes.
7. If the direction itself turns out to be wrong, stop, explain the problem, propose one change, and wait for the owner's yes.
8. An approved change goes in the change log, the affected section is updated, and the version number goes up.
9. Do only what the owner asked for. New ideas are suggested, never built without a yes.

Ticking a box in section 10 is progress, not a change to the plan.

To make Claude Code follow this, keep `PLAN.md` at the top of the repository and put this in `CLAUDE.md` beside it:

```markdown
Read PLAN.md before doing any work. The owner's rules in section 3 come first.
Answer the six questions in section 4 before building anything.
Follow the current stage exactly. Do not change the plan without the
owner's approval and a change log entry.
```

## 2. What we are building

An AI architect that understands a project and its creator's vision, designs the correct architecture, and enforces it for life.

```text
 Read the project -> Ask the owner -> Design -> Challenge -> Owner approves -> Enforce
                                        ^          |              |               |
                                        +--problem-+------no------+---big change--+
                                                                      (new ADR)
```

**The AI proposes, scripts verify, and only the owner approves.**

The correct architecture is the set of choices that works best together for this platform. It is not the most powerful set of technologies, and it is not the cheapest or quickest one:

- Every component points to a requirement, which prevents overbuilding.
- Every requirement has a component, which prevents a lazy design.

## 3. The owner's rules

Source: the owner's planning notes, December 16, 2026.

Each rule has a place where it is applied and a planted mistake that must be caught. A rule is not finished until its planted mistake is caught.

### Design

| Rule | What it says | Applied in | The mistake we plant |
|---|---|---|---|
| R1 | Optimize the entire system, not individual technologies | 3.7 to 3.13 | A powerful database that makes the whole system miss a target |
| R2 | Answer the six second-order questions before recommending any part | Every design step, 4.5 | A choice with one answer left blank |
| R3 | Use a technology decision matrix with all seven dimensions, not memory or intuition | 3.8 to 3.10 | A technology chosen because it is popular, with no evidence |
| R4 | Validate at three levels: individual, integration, system-wide | 3.13 | Two technologies that pass alone and fail together |
| R5 | Keep a decision register of every choice: evidence, assumptions, alternatives, dependencies, reasons | 3.12 | A choice missing from the register |
| R6 | Every big decision gets an ADR: reason, alternatives, consequences, approval status | 3.12 | A big decision with no ADR |
| R7 | Compare 2 or 3 full architectures, with proof, for big decisions | 3.7 | One option only, or an option with no proof |
| R8 | Correct comes before fast or easy | 3.7 | The easiest option chosen although it misses a must-have |

### Diagrams and architecture files

| Rule | What it says | Applied in | The mistake we plant |
|---|---|---|---|
| R9 | One approved architecture file makes every diagram. Nobody draws by hand | 3.15 | A hand-edited diagram |
| R10 | Make all eight diagrams, each when it applies | 3.15 | A project with private data and no data-flow diagram |
| R11 | Keep Today, Target and Proposed apart. Today is evidence, Target is followed, Proposed is ignored until approved | 1.4, 3.1, 3.19 | Code that follows a Proposed idea |
| R12 | Each ADR links to the part of the diagram it changes | 3.12 | An ADR that links to nothing |
| R13 | Scripts check connections, data models and dependencies. Sequence and data-flow diagrams get a review when the code changes | 4.3 | A changed user action with no sequence diagram review |

### Enforcement

| Rule | What it says | Applied in | The mistake we plant |
|---|---|---|---|
| R14 | No undocumented architectural changes | 4.3 | A new service with no ADR |
| R15 | No unauthorized dependency introductions | 4.3 | A package nobody approved |
| R16 | No breaking database changes without a migration plan | 4.3 | A deleted column with no plan |
| R17 | No changes that violate module boundaries | 4.3 | An import across a forbidden boundary |
| R18 | No outdated architecture documentation after approved changes | 4.3 | An approved change with the old diagrams |
| R19 | No implementation without appropriate verification | 4.3 | Code with no test for its requirement |
| R20 | Every migration plan covers backward compatibility, data integrity, deployment ordering, rollback limitations, and expand-and-contract | 4.3 | A plan with no rollback section |
| R21 | Warn when the code drifts from the design. Block when a rule is broken | 4.3, 4.4 | A part that exists in the code but not in Target |

### How the system works

| Rule | What it says | Applied in | The mistake we plant |
|---|---|---|---|
| R22 | One skill, with a Reader and a Challenger. The main skill designs with the owner. Scripts and the Reviewer enforce | All phases | The main skill approving its own design with no challenge |
| R23 | The Challenger looks for what breaks. A problem goes back to design | 3.14 | A design with a hidden flaw |
| R24 | Only the owner approves or changes the architecture, including every ADR | 1.11, 2.11, 3.19, 4.5 | Claude trying to approve |
| R25 | Agents pass files, not long messages | All phases | An agent result that was not saved to a file |
| R26 | This skill makes the project map until another skill provides one. Check it against the real files, and read only what it cannot tell us. One Reader is enough | 1.2, 1.3 | A map that leaves out a file, or lists one that does not exist |
| R27 | A big architecture change needs a new ADR and returns to design | 4.5 | Target changed with no ADR |
| R28 | The owner sets limits in a JSON file, and the AI picks inside them | 2.7, 3.7 to 3.10 | A database outside the limits |
| R29 | Limits are shared by default. A project can have its own, with a written reason the owner approved | 2.7 | An exception with no reason |

### Principles

| Rule | What it says | Applied in | The mistake we plant |
|---|---|---|---|
| R30 | Evidence-based: inspect the actual code and configuration, never assume | 1.2 to 1.9 | A claim that cites a line that does not say it |
| R31 | Interview-driven: ask the owner for anything missing, before any design | 1.5, 1.6 | Design started with a required topic unanswered |
| R32 | Traceable: connect every major decision to a requirement and its evidence | 2.8, 2.9, 3.12 | A decision with no requirement |
| R33 | Impact-aware: list the affected components, dependencies, risks and migrations of every change | 3.11, 4.3, 4.5 | A change that leaves out an affected part |
| R34 | Enforceable: turn rules into automated checks wherever possible | 3.17 | A guardrail that does not say how it is checked |
| R35 | Plan first, then vet, then build | This plan | Work started on a stage that is not approved |

### Answers to the notes' undecided items

Approving this plan approves these answers.

| From the notes | Answer | Rule |
|---|---|---|
| Only you can approve an ADR | Yes | R24 |
| You set limits in a JSON file | Yes | R28 |
| A vision interview comes before any design | Yes. The code is read first, so it asks only what the code cannot answer | R31 |
| Compare 2 or 3 full architectures, with proof | Yes, for big decisions only, so the AI does not invent weak options to fill a list | R7 |
| Warn when the code drifts | Yes. Warn for drift, block for a broken rule | R21 |
| Limits: shared, separate or both? | Both | R29 |

### What cannot be promised

Nobody can guarantee that literally everything was considered. This process covers each topic in order, makes omissions easier to see, and stops one technology choice from harming the whole platform.

## 4. Second-order thinking

Follow each choice past its first benefit, to what it causes next across the whole system.

### The six questions

1. **Need:** what real problem does this solve for this project?
2. **Then what:** what does it force us to add, change or maintain?
3. **Fit:** does it work well with every other part?
4. **Later:** what happens when the product grows, changes or something fails?
5. **Undo:** how hard is it to reverse?
6. **Simpler:** could something we already have do the job?

### How to answer them

- Write "Then what" as a chain: choice, first benefit, what it forces, what that forces. Stop when the next link adds nothing new to build, change or maintain.
- Every answer names a real part, requirement or file. "It scales well" is not an answer.
- "None" is allowed only with a reason.
- If "Simpler" is yes, use what we already have.
- If "Undo" is hard, the choice is a big decision: it needs an ADR and stronger proof.

**Example:** add Redis → pages load faster → saved copies can go out of date → we need rules to refresh them → one more service to run. If one slow query is the real problem, fixing that query is the better design.

**Example:** choose PostgreSQL → data lives in related tables → those tables and links must be designed early → every later change needs a migration. That suits orders and payments, where records must agree. It is a weaker fit if the data has no steady shape.

### Where it is required

| When | Who answers | What happens if it is missing |
|---|---|---|
| The skill designs any part of a project | Main skill | The runner does not move on |
| Someone proposes an architecture change later | Main skill | The ADR cannot be approved |
| We build any stage of this skill | Claude, before writing code | The stage does not start |

A script can see that an answer is blank, or names a part that does not exist. It cannot tell whether the thinking is good. The Challenger attacks the answers in a project. The owner reviews them while we build.

### How this is enforced while we build

1. `node tools/regression/run.js scripts` runs after every change, and `run.js verifier` (3 agreeing runs per case) whenever the Verifier's instructions or claim packets change.
2. `node tools/check_skill.js` checks the skill against Anthropic's authoring rules (section 11).
3. A stage is done only when a fresh agent that did not build it audits a real run against the real code.

The six questions are still answered for each design choice, in the commit message or the reference file that explains it.

### Already applied to this plan

| Choice | Need | Then what | Fit | Later | Undo | Simpler |
|---|---|---|---|---|---|---|
| JavaScript, not Python | Run the scripts | Nothing new to install where Node is present | Matches the owner's existing tools | One language to maintain | Hard after Stage 2, so decided now | Yes: Node is already used |
| JSON, not YAML | Data that scripts can check | No comments allowed, so reasons need their own field | Works with Node and no added package | Large files are harder to read, so `render.js` makes readable ones | Medium | Yes: built into Node |
| Challenger as its own agent | An AI goes easy on its own design | Costs extra time and tokens, and needs everything in files | Matches R25 | Can loop, so three tries and then the owner | Easy | No: the designer cannot fairly check itself |
| Edit guard from Stage 2, not Stage 5 | Stop Claude approving its own work | Each project needs a settings change, which the owner must accept | Matches R24 | Extended in Stage 5 | Easy: remove one setting | No: an instruction alone can be ignored |

## 5. Settled decisions

| # | Decision |
|---|---|
| D1 | It is a Claude skill, used in Claude Code. It is not a web app. |
| D2 | The skill is named `zi-platform`. |
| D3 | Scripts are JavaScript for Node 22 or newer, with no added packages. |
| D4 | Data is JSON. `render.js` turns it into the `.md` files people read. Nobody edits those `.md` files by hand. |
| D5 | Every item has an ID, such as `REQ-012`, `RULE-004` or `ADR-0007`, so scripts can trace it. |
| D6 | `flow.json` holds every arrow, loop and approval. `runner.js` follows it and saves the current step in the project. |
| D7 | The owner approves by typing "yes" in the chat. Claude records it with `runner.js approve`, quoting the owner's words. Approval security (keys, signatures) is out of scope by the owner's decision. |
| D8 | An approval is tied to the exact contents of the files. If an approved file changes, its approval no longer counts. |
| D9 | After three failed tries at a step, the runner stops and asks the owner. |
| D10 | Scanning a project is read-only. Secret values are never copied into any output. |
| D11 | Choices follow this order: requirements, constraints, architecture, database, frameworks and libraries, infrastructure, validation. |
| D12 | Every choice gets a line in the register. Every big decision also gets its own ADR. An accepted ADR is never rewritten. A new one replaces it. |
| D13 | Today, Target and Proposed use the same format, in three separate files. Approval turns Proposed into Target. |
| D14 | Evaluations are written before the detailed instructions. |
| D15 | The owner's existing repository is context only. Nothing in it is copied or changed by this plan. |

**A decision is big** if it is hard to undo, affects more than one part, affects data or security, or adds a new service or ongoing cost.

### Corrections to the original diagrams

| Diagram | Problem | Correction |
|---|---|---|
| Phase 1 | The notes need a project map, but no skill makes one yet | `inspect_project.js` makes it first. If another skill provides one later, checking it is added through the change log |
| Phase 1 | With only an idea, a failed proof check returns to "Follow one key action", but there is nothing to follow | It returns to "What is still missing?" |
| Phase 2 | Conflicts are settled after the connection check, so late changes are never checked | Constraints and conflicts come before the check |
| Phase 3 | One box covers every technology | Split into database, then frameworks, then infrastructure |
| Phase 3 | A script cannot prove a design's real speed or security | Scripts check structure and targets. Prototypes measure the rest |
| Phase 3 | Nobody independent attacks the design | Challenger step added |
| All | Nothing limits the loops | Three tries, then ask the owner |
| All | Nothing enforces the design after approval | Phase 4 added |

## 6. The skill's files

The files as they are now. This list is a description, not a limit (section 1, rule 6).

```text
zi-platform/
├── SKILL.md
├── flow.json
├── package.json
├── agents/
│   ├── reader.md
│   ├── verifier.md
│   └── challenger.md
├── references/
│   ├── design-rules.md
│   ├── discovery-catalog.md
│   ├── phase-1-discover.md
│   ├── phase-2-define.md
│   ├── phase-3-design.md
│   └── phase-4-enforce.md
├── schemas/
│   ├── architecture.json
│   ├── phase-1.json
│   ├── phase-2.json
│   ├── phase-3.json
│   └── phase-4.json
├── scripts/
│   ├── runner.js
│   ├── inspect_project.js
│   ├── check_proof.js
│   ├── verify_claims.js
│   ├── check_trace.js
│   ├── check_design.js
│   ├── validate.js
│   ├── render.js
│   ├── check_change.js
│   └── detect_drift.js
├── templates/
│   ├── adr.md
│   ├── architecture.md
│   ├── migration-plan.md
│   ├── limits.json
│   ├── architecture-check.yml
│   └── edit-guard.js
└── evals/
    ├── idea-only.json
    ├── existing-project.json
    └── broken-architecture.json
```

| File | Job |
|---|---|
| `SKILL.md` | Explains the loop: get the step, do it, check it, stop for approval |
| `flow.json` | Every step, what comes next, and where a failure goes |
| `package.json` | Tells Node the scripts use `import`, wherever the skill is installed. It lists no packages |
| `agents/reader.md` | Reads what the map and scans cannot tell us, fills the catalog and coverage, and traces at least 3 workflows |
| `agents/verifier.md` | Judges whether each claim is true, using read-only search of the project |
| `references/discovery-catalog.md` | The 16 categories to discover: what to find, the code signals, and the owner questions |
| `verify_claims.js` | Builds one packet per claim and records the Verifier's verdicts |
| `agents/challenger.md` | Tries to prove the design wrong, without seeing the designer's chat |
| `references/design-rules.md` | The six questions, the seven dimensions and the three validation levels |
| `references/phase-*.md` | What the AI does at each step |
| `schemas/architecture.json` | The one format for Today, Target and Proposed |
| `schemas/phase-*.json` | The pink checklists, as required fields |
| `runner.js` | Moves through the flow, checks required fields, finds missing topics, records approvals |
| `inspect_project.js` | Makes the project map (files, imports and exports) and runs the five scans |
| `check_proof.js` | Opens each cited file or answer and confirms the evidence is there |
| `check_trace.js` | Checks that quality targets have numbers and that everything connects |
| `check_design.js` | Finds circles, gaps and choices outside the limits, and lists what a change affects |
| `validate.js` | Runs the design tests at all three levels and records the results |
| `render.js` | Builds the readable files, the traceability matrix, the register and the diagrams |
| `check_change.js` | Checks one code change against rules R13 to R21 |
| `detect_drift.js` | Compares the whole project with Target |
| `templates/adr.md` | The layout for one decision |
| `templates/architecture.md` | The layout for the final design |
| `templates/migration-plan.md` | The five topics every database migration must cover |
| `templates/limits.json` | The owner's shared limits, each with a reason |
| `templates/architecture-check.yml` | The check that runs before code merges |
| `templates/edit-guard.js` | The Claude Code hook that stops edits to project files in Phase 1 and edits that break a guardrail |
| `evals/*.json` | The three tests that show whether the skill works |

Kept outside the skill: `PLAN.md`, `CLAUDE.md`, `tools/check_skill.js`, `tools/regression/`, `test-projects/` (with `planted-mistakes.md`) and `baseline/`, which holds the runs without the skill.

**The Reviewer** already exists, so it is not rebuilt. `phase-4-enforce.md` says what it must check. In a project without it, the skill starts a fresh agent with those same instructions.

## 7. The files each project gets

Saved in an `architecture/` folder inside the project: 28 readable files, plus one per ADR and one per migration.

| Group | Files |
|---|---|
| Data the scripts use | `today.json`, `target.json`, `proposed.json`, `limits.json`, plus the data for each phase and the saved progress |
| Phase 1 (6 files) | `current-system-inventory.md`, `project-overview.md`, `reference-platforms.md`, `findings.md`, `open-questions.md`, `initial-assessment.md` |
| Phase 2 (8 files) | `business-domains.md`, `domain-model.md`, `business-workflows.md`, `business-rules.md`, `functional-requirements.md`, `non-functional-requirements.md`, `constraints-and-assumptions.md`, `traceability-matrix.md` |
| Phase 3 (14 files) | `architecture-drivers.md`, `system-map.md`, `contracts.md`, `blueprint.md`, `architecture-options.md`, `technology-matrix.md`, `decisions.md`, `validation-report.md`, `challenge-report.md`, `diagrams.md`, `roadmap.md`, `guardrails.md`, `recommendation.md`, `architecture.md` |
| One per big decision | `decisions/ADR-0001.md` and so on |
| One per database migration | `migrations/` |

An idea with nothing built has no `today.json` or `current-system-inventory.md`. The one-page summaries in Phases 1 and 2 are shown in the chat, not saved as files.

## 8. Every diagram box, step by step

Who does it: **AI** is blue, **Script** is purple, **You** is yellow. Every step also has its required fields checked before the runner moves on.

### Phase 1: Discover

| Step | Diagram box | Who | Result | Passes when |
|---|---|---|---|---|
| 1.1 | Is anything built? | You | Existing path, or idea path (skip to 1.5) | Path chosen |
| 1.2 | Make the map (from the notes) | Script | Map of files, imports and exports | The map matches the real files |
| 1.3 | Inspect the project, the five scans | Reader, Script | Scan data | Everything the map cannot tell us is covered, with a file and line for each item |
| 1.4 | What exists today, Follow one key action | Reader | `today.json`, `current-system-inventory.md` | One path runs from screen to database, with proof at each point |
| 1.5 | What is still missing? | Script | List of unanswered topics | List made |
| 1.6 | Ask you, We must know, Products you like | You | `project-overview.md`, `reference-platforms.md` | Every topic is answered or marked unknown |
| 1.7 | Sort every answer, Facts, Guesses and conflicts | AI | `findings.md`, `open-questions.md` | Every fact has proof. Open questions return to 1.5, or are marked unknown |
| 1.8 | List the problems | AI | `initial-assessment.md` | Each has a location, an effect and a confidence level. No fixes yet |
| 1.9 | Is every claim proven? | Script | Pass or fail | All evidence confirmed. On failure: 1.4 for existing projects, 1.5 for ideas |
| 1.10 | One-page summary | AI | Summary in plain words | Fits on one page |
| 1.11 | Do you approve?, Fix what is wrong, Phase 2 | You | Phase 1 locked | You approve. On no: fix, recheck 1.9, then back to 1.10 |

**The five scans:** files and packages; database; screens and APIs; login and roles; hosting and tests.

**We must know:** main jobs people do; users now and in 3 years; what must feel instant; what happens if it is down; what data is private; what changes most often; budget, laws and what must stay.

**Asking:** three questions at a time, skipping anything the project already answered. Up to three products you like, with links.

### Phase 2: Define

| Step | Diagram box | Who | Result | Passes when |
|---|---|---|---|---|
| 2.1 | Split the business into parts | AI | `business-domains.md` | Each part is marked core or supporting |
| 2.2 | Who uses it, What it keeps track of, Who owns each thing, How each thing changes, One meaning for each word, Business model | AI | `domain-model.md` | Each thing has one owner, and each word has one meaning |
| 2.3 | Map every workflow | AI | `business-workflows.md` | Each has what starts it, who does it, what must be ready, what can go wrong and how it finishes |
| 2.4 | Write the rules | AI | `business-rules.md` | Each says what is always true, who is allowed, what is blocked and what happens in a conflict |
| 2.5 | Write the requirements, What it must do | AI | `functional-requirements.md` | Each has an ID, priority, visible result, inputs and outputs, before and after, rules, source and test |
| 2.6 | How well it must do it, Does each one have a number?, Ask you for it | AI, Script, You | `non-functional-requirements.md` | Every target has a number. A missing one is asked for or recorded as an assumption |
| 2.7 | Settle conflicts with you, set the limits | You | `constraints-and-assumptions.md`, `limits.json` | Budget, team skills, languages, hosting, maintenance and laws are covered, no conflict is open, and each exception to the shared limits has a reason |
| 2.8 | Connect everything, Phase 1 problems | AI, Script | `traceability-matrix.md` | Each Phase 1 problem is judged against the requirements |
| 2.9 | Is everything connected?, Fill the gap | Script | Pass or fail | Every requirement has a source, every workflow is covered, every rule is used, and everything can be tested. On failure: the step that was missed |
| 2.10 | One-page summary | AI | Summary in plain words | Fits on one page |
| 2.11 | Do you approve?, Fix what is wrong, Phase 3 | You | Phase 2 locked | You approve. On no: fix, recheck 2.9, then back to 2.10 |

**Set a number for:** speed; users and growth; security and privacy; time online; correct data; ease of change; monitoring and recovery; cost and laws.

### Phase 3: Design

Everything in this phase is written to `proposed.json`. It becomes `target.json` only at step 3.19. The six questions are answered for every choice from 3.2 to 3.10.

| Step | Diagram box | Who | Result | Passes when |
|---|---|---|---|---|
| 3.1 | Pick what matters most | AI | `architecture-drivers.md` | Each driver points to a requirement |
| 3.2 | Split into subsystems | AI | `system-map.md` | Each has one clear job |
| 3.3 | Design subsystem A, B and all the others | AI | Added to `system-map.md` | Each has its limits, data, rules, inputs and outputs, users, speed and size, and a failure plan |
| 3.4 | Design the connections | AI | `contracts.md` | Each says what is sent, who owns the data, whether it waits, what happens on failure or repeat, who is allowed and how it can change |
| 3.5 | Put it all together | AI | `blueprint.md` | Every key journey can be followed from start to end |
| 3.6 | Any weak spots?, Redesign that part, Complete design | Script, AI | Pass or fail | No circles, bottlenecks, single points of failure, duplicate jobs or homeless requirements. On failure: 3.2 |
| 3.7 | Compare 2 or 3 options, Keep the best fit | AI | `architecture-options.md` | The simplest option is included, each has proof, and any that misses a must-have or a limit is dropped |
| 3.8 | Choose each technology: database | AI | `technology-matrix.md` | Fits the data's structure, relationships, consistency, transactions and workload |
| 3.9 | Choose each technology: frameworks and libraries | AI | Added to `technology-matrix.md` | Fits the architecture and the team |
| 3.10 | Choose each technology: infrastructure | AI | Added to `technology-matrix.md` | Meets the availability, growth and operating needs |
| 3.11 | Ask "then what?", Does it change the design?, Update the design | AI, Script | Impact list: components, dependencies, risks, migrations | Nothing left to change. On change: update the design and check again |
| 3.12 | Write each decision down | AI | `decisions.md`, `decisions/ADR-*.md` | Every choice is in the register, and every big decision has a complete ADR |
| 3.13 | Test the design, Each subsystem alone, All the connections, The whole system, Test results, Did it pass?, Fix the weak part | Script | `validation-report.md` | All three levels pass, each result marked measured, predicted or assumed. On failure: fix and test again |
| 3.14 | Challenge the design (from the notes) | Challenger | `challenge-report.md` | No open problem. On failure: 3.2 |
| 3.15 | Draw the architecture | Script | `diagrams.md` | Every diagram that applies is made from the architecture file |
| 3.16 | Plan the work, If something is already built | AI | `roadmap.md` | Every must-have is delivered, and each step can be undone or says why it cannot. Existing parts are marked keep, fix, replace or remove |
| 3.17 | Set the rules for builders | AI | `guardrails.md` | Each rule says how it is checked |
| 3.18 | Explain it to you | AI | `recommendation.md` | Explains why this design, what was rejected, what could go wrong and how it works together |
| 3.19 | Do you approve?, Fix what is wrong, Ready to build | You | `target.json`, `architecture.md` | You approve, and the ADRs become accepted. On no: fix, recheck 3.13 and 3.14, then back to 3.18 |

**The seven dimensions for each technology**

1. **Purpose:** what requirement does it satisfy?
2. **Dependencies:** what other technologies does it require?
3. **Compatibility:** does it work with the rest of the stack?
4. **Trade-offs:** what do you gain and sacrifice?
5. **Consequences:** what changes elsewhere in the architecture?
6. **Risks:** what can fail, become expensive or create technical debt?
7. **Alternatives:** what else could satisfy the same requirement?

**The three levels of validation**

| Level | Question |
|---|---|
| Individual | Does each subsystem and technology meet its requirements? |
| Integration | Do they all work correctly together? |
| System-wide | Does the complete architecture achieve the platform's objectives? |

**Ways to test:** small prototypes, speed tests, a security review, and breaking it on purpose.

**The eight diagrams**, based on the C4 Model

| Diagram | Answers | When |
|---|---|---|
| System context | What is the system and what interacts with it? | Always |
| Containers | What are the major technical building blocks? | Always |
| Components | How is each major component organized? | Big or complex parts |
| Sequence | What happens when a user performs an action? | Key actions |
| Data model | How is information structured? | If it has a database |
| Deployment | Where and how does everything run? | Once we know where it runs |
| Dependency graph | What depends on what? | Always |
| Data flow | Where does the data travel? | Private data or money |

Each one is labelled Today, Target or Proposed.

**Each ADR has:** context, decision, evidence, assumptions, alternatives, consequences, dependencies, the six answers, requirement IDs, the diagram part it changes, status (proposed, accepted, rejected or replaced), approver and date.

### Phase 4: Enforce

This phase is not in the original diagrams. It comes from the notes.

| Step | What happens | Who | Passes when |
|---|---|---|---|
| 4.1 | Install the merge check and turn on the full edit guard | AI | Both block a deliberate violation |
| 4.2 | Build `roadmap.md` one piece at a time | AI | Each piece meets its requirements and passes 4.3 |
| 4.3 | Check every code change | Script, Reviewer | Rules R13 to R21 pass, and the affected parts are listed |
| 4.4 | Compare the whole project with Target on a schedule | Script | Drift is reported with its location. Today is updated from the real code |
| 4.5 | Make a big architecture change | AI, Challenger, You | A new ADR has the six answers and its impact list, goes back through 3.2 to 3.19 for the affected parts, and you approve it |

## 9. How enforcement works

A skill only acts while someone is using it, so the lasting checks live inside the project.

| When | What | Effect |
|---|---|---|
| While Claude works | `edit-guard.js` | Blocks the edit, or the approval. In Phases 1 to 3 it runs as a hook declared in `SKILL.md`, so nothing in the project's own files changes. Step 4.1 installs it in the project |
| Before code merges | `architecture-check.yml`, which runs `check_change.js` | Fails the check when a rule is broken, warns on drift |
| Before code merges | Reviewer | Reports what scripts cannot check |
| On a schedule | `detect_drift.js` | Warns about drift |

**Scripts can check:** boundaries, dependencies, connections, data models, missing ADRs, missing migration plans, outdated documents and missing tests.

**The Reviewer checks:** whether a migration plan is safe, whether sequence and data-flow diagrams are still true, and whether the tests really prove the requirement.

**The owner must set up:** the repository setting that makes the merge check required. Without it, a failed check warns but does not block.

## 10. Build stages

Current stage: **2**

**Every stage starts with** the six questions answered for anything new, and the rules it must meet listed.

**Every stage ends with** all earlier tests run again, a check by a separate agent that did not build it, and the owner's yes.

### Stage 1: Tests first (3 files)

- [x] `evals/idea-only.json`
- [x] `evals/existing-project.json`
- [x] `evals/broken-architecture.json`

Also build `tools/check_skill.js` and the sample projects in `test-projects/`, with the planted mistakes from section 3.

**Done when:**
- [x] Every rule that a project can break, R1 to R34, has its planted mistake in `test-projects/planted-mistakes.md`: built now, or written down and built in the stage that creates its format
- [x] The first two tests have been run without the skill, and the results are saved as the baseline. This runs alongside Stage 2, because it uses no Stage 2 file. Stage 2 is not ticked done until it is saved
- [x] `check_skill.js` fails a deliberately bad skill

### Stage 2: The engine and Phase 1 (15 files)

- [ ] `flow.json`
- [ ] `package.json`
- [ ] `schemas/architecture.json`
- [ ] `schemas/phase-1.json`
- [ ] `scripts/runner.js`
- [ ] `scripts/inspect_project.js`
- [ ] `scripts/check_proof.js`
- [ ] `scripts/render.js`
- [ ] `agents/reader.md`
- [ ] `references/phase-1-discover.md`
- [ ] `templates/edit-guard.js`
- [ ] `SKILL.md`
- [ ] `agents/verifier.md`
- [ ] `scripts/verify_claims.js`
- [ ] `references/discovery-catalog.md`

**Done when:**
- [ ] The idea-only and existing-project tests pass through step 1.11
- [ ] The planted mistakes for R25, R26, R30 and R31 are caught
- [ ] Phase 1 is approved only by the owner's typed "yes" (R24)
- [ ] Work can stop and resume in a new chat
- [ ] The scan changes nothing in the project's own files and outputs no secret values
- [ ] The owner has tried it on one real project

**Plan 1.4: making Phase 1 understand projects correctly.** Built in this order, each with its cases in `tools/regression/CASES.md`:
1. The Verifier, with read-only search of the project, judges every claim. Each Verifier case runs 3 times and must agree.
2. The discovery catalog (16 categories, each present, absent or unknown with evidence) and at least 3 traced workflows.
3. The five coverage checks: retention, trust boundaries, failure and observability, deployment reality, STRIDE.
4. Readable files regenerated from the data after every step and before the owner reviews.
5. A scanner that does not guess: real `.env` parsing, gitleaks, and "unknown" instead of guesses.

Test levels: `node tools/regression/run.js scripts` after every change, `run.js verifier` when the Verifier changes, a fresh review at the end.

**Result of 1.4:** all five built; `run.js scripts` and `run.js verifier` pass; a fresh Umami run scored 35 of 36 random claims correct (97%) and found the 4 items missed before (`baseline/umami-phase-1-run-2/`). The audit still found 8 important misses, which led to plan 1.5.

**Plan 1.5: making Phase 1 complete.** Precision reached 96%; the remaining problem is what Phase 1 misses.
1. **One Reader per part.** Step 1.4 first splits the project into parts from the map (every source file in exactly one part). Each part gets its own fresh Reader, which answers four questions for its part with proof or "unknown": what happens when each outside call fails, what a caller can fake, what state survives a request, and what is never deleted. A merge script builds `today.json` from the part files; a last Reader traces the workflows across parts. Every answer is a claim for the Verifier.
2. **The Gap Hunter, between steps 1.8 and 1.9.** A fresh agent gets the project and the list of claims and looks only for important things that are missing. Its findings become claims and go through the Verifier; a finding the Verifier rejects is kept, marked rejected. The first round runs two Hunters independently. Another round, with a new Hunter, follows while a round finds anything of high importance, three rounds at most.
3. **How much is still hidden.** From the two independent Hunters, the overlap estimate (Chapman's form of Lincoln–Petersen: N = (n1+1)(n2+1)/(m+1) − 1, counting only high and medium findings) gives the number of important problems likely still unfound. It goes into the summary the owner approves, worded by the script.

**Done when (replaces the 1.4 "Also done when"):**
- [ ] `run.js scripts` and `run.js verifier` pass
- [ ] On a real project the skill has never seen, a fresh auditor finds no high-importance miss, and at least 95% of sampled claims are correct (partly correct counts as wrong)

**Plan 1.6: the full Phase 1 spec.** Built so far: the interview's five new topics (problem it solves, users and organizations, business capabilities, what it should become, decisions that must stay and why); a clarity judgment on every answer, with a required follow-up for each unclear or contradictory one; the Researcher (step 1.6b) reading each liked product's official and API docs, with seen and guessed kept apart and every claim citing a page the Verifier opens; six more required concerns (coupling, duplicated responsibilities, data ownership, scalability, performance, maintenance), and a Verifier rule that rejects a concern whose only reason is that another technology exists; dependency health from the npm registry; and an owner and a plan for every unknown. Still to build: `spec-trace.json`, one row per spec line, which needs the spec text from the owner.

**Done when (adds to 1.5):**
- [ ] Every spec line has a row in `spec-trace.json` with the check that enforces it and a planted mistake that is caught; `check_skill.js` fails otherwise
- [ ] A fresh Karakeep audit also checks the new topics

**Plan 1.8: claims that say only what was proven.** Two scored runs failed at 73.3% because claims reached further than their proof. The evidence, the five steps, the audit rules and what is still open are in `IMPROVEMENT-PLAN.md`; the operator follows `RUNBOOK.md`. Steps 1 and 2 are built.

**Done when (adds to 1.6):**
- [ ] The audit rules are in place and the Flaskbb and Linkding claims are re-judged by blind auditors
- [ ] Behaviour claims score at least 95% on Flaskbb before any frozen run

### Stage 3: Phase 2 (4 files)

- [ ] `schemas/phase-2.json`
- [ ] `scripts/check_trace.js`
- [ ] `references/phase-2-define.md`
- [ ] `templates/limits.json`

**Done when:**
- [ ] A target without a number is rejected
- [ ] A removed link is reported with the step to redo
- [ ] The planted mistake for R29 is caught
- [ ] Both tests pass through step 2.11

### Stage 4: Phase 3, ADRs and the Challenger (9 files)

- [ ] `schemas/phase-3.json`
- [ ] `scripts/check_design.js`
- [ ] `scripts/validate.js`
- [ ] `agents/challenger.md`
- [ ] `references/design-rules.md`
- [ ] `references/phase-3-design.md`
- [ ] `templates/adr.md`
- [ ] `templates/architecture.md`
- [ ] `templates/migration-plan.md`

**Done when:**
- [ ] The planted mistakes for R1 to R10, R12, R22, R23, R28, R32 and R34 are caught
- [ ] Two very different sample projects do not get the same design
- [ ] Both tests pass through step 3.19

### Stage 5: Phase 4 (5 files)

- [ ] `schemas/phase-4.json`
- [ ] `scripts/check_change.js`
- [ ] `scripts/detect_drift.js`
- [ ] `references/phase-4-enforce.md`
- [ ] `templates/architecture-check.yml`

**Done when:**
- [ ] The broken-architecture test passes
- [ ] The planted mistakes for R11, R13 to R21, R27 and R33 are caught
- [ ] An approved ADR updates Target, the guardrails and the diagrams

### Stage 6: Prove it and package it (no new files)

**Done when:**
- [ ] Every planted mistake, R1 to R34, is caught in one full run
- [ ] All three tests beat the results without the skill
- [ ] All three tests have been run on Haiku, Sonnet and Opus, with the results saved
- [ ] `check_skill.js` passes
- [ ] The skill is packaged, and the owner has used it on a real project

## 11. Skill quality rules

Source: Anthropic's skill authoring best practices, read on 2026-12-16.
https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices

Checked by `check_skill.js` after every change:

- [ ] `SKILL.md` body is under 500 lines
- [ ] Every reference and agent file is linked directly from `SKILL.md`
- [ ] Reference files over 100 lines start with a table of contents
- [ ] Name is at most 64 characters, uses only lowercase letters, numbers and hyphens, and does not contain "claude" or "anthropic"
- [ ] Description is present and at most 1,024 characters
- [ ] All paths use forward slashes
- [ ] At least three evaluations exist

Checked by testing or review:

- [ ] Description says what the skill does and when to use it, in the third person
- [ ] Scripts handle errors and give specific messages
- [ ] Fixed values in scripts are explained
- [ ] What must be installed is listed
- [ ] The same word is used for the same thing throughout
- [ ] Nothing in it will go out of date

## 12. Needed from the owner

Only O1 can stop a stage from finishing. Nothing stops one from starting.

| # | What | Needed by | If there is no answer |
|---|---|---|---|
| O1 | A real project to try | End of Stage 2 | The stage cannot finish. The sample projects are used until then |
| O2 | The shared limits: allowed databases, languages, hosting and budget | End of Stage 3 | The interview asks for them |
| O3 | The first language to enforce | Start of Stage 5 | JavaScript and TypeScript |
| O4 | Where the code is hosted | Start of Stage 5 | GitHub |

## 13. Change log

| Version | Date | Change | Reason | Approved by |
|---|---|---|---|---|
| 1.0 | 2026-12-17 | First draft | Agreed in planning | Never approved |
| 1.1 | 2026-12-17 | Added the owner's rules and second-order thinking. Added the Reader, Challenger, map check, three architecture files, limits, migration plans and change checks. Python and YAML became JavaScript and JSON. Renamed to `zi-platform` | The owner's notes are the rules the build must follow | |
| 1.2 | 2026-12-17 | This skill makes the project map for now, so `check_map.js` was removed (32 files). Phase 1 is named Discover. Added the build record and the one-file-at-a-time check | The map skill does not exist yet. The owner asked how the rules are enforced while building | Robles |
| 1.3 | 2026-12-17 | The owner can give a standing yes for a stage. Added `package.json` (33 files). The edit guard runs from `SKILL.md` in Phases 1 to 3. Planted mistakes listed in one file. The baseline runs alongside Stage 2 | The owner asked to keep building Phase 1 without stopping. Node needs to know the scripts use `import`. Phase 1 must not change project files. Eight rules need formats from later stages | Robles |
| 1.4 | 2026-12-17 | Approval security dropped; a typed "yes" approves. Phase 1 gains the Verifier, the discovery catalog and workflows, the five coverage checks, always-regenerated readable files and a scanner that does not guess (36 files) | The owner chose to focus Phase 1 on understanding projects correctly | Robles |
| 1.5 | 2026-12-17 | One Reader per part with four required questions; the Gap Hunter step between 1.8 and 1.9; the two-Hunter overlap estimate in the summary; done means no high-importance miss and ≥95% correct on an unseen project. Dropped the one-file-at-a-time rule, the build record and the fixed file list | Precision is good (96%); the remaining problem is completeness | Robles |
| 1.6 | 2026-12-17 | The full Phase 1 spec: five new interview topics with follow-ups on unclear or contradictory answers, the Researcher, six more concerns and the technology-only rule, dependency health, owners and plans for unknowns; spec-trace.json to come | Phase 1 must match the full spec, not only the diagram | Robles |
| 1.7 | 2026-12-17 | Faster Phase 1 verification (commit 097201f). Row added on 2026-12-21: the commits name this version, but it was never logged | Verification cost | Not recorded |
| 1.8 | 2026-12-21 | Claims carry a scope and re-run searches; one fact per claim; every written sentence is judged; verdicts must be checkable and match a saved answer; audit rules (`IMPROVEMENT-PLAN.md`) | Two scored runs at 73.3%: claims said more than their proof, and invented verdicts could pass | Robles ("we can start implementing") |
| 1.9 | 2026-12-21 | Effects: what the facts add up to, verified, audited and shown first; the meaning check; fixes to the runbook and the audit tool from an independent review; every kind of claim, missed problems and a second model in the test | One short fact per claim lost the point of the finding | Robles ("yes improve it") |
| 2.0 | 2026-12-21 | One finding holds the fact, its condition and its consequence; the short limits and required effects are removed; the meaning measure separates lost meaning from coverage | The first pilot: 61 of 61 correct, 2 of 45 important findings kept their meaning | Robles (asked for the meaning to be kept, and for the work to go on overnight) |
| 2.1 | 2026-12-22 | The writing rules of 1.8 to 2.0 are removed; the new Verifier and the checks on verdicts stay; the gates in `BEST-PRACTICES.md` come before any further test | The second pilot failed its meaning check, by the rule set before it ran | Rule agreed on 2026-12-21; the gates and the new design wait for Robles |
| 2.2 | 2026-12-29 | Phase 1 also runs the app, reads every file, uses the Claude Security plugin, and joins all of it in one list: step 8 of `PLAN-PHASE-1.md` | Reading only the riskiest files leaves problems unfound, and reading alone cannot show what breaks when the app runs | Robles ("Can you write that into the plan so we can start implementing that?") |
