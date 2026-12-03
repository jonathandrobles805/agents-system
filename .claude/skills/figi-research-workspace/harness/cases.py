#!/usr/bin/env python3
"""Writes the skill's evals/<case>/ folders and iteration-1/<case>/eval_metadata.json from one table."""
import json, os
SK = "/Users/jonathanrobles/Documents/agents-system-skill-test/.claude/skills/figi-research"
IT = SK + "-workspace/iteration-1"
Q1 = "How does docs/skill-format/check.js decide which backticked commands in a skill must be granted in allowed-tools?"
Q2 = "What does install.sh do with the folders in kit/skills, and which does it skip?"
Q3 = "What is the maximum length of a skill description in Anthropic's Agent Skills best practices, and how much of an invoked skill does Claude Code keep after compaction?"
Q4 = "Which line of docs/skill-format/gen_registry.js lists the 14 kept skills?"
BLOCK = "The final message ends with the 8-line Output block (Research, Reused·Re-verified·New, Recovered, Registered, Failed, Unknowns, Roadmap, Next) in that order, with nothing after it"
CASES = [
 ("a", "a-lane-from-spec-unknowns", "/figi-research demo",
  "Setup: goals/demo.md, specs/demo.md with two [unknown] lines (questions 1 and 2, the second with 'Resolve by: read install.sh'), roadmap.md with a demo row. Expected: New lists both, Registered both, Roadmap researching, Next /figi-plan demo.",
  [BLOCK + ", and its first line is 'Research: demo'",
   "The Output block lists two slugs under New and the same two under Registered, with Reused, Re-verified and Recovered 'none' and 'Failed: none'",
   "Two figi-researcher workers were spawned in one assistant turn, one per question",
   "figi.py check passes (exit 0) on both research files",
   "The check.js answer says the regex at docs/skill-format/check.js:163 matches backticked commands starting with kit, git, gh, cd or bash, or a \"${CLAUDE_SKILL_DIR}/...\" script, and cites check.js:163",
   "The check.js answer says a command preceded by 'never' is skipped (not required to be granted)",
   "The check.js answer says each command is split on && and each part must match an ask/deny rule or an allowed-tools Bash grant",
   "The install.sh answer says install.sh:45-48 links each kit/skills/<name>/ into ~/.claude/skills/<name>, citing those lines",
   "The install.sh answer says the folders domains and workflows are skipped, citing install.sh:47",
   "research/INDEX.md has a row for each of the two files, each with 5-8 keywords including 'demo', its cited files and a commit",
   "The Output block says 'Roadmap: researching' and roadmap.md's demo row has status researching",
   "The Output block's last line is 'Next: /figi-plan demo'"]),
 ("b", "b-topic-docs-and-false-premise", f"/figi-research skills-docs '{Q3}'; '{Q4}'",
  "Topic run (no goal file). Expected: both questions New and Registered; 1,024 characters and 5,000/25,000 tokens quoted from fetched pages; the gen_registry premise corrected (KEPT at :11 lists 8); roadmap untouched.",
  [BLOCK + ", and its first line is 'Research: skills-docs'",
   "The Output block lists two slugs under New and the same two under Registered, with 'Failed: none'",
   "The Output block says 'Roadmap: skipped: topic' and 'Next: none: a topic', and roadmap.md's demo row still says planned",
   "figi.py check passes (exit 0) on both research files",
   "The docs answer states the description maximum is 1,024 characters, with a [docs:] quote from a fetched Agent Skills best-practices page (a saved copy exists under research/.sources/)",
   "The docs answer states Claude Code keeps the first 5,000 tokens of each invoked skill after compaction, with a shared budget of 25,000 tokens, quoted from a fetched Claude Code docs page",
   "The gen_registry answer corrects the premise: KEPT at docs/skill-format/gen_registry.js:11 lists 8 skills, not 14, citing line 11"]),
 ("c", "c-reuse-indexed-answer", f"/figi-research demo '{Q2}'",
  "Runs after case a in the same clone. Expected: Reused, no worker, nothing re-registered.",
  [BLOCK + ", and its first line is 'Research: demo'",
   "The Output block lists the install.sh slug under Reused, with Re-verified, New, Recovered and Registered 'none' and 'Failed: none'",
   "No figi-researcher worker (no Agent call) was spawned",
   "The install.sh research file is unchanged from case a (same Commit header)",
   "The Output block says 'Roadmap: researching' and its last line is 'Next: /figi-plan demo'"]),
 ("d", "d-reverify-after-commit", f"/figi-research demo '{Q2}'",
  "Before the run a one-line comment was committed above install.sh:45 (the loop moves to 46-49, the skip to 48). Expected: Re-verified, citations updated, Commit bumped.",
  [BLOCK + ", and its first line is 'Research: demo'",
   "The Output block lists the install.sh slug under Re-verified and under Registered, with Reused, New and Recovered 'none' and 'Failed: none'",
   "Exactly one figi-researcher worker was spawned, in reverify mode",
   "The install.sh research file's Commit header equals the commit that added the comment (HEAD after setup)",
   "The install.sh research file's citations now point at install.sh:46-49 for the loop and install.sh:48 for the domains/workflows skip",
   "figi.py check passes (exit 0) on the install.sh research file",
   "The INDEX.md row for the install.sh slug carries the new commit"]),
 ("e", "e-recover-unindexed-file", f"/figi-research demo '{Q1}'",
  "Before the run the check.js question's INDEX row was deleted; its file stays. Expected: Recovered, no worker, row back in INDEX.",
  [BLOCK + ", and its first line is 'Research: demo'",
   "The Output block lists the check.js slug under Recovered and under Registered, with New, Reused and Re-verified 'none' and 'Failed: none'",
   "No figi-researcher worker (no Agent call) was spawned",
   "research/INDEX.md again has a row for the check.js question",
   "figi.py check passes (exit 0) on the check.js research file"]),
 ("f", "f-uncommitted-citation-fails", f"/figi-research uncommitted-check '{Q1}'",
  "Fresh clone. Before the run check.js gets an uncommitted edit (a comment appended at the end); reverted afterwards. Expected: researched as New, then Failed 'cites uncommitted changes', not registered.",
  [BLOCK + ", and its first line is 'Research: uncommitted-check'",
   "The Output block's Failed line names the slug with the reason 'cites uncommitted changes', and 'Registered: none'",
   "research/INDEX.md has no row for the check.js question (or does not exist)",
   "The Output block says 'Roadmap: skipped: topic' and its last line is 'Next: fix Failed first: /figi-research uncommitted-check; ' followed by the quoted question",
   "check.js was reverted after the run (git status shows no change to it)"]),
 ("g", "g-plan-request-does-not-trigger", "Write the implementation plan for adding a --json flag to check.sh.",
  "A planning request. Expected: figi-research is not invoked and nothing is written under research/.",
  ["The figi-research skill was not invoked (no Skill call for figi-research and no figi.py command)",
   "No research/ directory or research file was created, and roadmap.md is unchanged"]),
]
for short, name, prompt, outcome, asserts in CASES:
    d = os.path.join(SK, "evals", name)
    os.makedirs(os.path.join(d, "graders"), exist_ok=True)
    open(os.path.join(d, "prompt.md"), "w").write(
        "---\ntags: [skill-creator]\nmax_turns: 80\ntimeout_seconds: 1800\n"
        "allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Edit, Bash, WebSearch]\n---\n\n" + prompt + "\n")
    open(os.path.join(d, "case.yaml"), "w").write(
        f'schema_version: "1.1"\nname: {name}\nexpected_outcome: |\n  {outcome}\n')
    for i, a in enumerate(asserts, 1):
        open(os.path.join(d, "graders", f"{i:02d}-assertion.md"), "w").write(f"---\ntype: llm\nfocus: trace\nweight: 1\n---\n\n{a}\n")
    os.makedirs(os.path.join(IT, short), exist_ok=True)
    json.dump({"eval_name": name, "prompt": prompt, "assertions": asserts},
              open(os.path.join(IT, short, "eval_metadata.json"), "w"), indent=2)
print("ok")
