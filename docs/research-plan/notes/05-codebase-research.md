# Research, codebase arm: how senior engineers research a codebase (checked sources, 2026-12-08)

## 1. How they investigate (studies)

- **Comprehension is most of the job:** 78 professionals, 3,148 hours → ~58% of time on program comprehension
  (Xia et al., IEEE TSE 2018).
- **The questions follow an order** (Sillito, Murphy, De Volder, 44 question types, 4 categories):
  1. find a focus point ("where is this error produced?")
  2. expand it ("who calls this? what does it depend on?")
  3. understand a subgraph ("how do these functions cooperate?")
  4. relate subgraphs ("what breaks if I change this signature?")
- **What effective developers do** (Robillard, Coelho, Murphy 2004; only 5 subjects, 1 task, so hypotheses):
  - make and follow a detailed change plan;
  - investigate methodically, not by skimming and guessing;
  - use structurally guided searches (names, cross-references), not scrolling;
  - re-read the same code less;
  - keep detailed notes that name the methods to change;
  - "relevant information is discovered only if it is searched for explicitly" (skimmers scrolled past the key method).
- **Code search is constant:** Google developers search code ~12 times per weekday (median 6), mostly scoped to part
  of the repo, about a third by reformulating the query (Sadowski, Stolee, Elbaum 2015).

## 2. The "source of truth" files teams keep

| File | Holds | Kept how | Enforced? |
|---|---|---|---|
| `ARCHITECTURE.md` (matklad) | bird's-eye view · codemap ("where's the thing that does X?") · invariants (often "something is absent") · layer boundaries · cross-cutting concerns | short; only things unlikely to change; revisited a couple of times a year, not synced with code; **names files and types but does not link them (links go stale), readers use symbol search** | no |
| ADRs | one decision each: context, decision, status, consequences, alternatives | immutable; superseded by a new ADR | no |
| `CLAUDE.md` / `AGENTS.md` | project instructions loaded at every session start | under 200 lines; `@imports` organise but don't cut context cost | **no: "context, not enforced configuration"** |
| Fitness functions (ArchUnit, ArchUnitTS/Python, dependency rules) | executable architecture rules (dependency direction, no cycles, layer boundaries) | run in CI on every build | **yes: the build fails** |

**Answer to "is there a file with what can and can't be implemented?":** two kinds. Readable rules (ARCHITECTURE.md
invariants, ADRs, CLAUDE.md) tell humans and AI. Only executable rules (fitness functions in CI, plus our hooks) stop
a violation. Professional teams use both.

## 3. Paths and line numbers vs copying code

- **Don't copy code into a map.** Anthropic: keep "lightweight identifiers (file paths, stored queries, web links)" and
  load data just in time with tools; Claude Code loads CLAUDE.md up front and uses glob/grep for the rest (hybrid).
  Folder hierarchy, naming conventions and timestamps are signals in themselves.
- **Line numbers go stale.** matklad: name the entity, let symbol search find it.
- **So two different uses:**
  - the **map** names modules, types and functions (stable);
  - **evidence** cites `path:line` **at a pinned commit** plus a snippet copied by script (stable because pinned).

## 4. Index or search?

- **Claude Code dropped its vector index** (RAG + local vector DB) for agentic search (grep/glob/read). Boris Cherny's
  stated reasons: simpler, and no issues with security, privacy, staleness or reliability.
- **A symbol map is different from a vector index:** aider builds a map of the whole repo with tree-sitter (classes,
  functions, signatures), ranks files on a dependency graph (PageRank), and fits it to a token budget. It is
  regenerated, not hand-written, so it doesn't go stale.
- **Limit of grep:** conceptual questions ("where does authentication happen?") are hard with literal string matching;
  the codemap and symbol map cover that gap.

## 5. Proposed layers for our code arm (proposal, not decided)

```
L1 always loaded   CLAUDE.md / AGENTS.md      ≤200 lines: commands, conventions, pointers      human-written
L2 stable map      ARCHITECTURE.md            codemap by NAMES, invariants, boundaries         human-written, reviewed ~2×/year
L3 generated map   repo map (tree-sitter)     symbols + signatures, ranked, token-budgeted     script, per commit, never hand-edited
L4 decisions       ADRs                       why things are the way they are                  architect writes, immutable
L5 enforced rules  fitness functions + hooks  dependency direction, boundaries, invariants     CI + hooks: the only layer that blocks
```

Investigation procedure for a code sub-question:
1. Start from L1 + L2 (cheap), then L3 for symbols.
2. Sillito order: focus point → expand (callers, dependencies) → subgraph → relations.
3. Structural search first (symbol names, references), not reading files top to bottom.
4. A notes file lists each focus point as `path:line@commit` + why it matters.
5. Evidence = `path:line@commit` + snippet copied by script; behaviour claims proven by a probe run.
6. Findings go in the research index, so the next run doesn't re-investigate.

## Sources
- Xia et al. 2018, Measuring program comprehension (IEEE TSE)
- Sillito, Murphy, De Volder 2006/2008, questions programmers ask
- Robillard, Coelho, Murphy 2004, How effective developers investigate source code
- Sadowski, Stolee, Elbaum 2015, How developers search for code (Google)
- matklad 2021, ARCHITECTURE.md
- Anthropic, Effective context engineering for AI agents
- Claude Code docs, memory / CLAUDE.md
- aider, repository map with tree-sitter
- Fitness functions / ArchUnit (InfoQ; ArchUnit docs)
