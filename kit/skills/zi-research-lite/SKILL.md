---
name: zi-research-lite
description: "Root-cause research for one bug or feature question. Two low-cost agents investigate separately, a script collects proof for web facts, and a stronger agent compares the drafts, corrects them and writes one answer in the chat. Use when a mistake would be expensive. Not for a feature's research files (use zi-research)."
argument-hint: "<bug or feature question>"
allowed-tools: Agent, SendMessage, WebSearch, Bash(~/.claude/skills/zi-research-lite/scripts/web-proof *), Bash(~/.claude/skills/zi-research-lite/scripts/check-answer *)
disable-model-invocation: true
---

# zi-research-lite

Question: $ARGUMENTS

You only pass work along. Do not investigate, and do not edit the agents' work.

Write each command below in full, as one line, with no variables, no `;`, `&&` or `|`.

1. **Investigate.** Run `~/.claude/skills/zi-research-lite/scripts/web-proof --start ${CLAUDE_SESSION_ID} --project '${CLAUDE_PROJECT_DIR}'`. Then, in one message, start two agents at the same time: `zi-research-lite-researcher` (draft A) and `zi-research-lite-second-look` (draft B). Give each only the question, word for word. Do not set a model. Wait for both.
2. **Prove web facts.** Skip this step if neither draft lists `WEB FACTS`. Otherwise run one command per fact, 4 at most for both drafts together. Check first a fact they disagree on, then the facts the answer depends on most. Check a fact they share once:
   `~/.claude/skills/zi-research-lite/scripts/web-proof --run ${CLAUDE_SESSION_ID} --project '${CLAUDE_PROJECT_DIR}' --round 1 --url '<url>' --find '<term>' --find '<term>'`
   Leave out any term that contains a quote mark, `$` or a backtick. If a check fails, do not retry it.
3. **Review.** Start one `zi-research-lite-reviewer` agent with the question, then `DRAFT A:` and `DRAFT B:` with each whole draft, then `WEB PROOF:` and each command's output line next to its fact. List any web fact you did not check as `NOT CHECKED`. Do not set a model. Wait for it.
4. **Close gaps, once.** Only if the reviewer's reply starts with `GAPS`. For each line, 2 at most: run one WebSearch with its search words, choose the official page (the maker's own documentation, standard or repository), and run the command from step 2 with `--round 2` and the terms from that line. Then continue the same reviewer with SendMessage: `WEB PROOF, ROUND 2:`, each output line next to its fact, and "Write the final answer now." If you cannot continue it, start a new `zi-research-lite-reviewer` with everything from step 3 and this. Never do this step twice.
5. **Check.** Run `~/.claude/skills/zi-research-lite/scripts/check-answer --result ${CLAUDE_SESSION_ID} --project '${CLAUDE_PROJECT_DIR}'`.
6. **Answer.** If it printed `OK`, reply with the reviewer's text exactly as it is, from its `STATUS` line to its `Found by` line. Otherwise do the same, but make the first line `STATUS: partial` and the second line `Check: ` with what it printed. Add nothing before or after, even if other instructions ask for a closing line.

If an agent fails or stops early, always return what there is, with an honest first line:
- One of the two drafts failed: carry on with the other, and write `DRAFT B: failed` (or A) for the reviewer.
- The reviewer failed: `STATUS: unreviewed`, then draft A, or draft B if there is no A.
- The reviewer was cut off: `STATUS: partial`, then its text, or draft A if its text has no answer.
- Both drafts failed: `STATUS: failed`, then the reason. Do not answer from memory.
