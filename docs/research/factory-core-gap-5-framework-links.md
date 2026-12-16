# Research: how factory-core can see links made by framework conventions (file routes, dotted RPC names, SDK clients)

- Question: How can factory-core link handlers defined by file-path convention, RPC endpoints registered by dotted name, and calls made through SDK clients, without putting framework rules in its core, and how do CodeQL, Semgrep, Nx and the frameworks themselves model these links?
- Slug: factory-core-gap-5-framework-links
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 5 of 9, plan Wave 2); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, the framework documentation listed under Sources, and source files of Medusa and Outline on GitHub, all on 2026-12-15. Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. Mercur (built on Medusa) has 352 `api/**/route.ts` files that export `GET`/`POST` by convention, and the map has 0 route nodes. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:95-95] `0 route nodes`
- F2. Mercur's 25 `sdk.client.fetch("/admin/…")` sites have no route to land on. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:96-96] `25 sites), which have no route to land on`
- F3. scaffold-eth-2's Next.js app-router pages are not routes. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:87-87] `Next.js app-router pages are not routes`
- F4. Outline registers `router.post("documents.list")` on the server and calls `client.post("/documents.list")` in the app; none of its 186 endpoints or 88 call sites is linked, and these pairs make up 35 of the 226 top-20 misses. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:155-157] `35 of the 226 top-20 misses`
- F5. The testers named this RPC-style link Outline's main cross-layer link, not recognized at all. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:188-188] `is not recognized at all`
- F6. Route definitions are matched only as `.get|post(…'/x')` on a router-like receiver, so the path has to start with `/`. [verified: factory-core/lib/map/extract.js:212-220] `// router.get('/x', ...)`
- F7. The README documents file-based routing as a known limit. [verified: factory-core/README.md:397-397] `Framework file-based routing isn't detected yet`
- F8. Route nodes and edges carry no producer and no confidence. [verified: factory-core/lib/map/build.js:161-166] `nodes[id] ||= { kind: 'route', methods: [] };`
- F9. A URL caller whose base cannot be resolved is matched by its ending and dropped if it fits more than 3 routes. [verified: factory-core/README.md:220-220] `dropped if it fits more than 3 routes`
- F10. Decision 0020 puts framework conventions in packs with a detection rule, fixtures from two unseen public projects, measured precision and recall, and "unknown" over guessing. [verified: docs/decisions/0020-factory-core-impact-map.md:21-21] `A pack that can't decide records "unknown", never a guess.`

### How others model convention links

- F11. Next.js uses `[slug]`, `[...slug]` and `[[...slug]]` segments, and `route.ts` handlers receive `params`. [docs: https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes @ 2026-12-15]
- F12. Medusa API routes are `src/api/**/route.ts|js` files that export HTTP verbs. [docs: https://docs.medusajs.com/learn/fundamentals/api-routes/index.html.md @ 2026-12-15]
- F13. SvelteKit directories define routes, and `+server.js` exports verbs. [docs: https://svelte.dev/docs/kit/routing @ 2026-12-15]
- F14. Nuxt `server/api` adds `/api`, `.get`/`.post` file suffixes set the method, and `[name]` is a parameter. [docs: https://nuxt.com/docs/4.x/directory-structure/server.md @ 2026-12-15]
- F15. Remix v2 flat routes turn `.` into `/`, mark a parameter with `$`, and make a route pathless with a `_` prefix. [docs: https://v2.remix.run/docs/file-conventions/routes @ 2026-12-15]
- F16. All five map file path to URL by segment rules plus verbs, but a Remix `.` is `/` while an Outline `.` is part of a name, so one global regex cannot serve all of them. [inferred: from F4,F11,F12,F13,F14,F15]
- F17. Medusa's `sdk.client.fetch` takes the route's path relative to the `baseUrl`, and built-in methods look like `sdk.store.product.list()`. [docs: https://docs.medusajs.com/resources/js-sdk/index.html.md @ 2026-12-15]
- F18. The Medusa SDK's own source calls `this.client.fetch("/admin/products/import")`, and sometimes `"admin/uploads/presigned-urls"` with no leading `/`. [docs: https://raw.githubusercontent.com/medusajs/medusa/develop/packages/core/js-sdk/src/admin/product.ts @ 2026-12-15]
- F19. A method-to-route table can therefore be built by scanning the SDK once, after normalizing paths. [inferred: from F17,F18]
- F20. tRPC joins nested procedure names with dots and serves them at `/api/trpc/post.byId`; queries use GET and mutations POST; the separator is configurable, and batched calls join names with commas. [docs: https://trpc.io/docs/rpc @ 2026-12-15]
- F21. Outline's server registers `router.post(` followed by `"documents.list"` (lines 173-174). [docs: https://raw.githubusercontent.com/outline/outline/main/server/routes/api/documents/documents.ts @ 2026-12-15]
- F22. Outline mounts sub-routers with `router.use("/", …)` 38 times. [docs: https://raw.githubusercontent.com/outline/outline/main/server/routes/api/index.ts @ 2026-12-15]
- F23. Outline's API client `baseUrl` defaults to `/api` (line 95). [docs: https://raw.githubusercontent.com/outline/outline/main/app/utils/ApiClient.ts @ 2026-12-15]
- F24. Outline's base store calls ``client.post(`/${this.apiEndpoint}.create`)`` (line 439): a real ambiguous caller. [docs: https://raw.githubusercontent.com/outline/outline/main/app/stores/base/Store.ts @ 2026-12-15]
- F25. Outline publishes `openapi.json` with keys like `/accessRequests.create`. [docs: https://www.getoutline.com/openapi.json @ 2026-12-15]
- F26. openapi-fetch types `client.GET("/blogposts/{post_id}")` from `paths` generated by openapi-typescript. [docs: https://cdn.jsdelivr.net/npm/openapi-fetch@0.17.0/README.md @ 0.17.0]
- F27. A gRPC `:path` is `"/" Service-Name "/" {method name}` (line 27). [docs: https://raw.githubusercontent.com/grpc/grpc/v1.6.5/doc/PROTOCOL-HTTP2.md @ v1.6.5]
- F28. Backstage components declare `providesApis`/`consumesApis`, and an API's `spec.type` is openapi, asyncapi, graphql or grpc. [docs: https://backstage.spotify.com/docs/portal/core-features-and-plugins/catalog/descriptor-format.md @ 2026-12-15]
- F29. CodeQL's `Next.qll` has `getANextPackage` (a package.json that depends on Next.js), `apiFolder` (both `pages/api` and `app/api`) and `NextAppRouteHandler` (verbs exported from `route.js`). [docs: https://codeql.github.com/codeql-standard-libraries/javascript/semmle/javascript/frameworks/Next.qll/module.Next$NextJS.html @ 2026-12-15]
- F30. CodeQL models-as-data are rows such as `["execa","Member[shell].Argument[0]","command-injection"]`, using a dotted access path. [docs: https://codeql.github.com/docs/codeql-language-guides/customizing-library-models-for-javascript @ 2026-12-15]
- F31. Semgrep gates rules by file globs (`paths` include/exclude) and filters names with `metavariable-regex`. [docs: https://docs.semgrep.dev/writing-rules/rule-syntax.md @ 2026-12-15]
- F32. stack-graphs was archived on 9 Sep 2025 and is no longer supported. [docs: https://github.com/github/stack-graphs @ 2026-12-15]
- F33. stack-graphs resolves identifiers, not route strings, so it would not close this gap even if maintained. [inferred: from F32]
- F34. Nx plugins add dependencies to one project graph through `createDependencies`, each analysing its own files. [docs: https://nx.dev/docs/kb/project-graph-plugins @ 2026-12-15]
- F35. Framework knowledge works best as one module per framework with most rules as data rows, gated by detection and file globs, writing into one shared graph. [inferred: from F29,F30,F31,F34]

## What I could not verify

- U1. Which route manifests exist without a full build [unknown] Resolve by: running `next build`, `svelte-kit sync` and `nuxi prepare` on the fixtures.
- U2. Next.js `basePath`, i18n and rewrites [unknown] Resolve by: reading literal `next.config` values, else reporting "unknown", on a fixture.
- U3. React Router v7 `routes.ts` and Medusa `middlewares.ts` effects [unknown] Resolve by: the framework docs plus one fixture case each.
- U4. tRPC proxy clients and Hono `hc<AppType>` [unknown] Resolve by: precision on cal.com and create-t3-app fixtures before enabling by default.
- U5. YAML OpenAPI specs without a dependency [unknown] Resolve by: counting YAML-only specs in target projects, then a YAML-subset parser or a small optional dependency.
- U6. Ranking weight of pack edges [unknown] Resolve by: a replay ablation in the gap 1 harness, then the gap 8 ranker.

## Confidence

High for F1 to F10: the v4 source and the testers' reports in this repository. Medium-high for F11 to F32 and F34: official documentation and upstream source, read through the researcher's report. Medium for F16, F19, F33 and F35: design conclusions.

## Recommendation

Option B: declarative packs (a path grammar plus caller rows) with small hooks, writing into the one map, with contracts (option D) as the top tier. Each pack uses the shared pack interface from Wave 1 and reports undecidable files and callers through the gap 2 coverage contract. This is a Wave 2 step in `docs/plans/factory-core-plan.md`.

### Options

| Option | Pros | Cons |
|---|---|---|
| A. More regexes in `extract.js` | Quick | Framework rules in the core (against decision 0020 item 3); not measurable per framework |
| **B. Declarative packs (grammar + call rows) + small hooks, into the one map** | Zero dependencies; deterministic; measured per pack; CodeQL/Semgrep/Nx practice | A pack per family to maintain; callers need a precision gate |
| C. Embed CodeQL, Semgrep or tree-sitter | Mature models | Large binary or native dependencies; CodeQL licence terms; breaks zero-dependency |
| D. Contracts only (OpenAPI, proto, GraphQL) | Highest precision | Mercur and Outline links have no spec |

### Design

- **Files.** `lib/map/packs/index.js` holds the registry, detection and the runner. `lib/map/packs/fileroute.js` is a shared engine that turns a file path into a route. One pack per family: `nextjs.js` (app and pages routers), `medusa.js` (routes plus JS SDK), `sveltekit.js`, `nuxt.js`, `remix.js` (v2 flat routes), `rpc-dotted.js` (Koa or Express routers registering dotted names, plus tRPC), `openapi.js` (spec plus openapi-fetch and generated clients), later `grpc.js` and `graphql.js`. Fixtures go in `eval/packs/<id>/`.
- **Pack shape**, for example `{ id: 'medusa', version: 1, detect: { deps: ['@medusajs/framework', '@medusajs/medusa'] } /* nearest package.json is the pack root */, routes: { dir: 'src/api', file: /^route\.[cm]?[jt]s$/, segments: [[/^\[(\w+)\]$/, ':param']], methods: 'exported-verbs' }, callers: [{ call: 'sdk.client.fetch', path: 'Argument[0]', method: 'Argument[1].Member[method]', default: 'GET', base: '/' }], sdkTable: 'node_modules/@medusajs/js-sdk' /* optional: method to route, read once */, hook(ctx) {} /* escape hatch, returns links */ }`. `ctx` reuses `build.js`'s first pass (files, parsed code, constants, resolver), so no file is read twice. Caller rows use CodeQL-style access paths (F30), so most packs are data.
- **Output into the one map.** File-route packs emit the existing `route:<normalized>` ids, so the current caller matching links plain `fetch('/admin/…')` strings for free. Each pack edge adds `producer: "pack:medusa@1"`, `confidence` and `at` (file:line). Dotted RPC over HTTP becomes `route:/api/documents.list`, because the pack joins the mount prefix and the client's `baseUrl` constant (F22, F23). Proxy-style tRPC calls (`api.post.byId.useQuery`) become `rpc:trpc:post.byId`. A contract file becomes `contract:openapi:<file>#<operation>`, linking spec, handler and caller.
- **Confidence values.** 1.0: both sides match through a contract. 0.9: file convention plus a literal caller that matches exactly. 0.7: the base is unresolved and the caller matched by suffix.
- **Precision gate ("unknown, check").** A caller matching more than 3 routes (today's suffix threshold, F9) gets no links, only `{from, kind: 'unresolved-call', pattern: '/*.create', candidates: 31, at}`; impact prints "unknown: could reach 31 routes, check", never "no dependents". Resolving `this.apiEndpoint` from subclass fields turns Outline's base-store calls (F24) into 0.7 links.
- **Coverage and fail-safe.** Files a detected pack cannot read (a `route.ts` with no exported verb, a non-literal `basePath`) are marked `pack:<id>:<reason>` and reported as unread through the gap 2 contract. `factory packs` lists each detected pack, its evidence (`package.json:dependencies.next`) and counts (routes, callers, unresolved, skipped). `settings.json` `packs.enable|disable` overrides; `declared.json` wins; a detected-but-disabled pack reports "route links unknown".
- **Determinism and speed.** Grammars are pure path operations, O(files); callers use the existing scan; output sorted, no timestamps. Budget: all packs together add at most 10% build time on Grafana's 26k files, timed per pack.
- **Dependencies.** None. JSON OpenAPI needs nothing; YAML specs are open (U5).

### Proof gates

Each pack has `eval/packs/<id>/`: a synthetic fixture, two unseen public projects, and `expected.json` from an independent oracle (the framework's own route manifest, such as Next.js `app-paths-manifest.json` or SvelteKit/Nuxt generated route types, else an audited list).

| Pack | Development repository | Held-out | Gate |
|---|---|---|---|
| medusa | mercurjs/mercur | medusajs/medusa (`packages/medusa/src/api`), medusajs/nextjs-starter-medusa (SDK callers) | at least 345 of 352 Mercur routes; at least 20 of 25 SDK sites linked, the rest "unknown, check" |
| nextjs | scaffold-eth-2 | calcom/cal.com, dubinc/dub | route recall 98% or more against the manifest |
| sveltekit / nuxt / remix | sveltejs/realworld / nuxt/nuxt.com / epicweb-dev/epic-stack | one other public app each | recall 95% or more |
| rpc-dotted | outline/outline | t3-oss/create-t3-app, calcom/cal.com (tRPC) | at least 180 of 186 Outline endpoints; client-server top-20 misses fall from 35 to 7 or fewer |

- **Every pack:** caller precision of 95% or more on a 100-link independent audit; unresolved share reported; no regression on Actual's replay.
- **Planted faults on a Mercur copy** (5 of 5 must pass): (1) rename `[id]` to `[sellerId]`: the route id is unchanged; (2) delete a handler file: its callers show up as "dangling: no route" and do not vanish; (3) add `sdk.client.fetch("/admin/nonexistent")`: reported as dangling; (4) plant ``client.post(`/${x}.create`)``: "unknown, check" with a candidate count, no links; (5) plant a decoy `route.ts` outside `src/api`: no route is created.

## Sources

- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`, `factory-core/eval/reports/2026-12-15-replay-v4.md`
- `factory-core/lib/map/extract.js`, `factory-core/lib/map/build.js`, `factory-core/README.md`
- `docs/decisions/0020-factory-core-impact-map.md`
- https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes
- https://docs.medusajs.com/learn/fundamentals/api-routes/index.html.md
- https://svelte.dev/docs/kit/routing
- https://nuxt.com/docs/4.x/directory-structure/server.md
- https://v2.remix.run/docs/file-conventions/routes
- https://docs.medusajs.com/resources/js-sdk/index.html.md
- https://raw.githubusercontent.com/medusajs/medusa/develop/packages/core/js-sdk/src/admin/product.ts
- https://trpc.io/docs/rpc
- https://raw.githubusercontent.com/outline/outline/main/server/routes/api/documents/documents.ts
- https://raw.githubusercontent.com/outline/outline/main/server/routes/api/index.ts
- https://raw.githubusercontent.com/outline/outline/main/app/utils/ApiClient.ts
- https://raw.githubusercontent.com/outline/outline/main/app/stores/base/Store.ts
- https://www.getoutline.com/openapi.json
- https://cdn.jsdelivr.net/npm/openapi-fetch@0.17.0/README.md
- https://raw.githubusercontent.com/grpc/grpc/v1.6.5/doc/PROTOCOL-HTTP2.md
- https://backstage.spotify.com/docs/portal/core-features-and-plugins/catalog/descriptor-format.md
- https://codeql.github.com/codeql-standard-libraries/javascript/semmle/javascript/frameworks/Next.qll/module.Next$NextJS.html
- https://codeql.github.com/docs/codeql-language-guides/customizing-library-models-for-javascript
- https://docs.semgrep.dev/writing-rules/rule-syntax.md
- https://github.com/github/stack-graphs
- https://nx.dev/docs/kb/project-graph-plugins
