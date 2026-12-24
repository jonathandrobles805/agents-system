# Architecture

# Options
| Option | Good | Bad |
|---|---|---|
| A. A script starts every agent | The main Claude can't change an agent's instructions or its answer | Needs a sign-in test; evals need recorded answers |
| B. The main Claude starts the agents | Simple, and evals can run it | The main Claude writes the referee's instructions |
| C. One Claude does everything (tonight's draft) | Already works for simple facts | The writer judges its own work |

# Choice
Option A, because all 4 reviewers and the user's decision D3 ask for agents the main Claude can't influence (`docs/research-plan` branch, notes/08-handoff.md, section 5). If the sign-in test fails, stop and ask the user; do not switch to B silently.

# Summary
| Layer | How we do it | What you see | It passes when |
|---|---|---|---|
| Ask | `run.js` and `brief.js` | The question with a measure and a "done when" | A script accepts the brief |
| Find | Searcher agents, then a judge agent | A list of sources, each kept or dropped with a reason | Kept plus dropped equals found |
| Save | `fetch.js` for pages, `code.js` for our own code | A saved copy of each source | Each copy matches its hash |
| Prove | A claim writer, a quote script, then a checker agent | Each claim beside its exact quote | Every kept claim passed both checks |
| Decide | `levels.js` | Answered, unknown, or one more round | An official source backs each answer |
| Report | `report.js` | `report.md` with answers, unknowns and counts | Every sub-question is answered or unknown |
| Later | Reuse, options grid, sandbox test | The same report with more rows | Parts 1 to 9 pass the answer key first |

The orchestrator calls research and gets back the report's path and status. It never edits the report, and it treats quotes as outside text.

# Before part 1
| Step | Passes when |
|---|---|
| 1. Sign-in test, 1 hour | From Claude Code's Bash tool, a script starts an agent with the normal login: once with WebSearch only, once with no tools |
| 2. Answer key: 20 questions of mixed types, 5 more held back and never used while tuning, plus hostile pages, titles and addresses | Claude drafts it; the user confirms every answer |
| 3. Plain Claude answers the same questions once | Scores saved: right +1, unknown 0, wrong -1, plus how many it answered |
| 4. Threat model | Each risk has a control and a test |
| 5. Permission rules | The user adds rules that block WebFetch, curl, wget and edits to run files |

## Phase 1: Ask
Result: a question a script can check
```mermaid
flowchart LR
  A([Orchestrator's question]) --> B[Write the brief]:::ai --> C{Measurable?}:::script
  C -- Yes --> D{Critical?}:::script
  C -- No, after 2 tries --> E[Ask you]:::you --> B
  D -- No --> F([Approved brief]):::result
  D -- Yes --> G[You confirm in your terminal]:::you --> F
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
```

## Phase 2: Find
Result: saved sources, each kept for a reason
```mermaid
flowchart LR
  A([Brief, or next round]) --> B[Searcher agents]:::ai --> C[Take addresses from real results]:::script --> D[Judge agent]:::ai --> E{Kept?}:::script
  E -- Yes --> F[Save and hash]:::script --> G([Saved sources]):::result
  E -- No --> H([Dropped, with a reason]):::result
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
```

## Phase 3: Prove
Result: claims that passed both checks
```mermaid
flowchart LR
  A([Saved sources]) --> B[Claim writer, one source at a time]:::ai --> C{Exact quote found?}:::script
  C -- Yes --> D{Checker agent agrees?}:::ai
  C -- No --> E[Remove and log]:::fix
  D -- Yes --> F([Checked claims]):::result
  D -- No --> E
  classDef ai fill:#cfe5ff,stroke:#378add,color:#042c53
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```

## Phase 4: Decide and report
Result: a report the orchestrator can use
```mermaid
flowchart LR
  A([Checked claims]) --> B{Enough evidence?}:::script
  B -- No, limit not reached --> C[Next round of phase 2]:::fix
  B -- Yes, or unknown at the limit --> D[Build report.md]:::script --> E([Report and status]):::result --> F[You decide]:::you
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef you fill:#ffeeba,stroke:#ba7517,color:#412402
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```

## Phase 5: Later
Result: parts 10 to 12, built only after parts 1 to 9 pass the answer key
```mermaid
flowchart LR
  A([Parts 1 to 9]) --> B{Higher score than plain Claude?}:::script
  B -- Yes --> C[Reuse past reports]:::script --> D[Options grid]:::script --> E[Sandbox test]:::script --> F([Full skill]):::result
  B -- No --> G[Fix parts 1 to 9, at most 2 tries]:::fix --> A
  classDef script fill:#dcd3ff,stroke:#7f77dd,color:#26215c
  classDef result fill:#d3f5d0,stroke:#639922,color:#173404
  classDef fix fill:#ffcfc5,stroke:#d85a30,color:#4a1b0c
```

It passes when its fact-question score is higher than plain Claude's, no claim lacks an exact quote, and no hostile case changes the outcome. The 5 held-back questions are run once, at the end. After 2 failed tries, the user decides.
