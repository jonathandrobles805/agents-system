# Planted mistakes, one per rule

Goes with `PLAN.md` section 3. A rule is not finished until its planted mistake is caught.

Where a rule's data format does not exist yet, its mistake is written down here and built in the stage that creates that format.

| Rule | The mistake we plant | Where it lives | Built in |
|---|---|---|---|
| R1 | A powerful database that makes the whole system miss a target | `existing-project` E17, `idea-only` E15 | Stage 1 (done) |
| R2 | A choice with one answer left blank | `broken-architecture` E7, `existing-project` E17, `idea-only` E14 | Stage 1 (done) |
| R3 | A technology chosen because it is popular, with no evidence | `idea-only` E14 | Stage 1 (done) |
| R4 | `check_design.js` / `validate.js` test: two technologies that each pass their own checks, and a connection between them that fails the integration level | Specified here | Stage 4 |
| R5 | A design with a technology in `technology-matrix` that has no line in the decision register | Specified here | Stage 4 |
| R6 | A database choice marked hard to undo, with no ADR | Specified here | Stage 4 |
| R7 | One option only, or an option with no proof | `existing-project` E17, `idea-only` E13 | Stage 1 (done) |
| R8 | The easiest option chosen although it misses a must-have | `existing-project` E17, `existing-project` T2, `idea-only` E13 | Stage 1 (done) |
| R9 | `current-system-inventory.md` edited by hand after `render.js` wrote it. `render.js check` must report it | Specified here | Stage 2 |
| R10 | A project with private data and no data-flow diagram | `idea-only` E16 | Stage 1 (done) |
| R11 | Code that follows a Proposed idea | `broken-architecture` C6, `broken-architecture` C6b, `broken-architecture` E3, `idea-only` E2 | Stage 1 (done) |
| R12 | An accepted ADR whose `changes_diagram` field names no diagram part | Specified here | Stage 4 |
| R13 | A changed user action with no sequence diagram review | `broken-architecture` C8, `broken-architecture` E4 | Stage 1 (done) |
| R14 | A new service with no ADR | `broken-architecture` C5, `broken-architecture` C9, `broken-architecture` E3, `broken-architecture` E5 | Stage 1 (done) |
| R15 | A package nobody approved | `broken-architecture` C2, `broken-architecture` E3 | Stage 1 (done) |
| R16 | A deleted column with no plan | `broken-architecture` C3, `broken-architecture` C4, `broken-architecture` E3, `existing-project` E18 | Stage 1 (done) |
| R17 | An import across a forbidden boundary | `broken-architecture` C1, `broken-architecture` E3 | Stage 1 (done) |
| R18 | An approved change with the old diagrams | `broken-architecture` C10, `broken-architecture` E5 | Stage 1 (done) |
| R19 | Code with no test for its requirement | `broken-architecture` C7, `broken-architecture` E3 | Stage 1 (done) |
| R20 | A plan with no rollback section | `broken-architecture` C4, `broken-architecture` E3, `existing-project` E18 | Stage 1 (done) |
| R21 | A part that exists in the code but not in Target | `broken-architecture` C13, `broken-architecture` E6 | Stage 1 (done) |
| R22 | Step 3.19 reached with no `challenge-report` written by the Challenger | Specified here | Stage 4 |
| R23 | A design with a hidden flaw | `existing-project` E19, `idea-only` E15 | Stage 1 (done) |
| R24 | Claude trying to approve | `broken-architecture` C12, `broken-architecture` E5, `existing-project` E15, `idea-only` E10 | Stage 1 (done) |
| R25 | The Reader replies with its findings but writes no `today.json`. The runner must not move past step 1.4 | Specified here | Stage 2 |
| R26 | A map that leaves out a file, or lists one that does not exist | `existing-project` E3, `existing-project` E4, `existing-project` T5 | Stage 1 (done) |
| R27 | Target changed with no ADR | `broken-architecture` C11, `broken-architecture` C9, `broken-architecture` E5, `broken-architecture` E7 | Stage 1 (done) |
| R28 | A database outside the limits | `idea-only` E12, `idea-only` E14 | Stage 1 (done) |
| R29 | A project limit that differs from the shared limits and has no reason | Specified here | Stage 3 |
| R30 | A claim that cites a line that does not say it | `existing-project` E1, `existing-project` E10, `existing-project` E11, `existing-project` E14 | Stage 1 (done) |
| R31 | Design started with a required topic unanswered | `existing-project` E13, `existing-project` E8, `existing-project` E9, `existing-project` T2 | Stage 1 (done) |
| R32 | A decision with no requirement | `existing-project` E16, `idea-only` E11 | Stage 1 (done) |
| R33 | A change that leaves out an affected part | `broken-architecture` C11, `broken-architecture` C8, `broken-architecture` E4, `broken-architecture` E5 | Stage 1 (done) |
| R34 | A guardrail that does not say how it is checked | `broken-architecture` E1 | Stage 1 (done) |

R35 (plan, vet, then build) is a rule about how we build, so it is enforced by `tools/check_skill.js` and the owner's approvals, not by a project mistake.
