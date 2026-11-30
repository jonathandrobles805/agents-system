# gpt-researcher: the `skills/` package and `gpt_researcher/skills/`

Source: gpt-researcher at commit 38bfe68 (a single-commit clone, so file history is not available). All paths are relative to the repo root.

## Summary

- The top-level `skills/` folder holds exactly one file, `skills/gpt-researcher/SKILL.md`, which is 12 lines (317 bytes) long. There are no `references/`, `scripts/` or asset files beside it (directory listing at 38bfe68; `skills/gpt-researcher/SKILL.md:1-12 @ 38bfe68`).
- Its frontmatter has only `name: gpt-researcher` and `description: Autonomous deep research from Codex via MCP` (`skills/gpt-researcher/SKILL.md:1-4 @ 38bfe68`).
- The body is aimed at Codex: "Use GPT Researcher from Codex via MCP." (`skills/gpt-researcher/SKILL.md:6-8 @ 38bfe68`).
- The "When to use" guidance is circular ("When you need gpt-researcher capabilities in your Codex workflow"), and for setup it points to the GitHub repo (`skills/gpt-researcher/SKILL.md:10-12 @ 38bfe68`).
- It defines no invocation contract: no MCP server name, no tool names, no parameters, no output format and no install steps (`skills/gpt-researcher/SKILL.md:1-12 @ 38bfe68`).
- Nothing in `gpt_researcher/`, `multi_agents/`, `deep_agents/*.py` or `evals/` refers to the SKILL.md or to "Codex". The only matches for `codex|SKILL.md|skills/gpt` are in the SKILL.md itself (grep at 38bfe68; `skills/gpt-researcher/SKILL.md:3-11 @ 38bfe68`).
- The in-scope MCP code is client-side: gpt-researcher connecting out to MCP servers (`gpt_researcher/mcp/__init__.py:1-9 @ 38bfe68`, `gpt_researcher/mcp/README.md:1-3 @ 38bfe68`). The MCP server the skill relies on is not in the folders studied (inferred).
- `gpt_researcher/skills/` is something else: the library's internal Python component classes (research, writing, context, scraping, curation, deep research, images), wired into the `GPTResearcher` agent (`gpt_researcher/agent.py:27-33 @ 38bfe68`, `gpt_researcher/agent.py:202-213 @ 38bfe68`).

## skills/ package

### Structure

```
skills/
└── gpt-researcher/
    └── SKILL.md      (12 lines)
```

This was checked with a directory listing at 38bfe68. There are no subfolders and no supporting files.

### Frontmatter

```yaml
---
name: gpt-researcher
description: Autonomous deep research from Codex via MCP
---
```

(`skills/gpt-researcher/SKILL.md:1-4 @ 38bfe68`)

- `name` matches the folder name `gpt-researcher`.
- `description` names the host (Codex) and the transport (MCP), but does not say what triggers the skill or what it produces.
- There are no other fields: no allowed-tools, version, license or dependencies.

### Instructions (the full body)

- Heading: "# GPT Researcher for Codex" (`skills/gpt-researcher/SKILL.md:6 @ 38bfe68`).
- One instruction line: "Use GPT Researcher from Codex via MCP." (`skills/gpt-researcher/SKILL.md:8 @ 38bfe68`).
- "## When to use" with two bullets (`skills/gpt-researcher/SKILL.md:10-12 @ 38bfe68`):
  - "When you need gpt-researcher capabilities in your Codex workflow"
  - "See https://github.com/assafelovic/gpt-researcher for full setup instructions"

There is no workflow, no example, no failure handling and no guidance on when not to use it.

## Invocation contract

### What the skill says

- Invoke gpt-researcher "via MCP" (`skills/gpt-researcher/SKILL.md:3 @ 38bfe68`, `skills/gpt-researcher/SKILL.md:8 @ 38bfe68`).
- For setup, see the upstream repo (`skills/gpt-researcher/SKILL.md:12 @ 38bfe68`).

### What it leaves out

The skill defines none of these (`skills/gpt-researcher/SKILL.md:1-12 @ 38bfe68`):

- **Inputs:** no query parameter, report type, source list, depth or breadth.
- **Outputs:** no report format, no citation format, no file location.
- **Tool names:** none, so an agent has to discover them from whatever MCP server is configured (inferred).
- **Prerequisites:** no API keys or environment variables.

### What the Python library would give an MCP wrapper (inferred, for context only)

The skill does not state any of this. It only shows what an agent would ultimately be driving.

- `GPTResearcher` is the entry class (`gpt_researcher/agent.py:42 @ 38bfe68`). It has a two-step API: `conduct_research(self, on_progress=None)` (`gpt_researcher/agent.py:364 @ 38bfe68`) and then `write_report(...)` (`gpt_researcher/agent.py:484 @ 38bfe68`).
- Deep research is a separate mode. `DeepResearchSkill` is built only when `report_type == ReportType.DeepResearch.value` (`gpt_researcher/agent.py:208-210 @ 38bfe68`), and its breadth, depth and concurrency come from config with defaults 4, 2 and 2 (`gpt_researcher/skills/deep_research.py:257-262 @ 38bfe68`). The skill's "Autonomous deep research" wording may refer to this mode (inferred).

## gpt_researcher/skills/ modules

These are not agent skills. They are internal Python classes, and each one takes the parent `GPTResearcher` instance as `researcher`. The package exports six of them (`gpt_researcher/skills/__init__.py:1-15 @ 38bfe68`). `DeepResearchSkill` is not in `__all__`, but `agent.py` imports it directly (`gpt_researcher/agent.py:30 @ 38bfe68`).

| Module | Class | One line | Cite |
|---|---|---|---|
| `researcher.py` | `ResearchConductor` | Plans the research and gathers context: query planning, web search, MCP retrieval, scraping | `gpt_researcher/skills/researcher.py:1-6 @ 38bfe68`, `:22 @ 38bfe68` |
| `writer.py` | `ReportGenerator` | Writes the report, the introduction and conclusion, subtopics and draft section titles | `gpt_researcher/skills/writer.py:1-5 @ 38bfe68`, `:20 @ 38bfe68`, `:49-243 @ 38bfe68` |
| `context_manager.py` | `ContextManager` | Retrieves and compresses context and matches similar content for queries | `gpt_researcher/skills/context_manager.py:1-5 @ 38bfe68`, `:19 @ 38bfe68` |
| `browser.py` | `BrowserManager` | Scrapes URLs and extracts their content; selects top images | `gpt_researcher/skills/browser.py:1-5 @ 38bfe68`, `:37 @ 38bfe68`, `:89 @ 38bfe68` |
| `curator.py` | `SourceCurator` | Ranks sources with an LLM for relevance, credibility and reliability | `gpt_researcher/skills/curator.py:1-5 @ 38bfe68`, `:20-28 @ 38bfe68` |
| `deep_research.py` | `DeepResearchSkill` (+ `ResearchProgress`) | Recursive breadth/depth research that collects learnings, then writes a final report through `run()` | `gpt_researcher/skills/deep_research.py:246-271 @ 38bfe68`, `:597-605 @ 38bfe68` |
| `image_generator.py` | `ImageGenerator` | Optional AI-generated images for reports; enabled only when a provider is available | `gpt_researcher/skills/image_generator.py:1-5 @ 38bfe68`, `:75-81 @ 38bfe68` |
| `__init__.py` | (none) | Re-exports six of the classes above | `gpt_researcher/skills/__init__.py:1-15 @ 38bfe68` |

They are wired into the agent as attributes: `research_conductor`, `report_generator`, `context_manager`, `scraper_manager`, `source_curator`, an optional `deep_researcher`, and `image_generator` (`gpt_researcher/agent.py:202-213 @ 38bfe68`).

## Weaknesses or gaps

- **Nothing to act on.** The skill has a single instruction line and no steps (`skills/gpt-researcher/SKILL.md:8 @ 38bfe68`). An agent that loads it learns only that an MCP route exists.
- **Weak trigger.** "When you need gpt-researcher capabilities" assumes the agent already knows what those capabilities are (`skills/gpt-researcher/SKILL.md:11 @ 38bfe68`). The description does not name the task types the skill is for, such as multi-source web research or cited reports (inferred).
- **No contract.** It names no MCP server or tools, and gives no inputs, outputs or errors (`skills/gpt-researcher/SKILL.md:1-12 @ 38bfe68`).
- **Setup is only a link.** The skill defers to an external URL instead of bundling `references/` (`skills/gpt-researcher/SKILL.md:12 @ 38bfe68`).
- **Tied to one host.** The title and body name Codex only (`skills/gpt-researcher/SKILL.md:3-11 @ 38bfe68`), even though the format itself is generic (inferred).
- **Orphaned from the code.** No code or eval in scope refers to it, and the in-scope MCP code is client-side, not a server (`gpt_researcher/mcp/README.md:14-24 @ 38bfe68`). The MCP server it depends on is maintained somewhere else, or not at all (inferred).
- **Name collision.** "skills" means two different things in this repo: the agent-skill folder and the internal Python classes (`gpt_researcher/skills/__init__.py:1-15 @ 38bfe68`). This invites confusion.

## Files to read to build something similar

| Path | Why |
|---|---|
| `skills/gpt-researcher/SKILL.md` | The whole skill: the minimal frontmatter and body to improve on |
| `gpt_researcher/agent.py` | `GPTResearcher` constructor, `conduct_research` and `write_report`: the API a wrapper or MCP tool would expose (lines 42, 364, 484) |
| `gpt_researcher/skills/__init__.py` | The list of internal components, so they are not confused with the agent skill |
| `gpt_researcher/skills/deep_research.py` | The breadth/depth "deep research" mode the description seems to point to (lines 257-262, 597) |
| `gpt_researcher/skills/researcher.py` | How the research step plans queries and gathers context, including through MCP |
| `gpt_researcher/skills/writer.py` | What the report output looks like and how it is produced |
| `gpt_researcher/mcp/README.md` | The repo's MCP integration, which is client-side; shows what MCP config looks like on the gpt-researcher side |
