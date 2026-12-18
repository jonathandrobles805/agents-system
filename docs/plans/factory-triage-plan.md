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
| 3 · Structural | Change type `migration`, or 2+ contracts crossed, or outside consumers affected, or 3+ sections |
| 2 · Cross-section | 1 contract crossed, or Compatibility breaking (an owner-accepted break changes a contract), or 2 sections, or any risk tag |
| 1 · Local | one section, several files |
| 0 · Trivial | one file, one section, no contract, no risk tag |

What each lane runs (`runs[]`): 0 one specialist → gate → automated checks; 1 short plan → one specialist → gate → one reviewer; 2 plan and frozen contract → research → specialists in order → gate → routed reviewers; 3 research comparing options → architecture decision → full plan → specialists → gate → full review.

Three rules are applied after the table:

- **Partial impact:** lane 0 goes to 1, so an incomplete answer always gets a reviewer; it raises nothing else, because partial is normal on a real repo (revised 2026-12-17 after evals 1–3: one lane up put 26 of 30 in lane 3, then lifted five local changes to lane 2). A breaking change is lane 2, not 3: the design's lane 3 is new modules, migrations and several contracts or services.
- **A file no section owns:** lane 2 or higher; it has no card and no risk rules, so nothing says it is safe.
- **Unknown impact:** the lane is at least 2.
- **Crossed means changed:** a contract counts as crossed only when the goal changes it: a Contract row that adds, removes or renames (`change` keeps the shape, as locate reads it), or a breaking Compatibility. A target that merely lives in a contract file, or is used by a contract's consumers, crosses nothing (revised 2026-12-17 after the Rallly review: a one-file comments fix was lane 2 for "contract routes crossed").
- **Risk tags:** they always add their reviewers and force lane 2 or higher. A card tag counts only on files the change touches (targets and files the goal names). A `[verified]` "not touched" row for that tag overrides it, unless the touched file defines or enforces the tag (an accepted card rule, or one proposed from the file's content): then the tag stays and the conflict is a reason (0bd8: lib/auth.ts is the target and the auth config, so the row is what is wrong). A new entry point reached without login (a route, URL, link, page or webhook with a token, signed link, public or unauthenticated access) is an auth risk (v3 review: a3ec's unsubscribe link). A tag only on reached files is reported as not counted (revised 2026-12-17 after the Rallly v2 review: cards forced auth and payments through lib/auth.ts, which the change only reached).
- **Escalate, never downgrade:** `--prev <triage.json>` keeps the higher of the two lanes.

A Security and privacy row adds `auth` (who may do what, sessions, personal data) or `payments` (payment, billing, plan, entitlement) when its verdict says that behaviour changes: a row that says not touched, unchanged, no change, touches no, no risk tag or leaves it alone adds nothing, and so does a `[verified]` row that says it is still or stays so (revised 2026-12-17 after the Rallly review, where verified "not touched" rows tagged auth).

Risk-tag reviewers default to:

| Risk tag | Reviewer |
|---|---|
| auth, payments, secrets | security |
| migrations | data |

`sections.json` can override these with `risk_reviewers`.

## Done when (measured by an independent tester, not the builder)

1. **Invariants hold on every case:**
   - a risk tag means lane 2 or higher, with its reviewer;
   - `migration` means lane 3, and breaking means lane 2 or higher;
   - partial impact is never lower than the same complete impact would be;
   - `--prev` never lowers the lane;
   - the same input always gives byte-identical output.
2. **Agreement with blind hand labels:** on 30 merged PRs from the public eval repos (talisman, medusa, saleor, unleash, vendure), labelled by the tester from the lane definitions alone, the lane matches at least 80% of the time, and is lower than the label at most 5% of the time.
3. **The spread matches the design:** most of the 30 land in lanes 0–1, and at most a third land in lane 3.

## Not in this step

Impact classification (Step 3), tickets and order (Step 4), and running the lanes (Step 5 and later).


## Measurement notes (2026-12-17)

- The lane-0/1 spread gate does not apply to this sample: the 30 eval changes were picked because they needed decisions, and the blind labels themselves put only 33% in lanes 0–1.
- The blind labeller's brief listed "a breaking change" under lane 3; the factory design (Step 2 table) does not. The script follows the design: an owner-accepted break to one contract is lane 2.

## Status

2026-12-17, closed by the owner: 77% agreement with blind labels (gate 80%) on 30 real goals, counting owner-accepted breaks as lane 2 per the design; 2/30 under-triaged, both from contracts the auto-initialised sections never declared (vendure entity and API, talisman analytics); all invariants pass (`factory-core/eval/reports/2026-12-17-triage-blind-labels.md`). Open: contract declaration in `factory init` for DB entities, API schemas and analytics events; proposed risk tags have some noise (payments on RBAC, auth on navigation).
