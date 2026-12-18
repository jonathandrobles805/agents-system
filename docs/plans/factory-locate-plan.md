# Factory Step 3: locate (find exactly what must change)

Date: 2026-12-17 · Status: approved by the owner ("Close it, start Step 3"), 2026-12-17 · Builds on: factory-core map and impact (Step 0), the agreed goal (Step 1), triage (Step 2) · Source: "Software factory: how it works", Step 3

## What it does

`factory locate <goal.md> [--json]` (named `locate`: `scope-check` and `lib/scope.js` already exist for the write guard) turns an agreed goal into a list of files, symbols and line ranges. Each connected file gets one class, so builders read slices of code instead of whole sections. It is a script, so the same goal always gives the same list. An agent may add entries to the list later, but never remove one the script found (Step 3, rule 1).

## How it finds the lines (in order; each entry records which way found it)

1. **Blast radius.** `factory impact` on the goal's targets lists every connected file, in both directions.
2. **Symbols.** The goal names the changed symbols in its Contract rows and in `--change` (`remove:`, `rename:`, `type:`, `add:`). The map already records which names each importer takes from which file, and barrels resolve to the defining file. That gives each consumer the exact symbols it uses.
3. **Lines.** Each consumer's uses of those symbols are found as identifier matches with comments and strings skipped, using the existing source reader. This gives a `syntactic` line range per use. Route strings, event names and field names the compiler can't see come from the map's pack edges, which have their own lines.
4. **Compiler probe (optional, `precise`).** This runs only when the repo has its dependencies installed and a `tsconfig`. In a scratch copy, the probe applies the change to the contract, for example removing or renaming the symbol, and runs `tsc --noEmit`. Every error becomes a file and line marked `precise`. This follows Google's compiler-driven large-scale changes (*Software Engineering at Google*, ch. 22, abseil.io/resources/swe-book) and find-references indexes (Sourcegraph SCIP, github.com/sourcegraph/scip). Without dependencies, lines stay `syntactic`, and the output says so.

## Classes (the design's table)

| Class | Rule | Handled by |
|---|---|---|
| Must change | It uses a removed, renamed or retyped symbol (by probe or symbol match), or it is a target. | Specialist |
| Regenerate | A generated file (the map's generated tag) whose source is a target. | Script |
| Should change | Named by the goal (Implementation, Contract or acceptance criteria) but not forced. | Specialist, as a feature task |
| Verify only | Connected, and it uses the changed symbols, but not in a way that breaks (for example an additive change), plus the tests of must-change files. | Tests only |
| No impact | In the blast radius, but uses none of the changed symbols. | Nothing |

Two rules decide the class:

- **Additive changes:** these have no must-change consumers unless the goal names them.
- **Unknown coverage:** a file whose coverage is `unread` or `text-only` is never "No impact". It is "Verify only", with a reason, so nothing is silently safe.

## Output

The output has a `scope_version`, the goal path and its hash, the triage lane, and the entries:

```
{ file, class, symbols[], lines: [[start, end]], evidence: precise|syntactic|named-by-goal, why }
```

It also includes per-class counts and the impact status. Entries are sorted, and the output is byte-identical across runs.

## Done when (the owner's split gate, see Status; measured by an independent tester against each goal's real merged PR)

**The script** (`factory locate`, before any agent edits the list):

1. **Any-class recall:** the existing files the PR changed (code and config, not tests or docs) are in any class except No impact: recall ≥ 0.95. Verify only is never capped; `verify_top` (4× the Should budget) is the reading order shown first. No impact holds only files with no link, use or mention, plus docs, infra and tooling.
2. **Strict recall:** those files are in Must change, Should change or Regenerate: about 0.6, with Must change plus Should change at most 3× the PR's changed-file count (median).
3. **Lines:** where a Must change entry is located, the PR's changed hunks in it overlap a listed range: ≥ 0.8, reported separately for `syntactic` lines and for lines where the probe ran.
4. **Invariants:**
   - a target is always Must change;
   - an `unread` file is never No impact;
   - the output is byte-identical across runs;
   - an agent-added entry can't remove a script entry, which `factory locate --check` verifies.

**After the agent** adds files (new files and coding-time choices the goal cannot name; `locate --check` keeps every script entry): strict recall ≥ 0.9. The gate's scope check on the real diff catches the rest.

## Not in this step

Tickets, order and the routing manifest (Step 4), and running anything (Step 5 and later).

## Status

2026-12-17, closed by the owner at the short list ("Close at 3×, fix the 16 later"): on 30 goals vs their merged PRs, focus median 2.4× with strict file recall 0.64 (0.85 at 20×), Must-change line overlap 0.51, invariants and determinism pass (`factory-core/eval/reports/2026-12-17-locate-vs-merged-prs.md`). Open: 16 of 116 changed files are never listed or No impact — 9 config, JSON or generated files the map does not read, 7 with no code link; the Should ranking is the limit (recall at a fixed 3× list is 0.62). Misses are caught later by builder expansion requests and the gate's scope check on the real diff.

2026-12-17, gate split by the owner after the real-project test on Rallly (`factory-core/eval/reports/2026-12-17-rallly-steps1-4-review.md`): an independent reviewer showed a script can reach at most about 0.86 strict recall from the goal alone (new files and coding-time design choices are not in the code). The gate is now two-part: **the script** must reach recall ≥ 0.95 outside No impact, with a capped Verify-only list, and strict recall about 0.6 at ≤ 3×; **the 0.9 strict recall** is measured on the list after the agent has added files (`locate --check` keeps every script entry), and the gate's scope check on the real diff catches the rest.
