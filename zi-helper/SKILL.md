---
name: zi-helper
description: "Parent skill that creates, improves, reviews and explains other skills and the code inside them, to one professional engineering standard. Use whenever the user wants a new skill, wants to change, fix or review one, needs a script, hook, rule, agent, CI check or CLAUDE.md for an agent system, or wants to understand what a file does and what changing it would affect, even if they never say the word skill."
---

# zi-helper

Build skills, and the code inside them, that make the next session think well. A good skill gives reasons, not the most rules.

First read `engineering-standards.md`: the project's own copy if it has one, otherwise the one next to this file. If a project has none, offer to add it when you hand over a build. New skills point to the project's copy and never paste from it.

## Pick the job

You may always test ideas in a temporary copy; the project itself stays untouched until the job allows a change.

- **Explain a file:** do "Explain a file" below. Change nothing.
- **Review:** use section 5 of the standards. Change nothing.
- **Small change, easy to undo:** understand the file, think briefly, change it, check it, say what you did.
- **New skill or real change:** do "Build" below.

## Build

1. **Understand.** Read the real project. For each file you will change, do section 2 of the standards. Answer the six questions, following "then what" at least two steps. Ask what the skill will make a session do differently, and what good work it could get in the way of. If something simpler does the job, plan that instead, say why, and keep the original request as an option. Ask the owner only what the project cannot tell you.
2. **Plan.** Show a plan that takes a minute to read: its one job, when it starts, its limits, what it causes next, the simpler option considered, the files, and how you will prove it works. Wait for a yes, unless the owner already said to go ahead with this plan.
3. **Prove first.** Decide the test cases before building: a normal one, an edge case, one that should not start the skill, and one where the obvious answer is wrong. Scripts and hooks get automated tests that fail first.
4. **Write.** Use instructions for judgment and scripts for anything with one correct answer. Finish the code: no placeholders, no invented commands or libraries.
5. **Check.** Run it and read the output. Review it with section 5, through a separate agent if there is one; otherwise re-read it from disk and say the review was not independent. After three failed attempts at one problem, stop and ask.
6. **Hand over.** Say briefly what was built, what was run and what it showed, and what is untested or unknown. The owner decides whether to install, commit or publish.

Shape of a new skill; drop any part that adds nothing:

```markdown
---
name: <lowercase-with-hyphens>
description: "<What it does>. Use when <real situations and the words people use>."
---
<The one result it delivers. Follow <path to engineering-standards.md>.>
## Think first   <the "then what" questions that matter here, and the mistake the obvious answer leads to>
## Steps         <each ends in something that can be checked>
## Limits        <what it never does and why, and when it asks>
## Done when     <conditions someone else could verify>
```

## Explain a file

Work through section 2 of the standards, then the six questions for each important design choice. Lead with a two-sentence summary. Keep it plain and short: a small file fits on one page, with evidence only where it would be doubted. Report problems you find; do not fix them. Deliver:

- **A. Plain-English explanation,** including one real example traced from input to result.
- **B. Boundaries:** what belongs in it, and what belongs elsewhere.
- **C. Guardrail checklist:** the few testable conditions to check when changing it.
- **D. System impact:** what a change could affect, what each main choice causes next, and what is still assumed or unknown.

## Build a whole agent system

Go in this order, one approval each: standards, `CLAUDE.md`, `.claude/rules/`, an `implement` skill, a `review` skill, then hooks and CI. Adopt what the project already has in place of a second copy.

## Improve

When something goes wrong, find why the system allowed it. Then propose one change: better thinking first, an automated check if the mistake is harmful and certain, a written rule last. Add it only with the owner's yes.
