# Factory Step 2: triage (pick the lane)

Date: 2026-12-17 · Status: approved by the owner ("go ahead"), 2026-12-17 · Builds on: factory-core impact (Step 0), the agreed goal (Step 1) · Source: "Software factory: how it works", Step 2

## What it does

`factory triage <goal.md>` reads an agreed goal and runs `factory impact` on the goal's own impact targets. It then prints one lane, the reason for it, which steps run, and which reviewers are needed. The output is plain JSON, from a script with no agent, so the same goal always gets the same lane.

## Inputs (all already produced by Steps 0 and 1)

| Input | From |
|---|---|
| Targets | the goal's `[verified: factory impact …]` tags |
| Change type, Compatibility | goal fields |
| Sections touched, contracts crossed (`consumed_by_sections`), risk tags, outside consumers, complete/partial/unknown | `factory impact` |

## Lanes (first rule that matches, top down)

| Lane | Rule |
|---|---|
| 3 · Structural | Change type `migration`, or Compatibility breaking, or 2+ contracts crossed, or outside consumers affected, or 3+ sections |
| 2 · Cross-section | 1 contract crossed, or 2 sections, or any risk tag |
| 1 · Local | one section, several files |
| 0 · Trivial | one file, one section, no contract, no risk tag |

What each lane runs (`runs[]`): 0 one specialist → gate → automated checks; 1 short plan → one specialist → gate → one reviewer; 2 plan and frozen contract → research → specialists in order → gate → routed reviewers; 3 research comparing options → architecture decision → full plan → specialists → gate → full review.

Three rules are applied after the table:

- **Partial impact:** lanes 0 and 1 go up by one, so an incomplete answer is never treated as safe; lane 2 never goes to 3 for it, because partial is normal on a real repo (revised 2026-12-17 after the first eval: 26 of 30 in lane 3).
- **Unknown impact:** the lane is at least 2.
- **Risk tags:** they always add their reviewers and force lane 2 or higher.
- **Escalate, never downgrade:** `--prev <triage.json>` keeps the higher of the two lanes.

Risk-tag reviewers default to:

| Risk tag | Reviewer |
|---|---|
| auth, payments, secrets | security |
| migrations | data |

`sections.json` can override these with `risk_reviewers`.

## Done when (measured by an independent tester, not the builder)

1. **Invariants hold on every case:**
   - a risk tag means lane 2 or higher, with its reviewer;
   - `migration` or breaking means lane 3;
   - partial impact is never lower than the same complete impact would be;
   - `--prev` never lowers the lane;
   - the same input always gives byte-identical output.
2. **Agreement with blind hand labels:** on 30 merged PRs from the public eval repos (talisman, medusa, saleor, unleash, vendure), labelled by the tester from the lane definitions alone, the lane matches at least 80% of the time, and is lower than the label at most 5% of the time.
3. **The spread matches the design:** most of the 30 land in lanes 0–1, and at most a third land in lane 3.

## Not in this step

Impact classification (Step 3), tickets and order (Step 4), and running the lanes (Step 5 and later).
