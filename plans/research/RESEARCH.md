# Research for the research skill

Sources marked "notes" are in `docs/research-plan/notes/` on the branch `docs/research-plan`.

## What do others use, and does it fit us?
- Answer: Anthropic's system uses a lead agent, parallel searchers and a separate citation agent: use it, because we also need proof per claim. LangChain's open_deep_research puts its search limits in code: use it, because prompts get skipped. gpt-researcher lists every page it visited and checks no claim: don't use that, because a visited page is not proof.
- Source: notes/02-references.md, sections 1, 2 and 6 (read 2026-12-03 and 2026-12-04, code at pinned commits)
- Changes the design: separate checker (part 7), limits in code (part 2), reference list built only from cited sources (part 9)

## How can the script start separate agents without a paid API key?
- Answer: `claude -p` runs one agent from a script. Its `--bare` mode ignores the subscription login and needs an API key. `--safe-mode`, `--tools ""` and `--strict-mcp-config` turn off custom files, tools and servers. We have not run this combination yet.
- Source: https://code.claude.com/docs/en/headless and `claude --help` (both read 2026-12-23); the combination itself is not proven
- Changes the design: a 1-hour test comes before part 1, started from Claude Code's own Bash tool

## Can `claude plugin eval` test the agents?
- Answer: Probably not. Inside an eval, shell commands can't read the home folder or Claude's settings, and reach only the domains you allow. An agent started from a script there would likely be unable to sign in.
- Source: https://code.claude.com/docs/en/plugin-evals (read 2026-12-23); "unable to sign in" is our conclusion, not proven
- Changes the design: evals use recorded agent answers, which prove the scripts but not the agents; the answer key runs with real agents from the user's terminal

## How many searches are enough?
- Answer: No source proves a number. The user's starting point is 3, then 3 more, then 2 more. LangChain's prompts say 2 to 3 for simple questions and 5 at most for hard ones.
- Source: notes/08-handoff.md decision D5; notes/02-references.md section 2
- Changes the design: every number sits in `assets/limits.json`, and the answer key decides

## What can go wrong when an agent reads a web page?
- Answer: The page can contain orders for the agent, or point the script to an internal address. An existing script, `fetch.js`, blocks internal addresses and re-checks every redirect.
- Source: notes/04-end-to-end.md section A6; `fetch.js` and its tests on the branch `skill/zi-research`
- Changes the design: agents that read pages get no tools; only `fetch.js` fetches; the threat model comes before part 1
