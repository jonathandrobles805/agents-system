# Root cause: 3_locate, Dokploy final test run 2

Analysis only. No code was changed. Sources: `eval/reports/2026-12-22-final-test-run2.md` (3_locate section), `/home/claude/final/res/<id>/locate.json`, `out/<id>/goal.md`, `private/items.json`, the per-item maps in `/home/claude/final/work/<id>/factory/map/map.json` (each at its item's base; `setup/source/factory/map` is the map at item-2's base and has no `dns-provider.ts` node), base-side `git diff -U0`, `factory-core/lib/locate.js`, `docs/plans/factory-locate-plan.md`. The scorer's rules (`eval/final/score.mjs` and `score-helpers.mjs`) reproduce exactly: 79/186 Must hunks, and 724 and 460 Must+Should entries. The simulations below are reconstructions from the saved outputs, not reruns of locate.

## Summary (5 lines)

1. Focus: in items 3 and 9 the Should budget held (24 each). Must change has no budget, and 700 and 436 files landed there. Breaking-goal Contract rows that are **field names** (`type`, `content`, `serverId`) became op `type`. These names were then matched as bare words in every file in the repo (locate.js:300, :371), and every match became Must (:402).
2. Hunks: 107 Must hunks were missed. 41 are in the import block, 31 are cut off by the 60-line CLAMP inside a declaration longer than 150 lines, 23 fall outside 1–3 line inner-brace slices, and 12 are in another top-level declaration. None comes from a whole file left "not located". 51 of the 107 are in files that only a bare-word false match made Must.
3. Outside No impact: 8 files missed. 2 are drizzle `_journal.json` (migration dir not detected). 1 is CSS demoted by `notRun`. 1 is a pages-router page that the surface rule doesn't see. 3 are a permission registry and its parallel copies (only the cited container links them). 1 is an unrelated drive-by fix.
4. The compiler probe never ran on any item. It looks for `tsc` and `tsconfig.json` only at the repo root, and Dokploy keeps them per package. It also skips `type` ops, so the plan's "precise" path (Google LSC) was never used.
5. Simulated with F1–F10 (rough estimates): focus median 4.8× → ~2.7×, strict recall 0.67 → ~0.68–0.71 (worst case 0.617 if only F1+F3 land), Must hunks 0.425 → ~0.84, outside No impact 0.896 → ~0.987 (76/77).

## Main table

| # | cause | evidence | count | affected items | fix | test | priority |
|---|---|---|---|---|---|---|---|
| 1 | Contract **field/column names** are treated as module symbols. They are matched as bare words in every file, with no import binding, and each match becomes Must with no budget. | `symbols` item-3 `{type:type, content:type, ...}`, item-9 `{serverId:type, accessKey:type, ...}` (breaking goal, line 115). `mentioned` takes every file with the word (line 300). `locals` adds every changed name to every file (line 371). `ops.length` → Must (line 402). Must is 700 and 436 files: 622 by `type` alone, 400 by `serverId` alone. Of 699 non-target Must in item-3, 13 are real. item-3 show-dns-providers.tsx is "located" at line 98 `type="destructive"`, a JSX attribute. | 1,136 Must entries; focus 40.2× and 14.8× | 3, 9 | **Bind members before matching them.** A Contract name that no target exports is a member. Match it only as member syntax (`.x`, `x:` key, `{ x }` destructuring; never a JSX attribute or string), and only in files bound to the target: an import edge through barrels, or an rpc `calls` edge to a procedure that a direct importer defines. Unbound text matches go to the ranked Should pool. Add a document-frequency guard: a name found in more than max(10, 5% of code files) files is never Must on text alone. This is the SCIP way: references resolve to a symbol, not to a string. | Fixture: target `schema.ts` with `{ type: z.enum() }`, 1 importer using `row.type`, 50 unrelated files with `type="button"`. Expect 1 Must and none of the 50 in Must or Should. Then rerun Dokploy 3 and 9: Must+Should ≤ 3× real, strict recall overall ≥ 0.6. Simulation: item-3 724 → 61 (recall 11 → 9), item-9 460 → 57 (27 → 24), pooled strict recall about 58/94 = 0.617. | P0 |
| 2 | The compiler probe never runs in a monorepo, and it skips `type` ops. | `probe.reason` on all 8 items: "needs node_modules/.bin/tsc and a tsconfig.json at the repo root". Dokploy has `apps/dokploy/tsconfig.json`, `packages/server/tsconfig.json` and a `tsc` in each package's node_modules. `probeTsc` edits only `remove` and `rename` (line 175). | 8/8 items with syntactic lines only | all | Find the nearest `tsconfig.json` and `node_modules/.bin/tsc` for each target and for each package that depends on it, and run `tsc -p` per package (or `tsc -b`). For `type` ops on a member, rename the key in the target (`type` → `type__factory_retyped`). The new errors then give the exact member references. This is the compiler-driven change set of Google's Large-Scale Changes (SWE book ch. 22). | Fixture monorepo `apps/a` and `packages/b`, each with its own tsconfig. Expect `probe.ran = true`, and `precise` lines equal to the tsc error lines for the retyped field. A JSX `type=` attribute gives no error, so it is not listed. | P0 |
| 3 | Callers of a changed function are not followed (call hierarchy). | item-9: 21 of the real files are callers of `getRcloneFlags` or `getS3Credentials` in `backups/utils.ts`, the only real file that reads `accessKey`. They threaded a new argument through. Today they are caught only by accident, through bare-word `serverId`. | 21 real files | 9 (and most "uses-changed" fan-outs) | Add a second tier: importers of the functions whose located range uses a changed member go to the Should pool, with their own budget of half the Should budget, ranked by distance. This is test impact analysis, as in Microsoft TIA and Bazel `rdeps`: affected = reverse dependencies of the changed unit, not text matches. | Fixture: util `getFlags(dest)` reads `dest.accessKey` and has 5 callers, plus 50 unrelated files. Expect the 5 callers in Should and none of the 50. On Dokploy item-9 the simulation gives recall 24/32 at 57 entries. | P1 |
| 4 | Import block not in Must lines | Every missed hunk in item-1 is a new `import { quote }` at the anchor line (e.g. `mysql.ts:13`), while the located range is `deployMySql` 133–169. | 41/107 missed hunks (29 insertions, 12 edits) | 1, 2, 3, 5, 7, 9 | Always add the file's import header (line 1 to the last import + 1) to a Must entry's lines. A builder edits it whenever a new name is used. | Unit test: a Must file whose diff inserts an import after the last import line is counted as hit. Simulation: Must hunks 0.425 → 0.720. | P0 |
| 5 | Slice too narrow inside the right declaration | (a) CLAMP: a declaration over 150 lines is cut to 60 lines from the use. item-7 `SidebarLogo` runs 542–867 and the listed range is 542–601, so 12 hunks at 640–778 are missed; handle-destinations.tsx is similar. (b) Innermost brace: an object entry or JSX expression gives 1–3 lines (`dns-provider.ts` [108,108], [110,110]). | 31 (CLAMP) + 23 (inner-brace slices: 15 of 1–3 lines, 8 inner blocks) = 54/107 | 3, 5, 7, 9 | Use the enclosing top-level declaration (function, component, schema const) as the range, up to about 400 lines. Over that, list the use ±30 lines plus the declaration's head. Object literals, JSX expressions and attributes are never ranges by themselves. | Fixture: a 300-line component with the use at line 10 and an edit at line 250 is a hit. `{row.type}` in JSX gives the component's range. Simulation: with #4 → 0.876, with #1 also applied → 0.842 (the Must set shrinks to 101 hunks). | P0 |
| 6 | New code added between declarations (at the anchor), or in a sibling declaration | Insertions: `dns-provider.ts:106` (new schema before 108), `destination.ts:68`, `web-server-settings.ts:91` (new column; that file is located only at `serverId`, line 181), `domain.ts:86`. Sibling edits: `backups/utils.ts:113` (`getRcloneFlags`, the caller of the located `getS3Credentials`). | 12/107 (7 insertions, 5 edits) | 2, 3, 9 | Widen each range by ±1 line, since an insertion is scored at its anchor. For `add` Contract rows, also list the declaration that holds the row's siblings, such as the table or object the column joins. Same-file callers of a located function come in through #3. | Unit test: an insertion at `end + 1` is a hit. Fixture: an `add` column row lists the `pgTable(...)` declaration. Simulation: +4 hunks (0.876 → 0.898). | P2 |
| 7 | Drizzle migration folder and journal not recognised | `migrationsDir` matches only `/migrations/` and prisma. Dokploy uses `server/db/drizzle.config.ts` `out: "drizzle"`, so locate emitted `<new migration>` with `folder: null` (items 2 and 9). `_journal.json` has no edges and is absent from the output. | 2 outside No impact, plus 3 new `.sql` files lost from strict recall | 2, 9 | Read migration tool configs: drizzle `out`, knex `migrations.directory`, alembic `script_location`, Rails `db/migrate`, Django `*/migrations`, Flyway locations. List the tool's ledger files (drizzle `meta/_journal.json`, alembic heads) as **Regenerate**, because a tool writes them. That follows the LSC and Bazel rule: generated outputs are rebuilt, not edited. | Fixture drizzle repo with a schema-change goal: expect `<dir>/<new migration>` with `folder = apps/x/drizzle`, and `drizzle/meta/_journal.json` Regenerate. Dokploy items 2 and 9: the journals move out of No impact and three new `.sql` files match by folder. | P0 |
| 8 | Stylesheet pushed to No impact by `notRun` | item-3 `globals.css` was in the pool ("names a changed symbol", rank 264), so Verify only. `notRun` (CSS is neither code nor data) then made it No impact, "docs, infra or tooling". In the real change it gained 95 lines of new panel or page classes. | 1 | 3 | `notRun` should cover only docs, lockfiles, CI and editor folders. Shipped assets (css, scss, templates, sql, config) stay Verify only. Bazel likewise treats every `srcs` or `data` input as part of the build. | Unit test: a `.css` past the Verify budget stays Verify only. A `README.md` still becomes No impact. | P1 |
| 9 | Named surface only knows the Next.js app router | Goal G1 is "From the SSO settings page". `ROUTE_DIR` matches only `app/…`. Dokploy uses `pages/dashboard/settings/sso.tsx`, which the map knows as `page:/dashboard/settings/sso` (pack:nextjs). The page only mounts the new component (2 hops, through index), so it was No impact. | 1 | 2 | Find surfaces through the map's `page:` and `route:` nodes, whatever the router, and match a route when its last 2 fixed segments are all words of the phrase. | Fixture pages-router repo with the goal "the SSO settings page": `pages/.../settings/sso.tsx` is Should (named-surface), and `pages/.../settings/billing.tsx` is not. | P1 |
| 10 | Adding a member to a **registry** the goal only cites: its importers and its parallel copies are not followed | item-4's target is `schema/ai.ts`, but the change adds resource `ai` to `statements` in `access-control.ts`, which the goal cites at `:14` (evidence → Should). `trpc.ts` imports `statements` (2 hops from the target), so it is absent. `manage-custom-roles.tsx` (`RESOURCE_META`) and `audit-log.ts` (`AuditResourceType`) have no link but repeat the same keys: they share 34/34 and 19/34 of `statements`' keys. `ai` is under the 3-character mention floor. | 3 | 4 | When an `add` row names a key and the goal cites a declaration with `[verified: f:l]`, treat that declaration as the changed symbol and run find-references (SCIP) on it: its importers go to Should. Also rank files that share at least 50% of the container's keys as parallel registries (Should, else Verify only). | Fixture: `statements = {a,b,c,d}`, one importer using `keyof typeof statements`, a UI file with `META = {a,b,c,d}`, and an unrelated file holding `a` only. Expect the importer and the META file in Should, and the unrelated file not. On item-4, `trpc.ts`, `manage-custom-roles.tsx` and `audit-log.ts` should leave No impact. | P1 |
| 11 | Unrelated drive-by change in the commit | `remoteStream.ts:108` adds `from.stdout.on("error", () => {})` to `pipeBetweenServers`, which has nothing to do with AI permissions. | 1 | 4 | No locate fix. Note it as label noise in the eval: tag hunks unrelated to the goal when labelling, or accept a ceiling of 76/77. | None; record it in the ledger as unlocatable. | P3 |

## Detail

### 1. Focus (items 3 and 9)

- Budget: `should_budget` is 24 for both items (lane 2: max(10, 3 × (1 target + 7 ACs))), and Should holds 24 in both. The overflow is all **Must change**: 700 in item-3 and 436 in item-9.
- The Must rule is `uses what the goal changes: type <name>` (evidence `syntactic`). Item-3: 622 files are Must for `type` alone, 68 for `type` + `content`, 9 for `content`. Item-9: 400 for `serverId` alone, the rest for `secretAccessKey`, `accessKey` and `additionalFlags`.
- The chain in the code:
  1. `changedSymbols` (line 115): a Contract `change` row in a goal with `Class: breaking` becomes op `type`, and `BREAKS` holds `type`.
  2. `findMentions` (line 300) is given the bare word, so every file containing `type` or `serverId` joins `files`.
  3. Line 371 puts every changed name into each file's `locals`, whatever that file imports. The plan says the map gives "exact symbols it uses" from import names, but this line skips that.
  4. `uses()` matches any identifier-shaped token: JSX attributes (`type="destructive"`), unrelated object keys, other types' props.
  5. Line 402 makes every file with an `ops` match Must, and Must has no budget.
- Graph distance alone doesn't separate real from noise. Over imports and calls, item-3's 13 real files sit at distance 1–3, and so do 357 noise files. What does separate them is binding: an import of the target through barrels, an rpc call to a procedure that a direct importer defines, plus rarity of the name. In the reconstruction below, budget means the total of Must overflow plus Should:

| simulated rule | item-3 M+S / recall | item-9 M+S / recall | pooled strict recall |
|---|---|---|---|
| today | 724 / 11 | 460 / 27 | 63/94 = 0.670 |
| bound members, budget 24 | 49 / 9 | 45 / 14 | 48/94 = 0.51 (fails) |
| bound members + caller tier, 24 + 12 | 61 / 9 | 57 / 24 | 58/94 = 0.617 |
| + #7, #9, #10 recall gains | — | — | about 64–67/94 = 0.68–0.71 |

- Focus median after #1 + #3: per-item values 1.25, 1.8, 2, 2.4, 3, 3.4, 6.7, 7.5, so the median is about 2.7×, which passes. Items 1 and 8 stay over 3×. Their cause is the budget formula: lane 2 gives max(10, 3 × (targets + ACs)) = 33 for a 6-file change. It is worth a later look.

### 2. Missed Must hunks (107 of 186; reproduces the scorer)

The classes are exclusive, assigned first match in table order, on base-side ranges:

| cause | hunks | insertions / edits | items |
|---|---|---|---|
| import block | 41 | 29 / 12 | 1, 2, 3, 5, 7, 9 |
| same declaration, over 150 lines, cut by the 60-line CLAMP | 31 | 9 / 22 | 3, 5, 7, 9 |
| same declaration, slice of 1–3 lines (object entry, JSX expression or attribute) | 15 | 6 / 9 | 3, 9 |
| same declaration, inner block only | 8 | 5 / 3 | 3, 9 |
| another top-level declaration (new code at an anchor, or a sibling such as a caller) | 12 | 7 / 5 | 2, 3, 9 |
| whole file "not located" | 0 | — | — |

Across the classes, 51 of the 107 are in item-3 and item-9 files that are Must only through a common-name false match (#1). Their lines point at an unrelated use.

Sample of 10:

| hunk | located lines | cause |
|---|---|---|
| item-1 `services/mysql.ts:13` (ins) | 133–169 (`deployMySql`) | import block: new `import { quote }` |
| item-1 `services/redis.ts:12` (ins) | 99–137 | import block |
| item-3 `handle-dns-provider.tsx:35` (ins) | 44, 61, 218–224… | import block |
| item-3 `show-dns-providers.tsx:50-82` | 98–98 = `type="destructive"` | false bare-word match (JSX attribute); the slice is 1 line |
| item-3 `schema/dns-provider.ts:106` (ins) | 108, 110 (object entries) | new schema added between declarations |
| item-3 `utils/dns/cloudflare.ts:87-91` | …, 92–97 | inner-block slice, 1 line short |
| item-7 `layouts/side.tsx:647-694` | 542–601 | CLAMP: `SidebarLogo` runs 542–867 |
| item-7 `layouts/side.tsx:55` (ins) | 538–601 | import block |
| item-9 `handle-destinations.tsx:362` | 50, 54–64, … | CLAMP inside the large component |
| item-9 `backups/utils.ts:113-114` | 22–50, 85–106 | sibling declaration `getRcloneFlags`, a caller of the located `getS3Credentials` |
| item-9 `schema/web-server-settings.ts:91` (ins) | 181 (`serverId` in `apiUpdateDockerCleanup`) | new column at an anchor; the file is Must for an unrelated use |

What-if on the Must-hunk ratio (same Must sets): import header gives 0.720. Import header + enclosing declaration (up to 400 lines) gives 0.876, and ±1 line gives 0.898. With #1 shrinking the Must set: 85/101 = 0.842.

### 3. Existing files that landed in No impact or were absent (8 of 77)

| file | class | path in the map | cause |
|---|---|---|---|
| item-2 `drizzle/meta/_journal.json` | absent | no edges, `read: data` | migration journal: drizzle folder not detected (#7) |
| item-9 `drizzle/meta/_journal.json` | absent | no edges | same (#7) |
| item-3 `styles/globals.css` | No impact | none (text-only) | was Verify only (pool rank 264), then demoted by `notRun` (#8) |
| item-2 `pages/dashboard/settings/sso.tsx` | No impact | 2 hops (through index) | pages-router surface not recognised; mounts the new component (#9) |
| item-4 `server/api/trpc.ts` | absent | 2 hops; imports `statements` from the cited `access-control.ts` | cited registry not followed (#10) |
| item-4 `proprietary/roles/manage-custom-roles.tsx` | absent | 4 hops; no code link (reads statements through rpc) | parallel registry `RESOURCE_META` (#10) |
| item-4 `schema/audit-log.ts` | No impact | 2 hops | parallel registry, union `AuditResourceType` (#10) |
| item-4 `utils/process/remoteStream.ts` | absent | 3 hops | unrelated drive-by fix (#11) |

Each file counted once: config or migration journal 2 (the two journals); 2-hop dependency 3 (sso.tsx, trpc.ts, audit-log.ts); no map link 3 (globals.css, manage-custom-roles.tsx as a parallel copy of the same keys, remoteStream.ts as unrelated). Fixes #7–#10 recover 7 of the 8, giving 76/77 = 0.987. #7 + #8 + #9 alone give 74/77 = 0.961, which already passes 0.95.

### Suggested order

P0: #4 and #5 (lines, cheap), #1 (binding plus a guard on Must), #7 (migrations), #2 (probe). Then P1: #3, #8, #9, #10. Then P2: #6. Rerun the 8 Dokploy items, and the 6 Rallly items as a check against regression, after #1 + #3. #1 alone fails strict recall (0.51); it passes only with #3.
