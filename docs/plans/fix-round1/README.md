# Fix round 1: ranked root causes from final-test run 2

Source: four independent read-only analysts. Their tables are kept here as triage-plan.md, locate.md, intake-setup.md and grader.md. Every fix is general, test-first, and cites the run-2 failure it closes.

## Order (P0 first)

| # | area | root cause | fix | proof |
|---|---|---|---|---|
| 1 | grader (tooling) | free-text evidence: bare names, "goal D1", broken quotes | evidence `{path,line,quote}`, whole-line quote, raw-mark kappa plus validity gate, list-aware control matcher | replay run 2: agreement 0.957, controls item-10 and item-2 caught |
| 2 | map | init writes overlapping sections and exits 0 | refuse overlaps; harness runs `factory sections` | item-3 and item-9 fixtures: 0 overlaps |
| 3 | locate | contract field names matched as bare words, unbudgeted Must | members only in importing files; common names never Must; caller tier | focus ≤ 3x, strict recall ≥ 0.6 |
| 4 | locate | narrow ranges, import block missing, Drizzle out not read | whole declaration up to 400 lines, import header, read ORM configs | Must hunks ≥ 0.80 on replay |
| 5 | triage | sections from impact only; goal contracts and migrations ignored; no secrets tag | count Domain and new files; new contract or migration means lane 3; secrets tag | items 2, 4, 9 go to lane 3; item-8 gets a security reviewer |
| 6 | intake | no allowed default, no question budget | `[assumed]` rows reviewed at approval; budget 1 clear, 5 vague | replay 157 logged questions |
| 7 | intake | Consumers cap bends goals | one bounded list; targets cannot be dropped | 80-sibling fixture |
| 8 | map | one review item per file; first dependency type wins | folder plus exceptions; one conflict item per package; top 20 by risk | first list ≤ 20 on the Dokploy fixture |
| 9 | lower | lane-0 rule, rpc resolution, symbol-level risk tags, CSS and pages router, permission registries | as in the area tables | unit fixtures |

## Rules

- Builders do not write their tests: an independent tester writes failing tests from the area table first.
- Grader fixes are tooling. They are recorded separately and never count as factory improvement.
- Proof is a fresh run on new items under a new freeze. Replays only check that a fix does what it claims.
