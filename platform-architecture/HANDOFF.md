# Handoff: `zi-platform`

Written 2026-12-22 by the Claude that worked on it on 21 and 22 December. For the next Claude. Read this first, then `PLAN.md` section 3 (the owner's rules) and `LESSONS.md`.

## What the skill is

`zi-platform` acts as a software architect for **any** project, one that exists or just an idea. It has four phases: Discover, Define, Design, Enforce. **Only Phase 1, Discover, is built.** It reads a project it has never seen, interviews the owner, and writes a record: what the project is, how it behaves and what is wrong with it. Every claim cites a file and line, and a separate Verifier judges it.

- Repository: `jonathandrobles805/agents-system` (public). Branch: `wt/plan-1.9`. Folder: `platform-architecture/`.
- The skill is `zi-platform/`. The tests are in `tools/`: `node tools/regression/run.js scripts` (98 of 98) and `node tools/check_skill.js` (0 problems).
- `wt/platform-architecture` is the older branch this one grew from. Nothing has been merged.
- Work on `zi-map` and the "factory" is on other branches. It is a different project. Do not mix them.

## Where it stands

**The goal is not met:** at least 95% of 30 random claims correct on a new project, and no important problem missed.

| Test | Result |
|---|---|
| Umami, run 2 | 97.2% (before behaviour claims existed) |
| Flaskbb and Linkding, first audit | 73.3% each |
| The same 60 claims, new audit | Flaskbb 80.0%, Linkding 93.3%, together 86.7%. Other rules, so not comparable with 73.3% |
| New Verifier on the 8 wrong claims | Rejected 5. Also rejected 10 of the other 52; some of those were right |
| Pilot 1: one short fact for each claim | 61 of 61 correct, but 2 of 45 important findings kept their meaning. Failed |
| Pilot 2: whole findings | 47 of 51 correct (92.2%); 3 of 3 high and 6 of the 13 reported medium findings kept their meaning. Failed |

The pilots covered one part of Linkding, one run each. **The old and new versions were never run side by side, so nobody can say that either pilot beat the old skill.**

## What is in the code now

- **Kept:** a stricter `agents/verifier.md` (45 of 45 cases); verdicts must name a real line, its quote and searches that are run again; they must match a saved answer; one agent counts once; part descriptions are judged; `today.json` must match its parts; `run-cli` works with the real `claude` command.
- **Removed:** the writing rules of plans 1.8 to 2.0. The Reader is the original.
- **Left over:** `scope.js`, and the lines on scopes and effects in `verifier.md` and `verify_claims.js`, exist to read the pilots' records. They can go.
- `reader.md` and `gap-hunter.md` still hold an example the project's own Umami audit contradicts ("every later event is dropped"). It teaches overstatement. Fix it.

## The real problem, in the owner's words and mine

The skill has not yet done anything useful for the owner on a project. It writes 400 to 600 claims that nobody will read, there is nothing to look at, and each failure led to more rules and more tests. **Do not continue that.** I did, and it was the main mistake.

The most useful output so far is the problem list: all 43 problems of the Flaskbb run passed the audit.

## What I would do next (proposed, NOT approved)

1. **One clear page at the front of Phase 1:** a picture of the system, the biggest problems with file and line, and what to fix first. The full record stays behind it. Build it from the finished Flaskbb run, which costs no agents.
2. **Check what matters:** a Verifier for each serious problem. Minor facts get the script check alone and are labelled so.
3. Only then measure again, old and new side by side.

Tell the owner what you will do and wait for a yes before you build.

## How the owner wants to work

- Short answers in plain English. Say what is not certain; he asks for "100% sure" and must get the truth.
- He gave a playbook for building skills: find real failures first; one small change at a time; a separate tester writes a test that fails first, and it is locked; at most 3 tries; at most 2 review rounds, blockers only; a budget set before the start; every decision logged. Ask him for the full text.
- Stay on this skill. Do not invent a new one, and do not touch his other projects.
- He wants to use the system on many projects and to publish it. Do not work on publishing unless he asks.
- Another agent, on his Mac, runs the expensive steps. Give it exact prompts with limits. It is careful and has caught faults in these tools.

## Where things are

| What | Where |
|---|---|
| Every failure and its lesson | `LESSONS.md` |
| What Anthropic and others do, with sources | `BEST-PRACTICES.md`. The eight gates there are an idea; most are not built |
| The history of plans 1.8 to 2.1 | `IMPROVEMENT-PLAN.md`, `PLAN.md` change log |
| Stopped; do not run | `RUNBOOK.md`, `PILOT-2.md` |
| The real runs, audits and pilots | Private repository `zi-runs`. I never had access; its results reached me through the owner |

## Open

- `FINAL-SCORED-REPORT-FLASKBB.md` lists security problems of a real project in this public repository. The owner has been told, and has not decided.
- `zi-runs` must stay private.
- The owner has not yet said yes to the page, to the gates or to judging 10 claims himself.
