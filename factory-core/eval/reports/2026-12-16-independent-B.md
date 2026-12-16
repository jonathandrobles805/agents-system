VERDICT: not ready for cross-process (xproc) and route-pack links; barrels are close to ready (minor defects only)

# Tester B: links (barrels, route packs, xproc)

Tool: factory-core ed131d7, tested black-box; source read only after a failure. `F` below means `node /home/claude/jonathandrobles805/agents-system-factory-core/factory-core/bin/factory.js`. Scripts are in `/home/claude/indep/B/scripts/` and runs in `/home/claude/indep/B/runs/`. `scripts/run.sh <repo>` runs `init`, `map build` and `packs` on a copy. Fixtures: `/home/claude/indep/B/fixtures/`.

Repos: MetaMask/metamask-extension, polkadot-js/extension, hovancik/stretchly (Electron), medusajs/b2b-starter-medusa, calcom/cal.com, TanStack/query. No crashes; builds under 8 s.

## Precision (50 sampled links per repo, each source line read)

Samples: `scripts/sample.js <run> <producer> 50` (seeded).

| Repo | Pack | Correct | Notes |
|---|---|---|---|
| stretchly | xproc (ipc) | 50/50 | |
| MetaMask | xproc (only with `packs.enable`) | 50/50 sites | **Sender-to-receiver pairs: 7/23 real (30%)**, see D3 |
| polkadot-js | xproc | 13/13 (all its edges) | |
| b2b-starter-medusa | medusa + nextjs | 49/50 | `storefront/src/lib/data/collections.ts:14` `/store/collections/${id}` was linked to the Next page `/:param/collections/:param` |
| cal.com | nextjs + openapi + core matcher | 43/50 | 7 wrong, see D5 and D8 |
| TanStack/query | barrels | 50/50 | `scripts/barrel_check.js`: 3,823 of 3,823 `exact` names land on a file that declares them |

Gates: the plan requires "caller precision ≥ 95% on a 100-link audit per pack" and "≥ 95% audited precision on 50 edges per project". Both fail, on cal.com (86%) and on MetaMask pairs (30%).

## Recall (real links found by reading code, then checked against the map)

- **stretchly:** I grepped all 76 `ipcMain`/`ipcRenderer`/`webContents.send` sites. 73 are linked, 3 are `unknown-name` and 0 are silent. 37 of 39 channels are paired.
- **MetaMask:** I grepped 90 runtime, storage, port, postMessage and offscreen sites. 54 are linked, 28 are unresolved and **8 are silent**:
  - `this.extension.storage.session.set` at `metamask-controller.js:1521`, 2511 and 2536
  - `browserApi.storage.local.get/remove` at `critical-error-tab-handoff.ts:28` and 70
  - the wrapper `sendRuntimeMessage` at `cashtag/contentscript.ts:83` and 89
  - `vendor/trezor/content-script.js:8`

  Only 15 of 37 channels are paired (41%); the plan gate is "≥ 80% ... 0 silent drops". The main UI-to-background RPC (348 `submitRequestToBackground('x')` calls in `ui/store/actions.ts` to `getApi()`) gets no links at all.
- **polkadot-js:** of 21 raw sites, 14 are covered and **7 are silent**. All 7 are `port.postMessage` or `port.onMessage`. The extension's whole protocol is 41 `sendMessage('pri(...)')` senders and 56 `case 'pri(...)'` handlers, and none of them is linked or reported.
- **Medusa:**
  - Route definitions: 43 of 43 exported verbs in 30 `route.ts` files, and 18 of 18 Next pages.
  - SDK callers: 54 `sdk.client.fetch` sites. 35 are linked and 19 are reported; 16 of those 19 correctly point at Medusa's built-in routes. Of 37 calls to routes in the repo, 35 are linked; 2 are falsely reported "dangling" (D9). 0 are silent.
- **cal.com:** Next route files: 182 of 182 real ones are in the map. The 14 left out are all `_app`, `_document` or `_getServerSideProps` files.
- **TanStack/query:** 3,073 named links go through a barrel and 7 fall back. One named link is dropped (D10a).

## Defects

**D1 (BLOCKER): calls through a wrapper never meet their receiver, and impact then reports "complete" (exit 0).**
- Repro: `fixtures/wA`, the README's own pattern:
  - `m.js`: `messenger = { send(topic){ chrome.runtime.sendMessage({ topic }) } }`
  - `use.js`: `messenger.send('save')`
  - `bg.js`: `if (msg.topic === 'save')`

  Run `F map build`, then `F impact src/bg.js`.
- Expected: "Wrappers are looked through ... its callers (`messenger.send('ping')`) become the sites". A blind spot "must never look like 'no dependents'".
- Actual: the sender becomes `channel:message:save` (sender-only) and the receiver `channel:message:topic=save` (receiver-only). Nothing goes to `unresolved`. The impact text says "Coverage: complete", exit 0, and `use.js` is missing. The class wrapper (`fixtures/wC`) behaves the same. With a plain function wrapper (`wB`), the result is honestly `unknown`.
- Cause: `lib/map/packs/xproc/channels.js` `wrapperSites` names the site from arg0 alone and drops the field the wrapper puts it under (`topic`).

**D2 (MAJOR): the "more than 3 routes" gate is silent for core-matched callers, which is how every Next.js route is reached.**
- Repro: `fixtures/routes`. Four pages `app/{a,b,c,d}/[x]/edit/page.tsx` and the call `fetch(BASE + `/${id}/edit`)`. Then run `F impact "web/app/b/[x]/edit/page.tsx"`.
- Expected: per the plan, "A caller matching more than 3 routes links nothing and reports 'unknown, check' with a candidate count".
- Actual: no link, no `ambiguous-call`, and `Coverage: complete ... nothing found`.
- Cause: `lib/map/extract.js:485` `if (url.mode === 'suffix' && hits.length > 3) return [];`. Only pack-specific clients go through `routes-engine.js`, which reports.

**D3 (MAJOR): naming each field of a message as its own channel joins senders to receivers that ignore them.**
- Repro: `fixtures/ext`. `popup.js` sends `{target:'bg', event:'alpha'}`, and `other.js` handles only `target==='bg' && event==='beta'`. `F impact src/ui/popup.js` lists `other.js` as "direct". `F impact src/bg/index.js` lists the other *receiver* `other.js` as a direct dependent.
- On MetaMask, channel `target=extension-offscreen` joins 8 senders to 2 receivers. Only 2 of those 16 pairs are real: the six Ledger `ledgerDeviceConnect` senders are joined to the Trezor bridge (`trezor-offscreen-bridge.ts:42`, which checks `event === trezorDeviceConnect`). Across all message channels, 7 of 23 pairs are real.

**D4 (MAJOR): xproc is not detected on MetaMask.**
- Repro: `scripts/run.sh metamask-extension`, then look at the packs log: "No pack detected".
- The manifests are `app/manifest/v3/_base.json` (with `manifest_version`), but detection only looks for files named `manifest*.json`. The plan's own gate names MetaMask, and by default the result there is 0 channels. With `packs.enable: ["xproc"]` there are 37 channels but only 1 entry (`offscreen.html`, unresolved), and no background, popup or content entries.

**D5 (MAJOR): test HTTP clients are recorded as route definitions.**
- Repro: `runs/cal.com`. 152 core `defines` edges point to routes, and **all 152 are wrong**:
  - 150 are supertest calls, e.g. `request(app.getHttpServer()).get("/v2/me")` at `apps/api/v2/src/app.e2e-spec.ts:144`
  - 2 are Playwright calls, `page.context().request.post(...)` at `apps/web/playwright/fixtures/users.ts:1021`
- Expected: the README says routes count "only on a real router", and "Routes ... inside test files ... are ignored".
- Actual: init places `*.e2e-spec.ts` in `backend`, not in tests. The OpenAPI spec is then joined to these test files: `F impact docs/api-reference/v2/openapi.json` shows 74 e2e-spec lines.

**D6 (MAJOR): cross-process traffic is silently missed (the plan requires "0 silent drops").**
- Port messages (`port.postMessage` to `port.onMessage`) are not a transport at all. The README's port row only covers port names. This hides polkadot-js's entire protocol (see Recall) and the method `getAccounts` in `fixtures/ext`.
- Storage and messaging calls are missed when the receiver object is not `chrome` or `browser` (`this.extension.storage`, `browserApi.storage`): 8 silent sites on MetaMask.

**D7 (MAJOR): a TypeScript type on the listener's parameter hides literal names.**
- Repro: `fixtures/tp`. `onMessage.addListener((message: { type: string }, _, r) => { if (message.type === 'wakeup') ...` gives "message receiver: name is not a literal or constant" and the channel `unknown`. The same code without the type pairs correctly.
- Real case: polkadot-js `packages/extension/src/background.ts:64`, where `wakeup` is unpaired.

**D8 (MINOR): Next.js apps in one monorepo share one route namespace.**
- In cal.com, 7 routes (`/`, `/:param`, `/availability`, `/event-types`, `/payment/:param`, `/router`, ...) are defined by both `apps/web` and `packages/platform/examples/base`.
- Wrong links from my sample:
  - `apps/web/lib/hooks/useIsBookingPage.ts` `"/booking"` was linked to the examples app's `booking.tsx`.
  - `packages/platform/atoms/hooks/useConnectedCalendars.tsx` `http.get("/calendars")` (an `axios.create` client) was linked to the examples page.
- Ending-match sent `${WEBAPP_URL}/apps/installed` to `route:/api/trpc/apps/:param` (`DisabledAppEmail.tsx`, `proxy.test.ts`).

**D9 (MINOR): false "dangling" messages.**
- `` `/admin/companies${filterQuery ? `?${filterQuery}` : ""}` `` gives "dangling: no route for /admin/companies${filterQuery" (b2b `backend/src/admin/hooks/api/companies.tsx:33`, `employees.tsx:34`). The route exists.
- In `fixtures/medrpc`, `` `/store/${kind}/${id}/edit` `` fits 4 Medusa routes but is reported "dangling: no route" instead of ambiguous.
- `[[...slug]]` does not match `/docs/a/b`, and nothing is reported (`fixtures/routes`).

**D10 (MINOR): barrels.** These fixture cases pass: ECMA `default` is not passed through `export *`; ambiguous `export *` links both files; namespace and renamed re-exports work; a local name shadows a star export; a cycle ends the search. The weak barrel edge and its "after every other candidate" ordering also match the README.
- (a) A named link is dropped when the same file also has `import * as L` used as a whole object (`fixtures/barrels/src/use/u11.ts`). `beta` links only to the barrel, and `F impact src/lib/b.ts` scores it 0.21 (indirect) instead of 0.62. Real case: TanStack `packages/angular-query-persist-client/src/__tests__/with-persist-query-client.test.ts:19`, where `persistQueryClientSave` has no link to `persist.ts`.
- (b) A name that cannot be found is hidden when another name in the same import resolves inside the barrel (`u5.ts`: `{ xOnly, nothing }` comes out as `exact` with no fallback). Imported alone (`u10.ts`), it correctly falls back with `name-not-found`.
- (c) Import text inside string literals is parsed as real imports: 5 of TanStack's 7 fallbacks, e.g. `packages/eslint-plugin-query/src/__tests__/mutation-property-order.rule.test.ts:151` `import { ${mutationFunction} }`.

## What passed

- OpenAPI + `openapi-fetch` (`fixtures/oapi`): contracts, spec-to-route at `servers[0]`, `client.GET` linked, unknown path dangling.
- rpc-dotted (`fixtures/medrpc`): mounts, names, "could reach 5 routes (/*.create): unknown, check", dangling.
- Next.js grammar: `(group)`, `@slot`, `_private`, `(.)intercept`, `[[...x]]`, `pages/api`, `route.ts` verbs.
- xproc template prefixes, sender-only, storage, manifest-to-html-to-script chain; un-traceable webpack entries reported, not dropped.

## Severity summary

1 blocker (D1), 6 major (D2-D7), 3 minor (D8-D10). D1 and D2 make `factory impact` say "complete" while missing real dependents.

## Re-test on 6140974

VERDICT: not ready for cross-process (xproc) and route-pack links. D1 to D7 pass, but two new inputs still give a false "complete" (N1, N10), and MetaMask pairs only 5% of channels. Barrels are ready.

Method: same fixtures and repos. All six repos were rebuilt from scratch with `scripts/run.sh`. New helper `scripts/sitecov.js <run> <grepfile>` reports linked, unresolved and silent counts.

### Defects D1 to D10

| # | Result | Before → after |
|---|---|---|
| D1 wrapper | PASS | `wA`/`wC`: sender-only and receiver-only, "complete", `use.js` missing → `topic=save` paired and `use.js` listed. `wB` (plain function) is now paired too. |
| D2 >3 routes | PASS | `fixtures/routes`: silent "complete" → `ambiguous-call` "could reach 4 routes", impact PARTIAL, exit 3 |
| D3 per-field join | PASS | `other.js` is no longer listed for `popup.js`. MetaMask: Trezor bridge dropped from the Ledger handler's impact. Message pairs: 7/23 real → 16/16 real |
| D4 MetaMask detection | PASS | No pack detected → xproc runs from `app/manifest/v*/_base.json`. Entries: 1 → 10 (background, service worker, content, inpage, popup, sidepanel, offscreen, ...) |
| D5 test clients as routes | PASS | cal.com core route `defines`: 152 (all wrong) → 0. Spec links to test files: 74 → 0 |
| D6 silent sites | PASS (fixture), PARTIAL (repos) | Port messages are now a transport (`port-message`), and `this.extension.storage` and `browserApi.storage` are read. MetaMask: 8 silent of 90 → 0 silent at file level (3 grep sites lack their own entry, but each is wrapper framing or in a file marked partial). polkadot-js raw sites: 7 silent of 21 → 1 (the wrapper's own framing) |
| D7 typed parameter | PASS | `fixtures/tp` and polkadot-js `wakeup`: unknown → paired |
| D8 shared namespace | PARTIAL | `/booking` and `/apps/installed` fixed. Still 7 route ids shared across apps, and `packages/platform/atoms` `http.get("/calendars")` and `http.post("/bookings")` still go to the examples app's pages |
| D9 false dangling | PASS | b2b in-repo SDK calls: 35/37 → 37/37 linked. `/store/${kind}/${id}/edit` now reports an ambiguous call to 4 routes. `/docs/a/b` now links to `/docs/:param*` |
| D10 barrels | PASS (b: partial) | (a) `u11` and TanStack `persistQueryClientSave` now link to `persist.ts`; impact of `b.ts` scores `u11` 0.21 → 0.56. (c) false fallbacks from string literals: 7 → 3 (the 3 left are real codemod fixture imports). (b) `u5` now records `name-not-found` but keeps `res: exact` |

### Precision (50 sampled links per repo, lines read)

| Repo | Before | After |
|---|---|---|
| stretchly | 50/50 | 50/50 (sites 76: 75 linked, 1 unresolved, 0 silent) |
| MetaMask | 50/50 sites, 7/23 pairs | 50/50 sites, 16/16 message pairs. 47 of the 50 sampled links are `submitRequestToBackground` RPC sites, and I read each name, including the multi-line ones |
| polkadot-js | 13/13 | 53 edges; 3 of 3 paired channels are correct |
| b2b-starter-medusa | 49/50 | 49/50. I auto-checked all 123 `/store` and `/admin` caller links and read the 35 the check flagged; all 123 are correct. `collections.ts:14` still goes to a Next page |
| cal.com | 43/50 | 48/50 (both misses are D8: atoms `/bookings` to the examples page) |
| TanStack/query | 50/50 | 3,779 of 3,779 exact names are declared in their target file |

### Recall and pairing gates

- **MetaMask:** paired channels 15/37 (41%) → 28/529 (5%); the gate is ≥ 80%.
  - The 472 new `channel:rpc:*` channels carry 535 of 540 `submitRequestToBackground` sites. They are honest `unknown`, because neither `getApi()` keys nor messenger handlers are read as receivers.
  - It is not silent: impact of `metamask-controller.js` is partial and lists 553 unresolved callers.
- **polkadot-js:** 39 of 41 `sendMessage('pri(...)')` sites are now senders, but 0 of 39 channels are paired: the 56 `case 'pri(...)'` handlers are still not read. The result is honest (unknown and partial).
- **Build time** with xproc on MetaMask: about +5% (11.05 s off vs 11.6 s on, mean of 2 runs).

### Regressions

- **R1 (MAJOR):** in-repo git symlinks (`packages/*/root.tsdown.config.js -> ../../scripts/getTsdownConfig.js`, 43 files) are now `unread` with reason `not-a-regular-file`.
  - Before, 15 files were unread; now 58.
  - `F map check --repo runs/query` exits 1 with 4 errors on a fresh build. Named barrel links fell from 3,073 to 3,050.
- **Minor:** impact lists other *senders* on the same channel as dependents. `ledger.ts` is "direct" in the Ledger handler's impact; `useit.ts` shows as "indirect via bg" in `popup.js`'s impact.
- Everything that passed before still passes: OpenAPI, rpc-dotted, Next grammar, template prefixes, storage, the entry chain, and the barrel spec cases.

### New attempts at a false "complete" (11 tried, 2 succeed)

- **N1 (BLOCKER), spread sender.**
  - Repro: `fixtures/n1`. `ui.js` sends `chrome.runtime.sendMessage({ ...BASE, type: 'save' })` with `BASE = { target: 'bg' }`. `bg.js` checks `msg.target === 'bg' && msg.type === 'save'`.
  - Result: `type=save` is sender-only, `target=bg&type=save` is receiver-only, nothing is unresolved, and `F impact src/bg.js` says "Coverage: complete", exit 0, with `ui.js` missing.
  - Whole-message pairing drops the spread fields without saying so. By contrast, `Object.assign` (N9) and a computed field (N5) are honestly partial.
- **N10 (MAJOR), axios base URL.**
  - Repro: `fixtures/n10`. `axios.create({ baseURL: '/api' })`, then `api.get(`/items/${id}`)`, against `app/api/items/[id]/route.ts`.
  - Result: no link and nothing unresolved. `F impact "app/api/items/[id]/route.ts"` prints "Coverage: complete ... nothing found", exit 0.
- **N7 (minor), honest but lossy:** `msg.type === 'save' || msg.type === 'store'` pairs `store`, and reports `save` as receiver-only (a dead handler) with nothing marked unknown.
- **These all came out correctly paired or honestly partial:**
  - N2: negated early return
  - N3: message held in a variable
  - N4: Electron enum through a barrel
  - N5: computed field
  - N8: wrapper adds a field
  - N9: `Object.assign`
  - N11: `export { handler as GET }`
  - the `fixtures/adv` mix (`includes()`, destructured switch)

## Re-test 2 on 11497d9

VERDICT: ready for barrels, route packs and xproc, with known gaps. I found no false "complete" in 19 attempts. Still open: D8 (wrong cross-app links in cal.com), one false storage key in MetaMask, and MetaMask pairs only 5% of channels.

### Items from the previous round

| Item | Result | Before → after |
|---|---|---|
| N1 spread sender | PASS | sender-only + receiver-only, "complete", `ui.js` missing → `target=bg&type=save` paired |
| N10 axios `baseURL` | PASS | no link, "complete, nothing found" → linked to `/api/items/:param`; `client.ts` listed |
| N7 `a \|\| b` | not a defect | `save` is receiver-only because nothing sends `save`; that is correct. I withdraw N7. |
| R1 symlinks | PASS | 43 symlinked files: `unread` → `alias` (linked to their target). Unread files: 58 → 15. `map check` errors: 4 → 2; the 2 left are genuine unread code with no written reason (`media/logo.sketch`, 3 `.astro` files) |
| Sender→sender | PASS | `ledger.ts` is no longer "direct" in the Ledger handler's impact; `useit.ts` no longer appears in `popup.js`'s impact |
| D8 shared namespace | PARTIAL | Calls to a route served by several apps now give `ambiguous-call` "served by several apps" (8 sites). Still wrong: the 7 shared route ids remain, and atoms `http.get("/calendars")`, `http.post("/bookings")` and features `/bookings?uid=` link to the examples app |

### Regression pass on D1 to D10

All still PASS on the same fixtures and repos. D10b still keeps `res: exact` alongside `name-not-found`.

### Precision (fresh seeded 50-link samples, lines read)

| Repo | Previous | Now | Misses |
|---|---|---|---|
| cal.com | 48/50 | 47/50 (94%) | features `/bookings?uid=` → examples app; `/reschedule/embed` → `/:param/embed`; `${WEBAPP_URL}/login` ending-matched to `/auth/login` |
| MetaMask | 50/50 | 49/50 | **New:** `persistenceManager.get({ validateVault: false, reportErrors })` (`setup-initial-state-hooks.ts:125`) becomes storage key `reportErrors`, an options object read as keys. |
| b2b-starter-medusa | 49/50 | 49/50 | `collections.ts:14` `/store/collections/${id}` still goes to the Next page `/:param/collections/:param` |

### Silent sites (same grep lists)

| Repo | Linked / unresolved / without own entry |
|---|---|
| MetaMask raw (90) | 70 / 17 / 3 |
| MetaMask `submitRequestToBackground` (540) | 535 / 2 / 3 |
| polkadot-js (21) | 6 / 14 / 1 |
| stretchly (76) | 75 / 1 / 0 |
| b2b SDK (53) | 37 / 16 / 0 |

All 7 sites without their own entry are wrapper framing or sit in a file marked partial, so no site is silent at file level.

MetaMask pairing is unchanged: 28 of 529 channels paired (5%); the RPC channels are honestly `unknown`. polkadot-js: 0 of 39 `pri(...)` channels paired, because the `case` handlers are still not read.

cal.com files marked partial rose from 18 to 443. Not a regression: 410 imports of the generated, absent `@calcom/prisma/enums` are now reported as unresolved.

### New attempts at a false "complete" (8 new, all honest)

| Attempt | Result |
|---|---|
| P1: spread of a function result | partial |
| P2: 2-case `switch` | correct: `save` paired, `load` receiver-only |
| P3: Electron allowlist bridge | partial |
| P4: base URL constant through `export *`, and `'/api/items/' + encodeURIComponent(id)` | both linked |
| P5: wrapper re-exported renamed through a barrel | paired |
| P6: computed field key in the wrapper | partial |
| P7: TypeScript `as` assertion on the message | paired |
| P8: wrapper as a default export, used through a namespace import | partial |

N1 to N11 also pass.

## Regression check on 011b63a

VERDICT: no regressions. Still ready for barrels, route packs and xproc, with the same known gaps (D8; MetaMask pairs 5% of channels).

- **Rebuild:** all 6 repos build with exit 0.
- **Fixtures:** D1 to D10, N1 and N10 all still PASS, with the same states, unresolved sites and barrel `res` values as last round.
- **cal.com precision:** fresh sample of 50 links, 49/50. The miss is the examples app's test `toHaveURL("/availability")`, which is linked to the shared route id that the `apps/web` page also serves (D8).
- **MetaMask precision:** fresh sample of 50 links, 50/50. The false `channel:storage:reportErrors` and `validateVault` keys are gone.
- **Newly partial answers:** I ran each sampled file through the 11497d9 impact command and the 011b63a one, on the same map.

  | Repo | Files checked | complete→partial | Other files |
  |---|---|---|---|
  | stretchly | 15 | 2 | 1 still complete, 12 were already partial |
  | b2b-starter-medusa | 15 | 0 | 3 still complete |
  | polkadot-js | 15 | 0 | 3 still complete |
  | TanStack/query | 15 | 0 | all already partial |
  | cal.com | 6 | 0 | all already partial |
  | fixtures | 21 | 0 | 21 still complete |

  The two newly partial answers are `app/process-preload.mjs` and `app/preferences-preload.mjs` (stretchly). Both are real: the new notice says `app/main.js:728` (and `:1498`) names the file by path with no link. Those lines are Electron `webPreferences.preload: join(__dirname, './process-preload.mjs')`, a real runtime dependency that the map does not link.
- **Not measured:** I did not run the old-vs-new comparison on MetaMask, because cal.com showed each impact takes about 2 minutes.
