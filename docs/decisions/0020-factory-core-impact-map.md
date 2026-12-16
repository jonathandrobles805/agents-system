# 0020 factory-core: one impact graph, coverage reported, measured before trusted

Date: 2026-12-15 · Amended: 2026-12-15 (item 2, see the amendment at the end) · Status: proposed (needs the owner's approval)

## Context

factory-core (`factory-core/`) is Step 0 of the software factory: sections, cards, a system map and write permissions. Steps 1 to 4 ask the map "if this changes, what else must change?". Independent testers measured version 4 on nine projects (`factory-core/eval/`). Their findings, with evidence, are in `docs/research/factory-core-impact-map-gaps.md`. In short:

- The links the map records are real (96 of 100 sampled on the benchmark).
- It reads only JavaScript and TypeScript. Unread code looks the same as code nobody depends on.
- Folder-name guesses silently drop first-party code.
- Links made by framework convention or across processes (routes defined by file path, messages between an extension's processes, contracts by name) are not seen.
- The ranked list is no better than "every file in the same folder".

The map is only useful if an agent can trust both what it says and what it leaves out.

## Decision

1. **One graph, many producers.** Parsers, contract importers, convention packs, declared links, history and test coverage all write typed links into one graph. Each link records its type, its producer, the file and line behind it, and a confidence. Narrower views (for example, extension messaging only) are filters over this graph, never separate maps.
2. **Coverage is reported, never assumed.** Every file has a read level: precise, syntactic or unread. Impact output states its coverage, and lists unread files in affected sections as unknown. Skipped files are always listed with a reason. Vendored and generated code is decided from evidence and `.gitattributes`, never from folder names alone.
3. **The core holds no framework rules.** Framework and runtime conventions live in packs. Each pack has a detection rule, link rules that prefer generated typed artifacts, fixtures from at least two public projects it was not written against, and measured precision and recall. A pack that can't decide records "unknown", never a guess.
4. **Measured before trusted.** Every claim is precision or recall against a named source of truth: history replay, a compiler cross-check, an audited sample, or planted links. A change ships only if the independent testers find it improves its target on held-out data without making any benchmark project worse, and sampled precision stays at or above 95%.
5. **Nothing is dropped to shorten a list.** Impact returns a ranked "must review" list sized by a measured budget, plus the full set summarized by section.

## Alternatives rejected

- **Separate micro maps per concern:** impact must follow a chain across link kinds (import → port → message → method). Separate maps can't follow it.
- **More hand-written rules in the core:** each one fits the project it was written for and breaks others. The testers caught this directly (rules tuned to Actual found nothing on Outline).
- **Capping the list at N:** it silently drops real dependents, which is the failure the map exists to prevent.
- **Treating "no links found" as "covered":** it can't detect its own blind spots.

## Consequences

- **Easier:** an agent can tell "safe" from "not looked at"; new languages and frameworks arrive as packs without touching the core; every number has a source.
- **Harder:**
  - Each pack needs fixtures and a measurement before it ships.
  - Builds get heavier when compiler indexes (SCIP) are added.
  - Impact output is longer, because it reports coverage.
- **Private projects:** their measurements and inventories stay in their own repositories, never in this public one.

## Amendment, 2026-12-15: read states and optional parsers (owner's decisions)

The owner decided on 2026-12-15 that tree-sitter is an optional add-on, that the core stays zero-dependency, that `factory impact` exits 0 (complete), 3 (partial) or 4 (unknown) with `--allow-partial`, and that the research stays in this repository (`docs/research/factory-core-gap-1-measure-misses.md` to `factory-core-gap-9-init-from-manifests.md`). The plan is `docs/plans/factory-core-plan.md`.

Item 2 above names three read levels. It is replaced in that part by the states in `docs/research/factory-core-gap-2-unread-fail-safe.md`: `precise`, `syntactic` (with `partial`), `text-only`, `unread` with a closed reason, and `not_code`. A file in a language the core cannot read is `unread` with reason `no_extractor:<lang>` unless the optional tree-sitter add-on is installed, and impact reports it as unknown. The rest of item 2, and the other items, stand as written.
