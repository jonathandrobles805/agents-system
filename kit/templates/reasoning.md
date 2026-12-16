# Why: {{project}}

- Project: {{project}}
- Date: {{date}}
- Commit: {{commit}}
- Product type: {{the short name of the mix of traits}}
- Stage: {{prototype | live | business-critical}} -> {{the stage it must reach}}

<!-- Written by /zi-platform for a person who is not a developer, next to the draft. It shows the thinking behind it, so that
     nobody has to guess why. Evidence tags as in PLATFORM.md; what you expect but did not see is [inferred]. -->

## Short answers

<!-- The only part the owner is shown. One short answer each, 18 words at most, in words a ten-year-old knows. No file
     names, codes or technical terms. Everything below is the record behind it. -->

| Question | Answer |
|---|---|
| What is this project? | {{what it is, in everyday words}} |
| Is it built well? | {{yes, mostly, or no}} |
| Is it ready for real customers? | {{yes, or what is missing}} |
| What is good? | {{what to keep}} |
| What is bad? | {{the worst problem}} |
| Is that serious? | {{yes or no, and why}} |
| What is the proof? | {{seen in the code, measured, or told by the owner; say if it was not tested}} |
| What is the fix? | {{the fix}} |
| What else needs fixing? | {{the next problems, or nothing}} |
| What must agents follow? | {{the most important rule}} |
| What do we not know? | {{what is missing}} |
| What do you need to do? | {{the one thing the owner decides}} |

## What kind of product this is

<!-- All eight traits, from references/product-shapes.md. -->

| Trait | Here | Evidence | What it decides |
|---|---|---|---|
| Money | {{here}} | {{evidence}} | {{what it decides}} |
| Sides | {{here}} | {{evidence}} | {{what it decides}} |
| Source of truth | {{here}} | {{evidence}} | {{what it decides}} |
| Undo | {{here}} | {{evidence}} | {{what it decides}} |
| Secrets | {{here}} | {{evidence}} | {{what it decides}} |
| Trust | {{here}} | {{evidence}} | {{what it decides}} |
| Shape of load | {{here}} | {{evidence}} | {{what it decides}} |
| Being offline or late | {{here}} | {{evidence}} | {{what it decides}} |

- Not: {{the nearest wrong type}} — {{the trait that rules it out}}

## The system today

```mermaid
flowchart TD
  {{the real parts and how they talk, named as in the code}}
```

## The system recommended

<!-- The same drawing with the changes, each marked with its decision (D1). If nothing should change: `- Same as today: <why>`. -->

```mermaid
flowchart TD
  {{the parts}}
```

## Parts of the system

<!-- Every part, from references/system-parts.md, judged against the stage it must reach. Verdict: right | good for now | wrong |
     missing | not needed | unknown. `wrong` and `missing` name their decision. `right` needs something seen. -->

| Part | Today | What this product needs | Verdict | Best fit, and why | Evidence |
|---|---|---|---|---|---|
| What only this product has | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Screens and apps | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Language and runtime | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Structure of the code | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| API and contracts | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Sign-in and permissions | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Main database | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Specialised storage | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Cache | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Background work and messages | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Files and media | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Outside services | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Security and compliance | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Hosting and releases | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Monitoring and support | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Testing | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Backup and recovery | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |
| Cost and team | {{today}} | {{need}} | {{verdict}} | {{best fit}} | {{evidence}} |

## Decisions

<!-- One block per choice that shapes the system, the good ones already made included. Keeping things as they are is always one
     of the options, written `keep … as it is`. "Then" is second-order thinking: what the choice causes, and what that causes next, with -> between steps,
     16 words at most each. An option has 14 at most. -->

### D1. {{the choice, as a question}}

- In plain words: {{what is at stake and what you advise, for somebody who has never seen code, 35 words at most}}
- Serves: N1
- Options: {{keep … as it is}}; {{another}}; {{another}}
- Chosen: {{one of the options, word for word}}
- Why: {{the reason, tied to the need and its priority}}
- Then: {{this choice}} -> {{what that causes}} -> {{what that causes next}}
- Gets worse: {{what this choice costs; every choice costs something}}
- At 10 times the size: {{what breaks first}}
- To undo it: {{how, and how hard}}
- Would change my mind: {{the fact or number that would reverse this}}
- Evidence: [verified: {{path}}:{{line}}]

## Challenge

<!-- The strongest objections to this design, from an agent that did not write it. Raised by: another agent | owner | same agent.
     Result: changed | kept | open. -->

| Objection | Raised by | Answer | Result |
|---|---|---|---|
| {{objection}} | {{who}} | {{answer}} | {{result}} |
| {{objection}} | {{who}} | {{answer}} | {{result}} |
| {{objection}} | {{who}} | {{answer}} | {{result}} |

## Interactions

<!-- Every area, or `n/a: why`. Decided in: D ids, P ids, or `open`. -->

| Area | How it works here | What breaks first | Decided in |
|---|---|---|---|
| Users and permissions | {{how}} | {{what}} | {{D1}} |
| Screens | {{how}} | {{what}} | {{D1}} |
| API | {{how}} | {{what}} | {{D1}} |
| Data and migrations | {{how}} | {{what}} | {{D1}} |
| Background work | {{how}} | {{what}} | {{D1}} |
| Outside services | {{how}} | {{what}} | {{D1}} |
| Money | {{how}} | {{what}} | {{D1}} |
| Security and privacy | {{how}} | {{what}} | {{D1}} |
| Failure and recovery | {{how}} | {{what}} | {{D1}} |
| Growth | {{how}} | {{what}} | {{D1}} |

## Questions answered

<!-- Answered by: code | measurement | owner | research | nobody yet. -->

| Question | Answer | Answered by | Evidence |
|---|---|---|---|
| {{question, as you would ask the owner}} | {{answer}} | {{who}} | {{evidence}} |

## Checklist

<!-- Result: yes | no | unknown | n/a (and why). A `no` is fine and useful; a `yes` without proof is not. -->

| Check | Result | Proof |
|---|---|---|
| The type follows from the traits, not from the name | {{result}} | {{proof}} |
| Keeping things as they are was weighed for every decision | {{result}} | {{proof}} |
| The simplest option that meets the needs was chosen | {{result}} | {{proof}} |
| Every lasting fact has one source of truth | {{result}} | {{proof}} |
| Every action that cannot be undone is checked before it happens | {{result}} | {{proof}} |
| Doing the same thing twice does no harm | {{result}} | {{proof}} |
| One user cannot reach another's data | {{result}} | {{proof}} |
| A database change can run while people use the system | {{result}} | {{proof}} |
| When an outside service fails, the user is told the truth | {{result}} | {{proof}} |
| The data can be restored, and somebody has tried it | {{result}} | {{proof}} |

## Least sure of

- {{what}} — {{what would settle it}}
