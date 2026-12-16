# factory-core v4 — public benchmark on 5 projects chosen by the tester

Rules: only README.md was read, only the CLI was run, and nothing in v4 was edited. Repos were cloned with `GIT_LFS_SKIP_SMUDGE=1 git clone --depth 400` into `/tmp/bench/`; all are public and had commits in December 2026. Date: 2026-12-15.

Scripts are in `/home/claude/acceptance/bench/`:
- `assign.js`: the hand section assignments, written as explicit rules.
- `coverage.js`: per-language coverage.
- `sample.js`, `nonimport.js`: precision samples.
- `coverage*.txt`, `sample-*.json`: raw output.

Timing is wall clock and peak RSS from `getrusage` (`/usr/bin/time` is not installed).

| Slot | Project | Why chosen |
|---|---|---|
| (a) crypto wallet | **RabbyHub/Rabby**: browser-extension EVM wallet, TS/React | real, active, MV3 background + UI + content script |
| (b) Solidity + TS | **scaffold-eth/scaffold-eth-2**: Solidity contracts (Hardhat/Foundry) + Next.js frontend + deploy scripts | the reference dapp starter |
| (c) multi-vendor marketplace | **mercurjs/mercur**: multi-vendor marketplace on Medusa (TS monorepo: API, admin, vendor panel, storefront) | B2B/multi-vendor |
| (d) non-JS backend with API | **netbox-community/netbox**: Python/Django + REST/GraphQL API | large, mature Python API |
| (e) scale, ≥ 15,000 files | **grafana/grafana**: 26,027 files, Go + TS + SQL + CUE | mixed-language monorepo |

## 1. Results

| | Rabby | scaffold-eth-2 | mercur | netbox | grafana |
|---|---|---|---|---|---|
| Tracked files | 3,059 | 309 | 7,441 | 2,331 | 26,027 |
| File nodes in map | 3,048 | 318 | **5,298** (2,153 dropped by default `vendor` ignore) | 2,258 | 25,539 |
| init: "needs a section" entries / unplaced files | 16 / 323 | 23 / 153 | 86 / 574 | 95 / 950 | 376 / 7,088 |
| Manual decisions until `sections` passed | 16 (1 pass) | 23 (1 pass) | 86 (1 pass) | 95 (1 pass) | 376 (1 pass) |
| `cards` | valid | valid | valid | valid | valid |
| `map build` run 1 / run 2 | 1.51 s / 1.28 s | 0.24 s / 0.20 s | 1.95 s / 1.63 s | 0.20 s / 0.22 s | 9.92 s / 9.74 s |
| Peak memory run 1 / run 2 | 142 / 140 MB | 61 / 62 MB | 159 / 157 MB | 59 / 59 MB | 395 / 385 MB |
| Two runs identical | yes | yes | yes | yes | yes (18.6 MB map) |
| Links | 9,711 | 284 | 11,968 | 101 | 55,627 |
| Code files the map can read | **98.4%** (1,872/1,902) | **96.1%** (198/206) | **68.6%** (4,419/6,437) | **3.1%** (55/1,787) | **58.9%** (11,896/20,194) |
| Zero-link share of *read* files | TS 1.0%, JS 50% | TS 9.0%, JS 35.9% | TS 2.4%, JS 83.3% | TS 1.9%, JS 100% | TS 1.8%, SQL 16.2%, JS 30.2% |
| Not read at all (always zero links) | HTML 7, shell 3 | **Solidity 6** | 1,998 TS under `vendor/` (skipped as "vendored") | **Python 1,310**, HTML templates 410 | **Go 7,895**, CUE 234, proto 15 |
| 20-link precision sample (seed 2027) | 20 R | 16 R / 2 F / 2 U | 20 R (+8/8 R non-import) | 20 R (all TS imports) | 20 R (all imports); non-import supplement 6 R / 6 F |

Notes on the counts:
- "Code files" means files in a programming language: JS/TS/Vue/Svelte/Solidity/Go/Python/SQL/shell/CUE/proto/HTML templates.
- "Can read" means the extension is scanned and the file is not skipped.
- JS zero-link files are mostly stand-alone config and build scripts. That is expected, not a miss.

Precision is high wherever the scanner reads the code: 96 of 100 sampled links were REAL, and the samples are dominated by imports. The problem is coverage, not precision.

FAKE and UNCLEAR links in the samples:
- scaffold-eth-2 `e2e/report/github.ts:67`: `this.call("PATCH", …)` became handler `key:call:PATCH`. An HTTP-verb helper is read as a call by name.
- scaffold-eth-2 `Deploy.s.sol.template.mjs` → `DeployHelpers.s.sol`: the `import` sits inside Solidity source text that the template writes out, not in the JS itself.
- UNCLEAR: `process.env.RPC_URL = network` is an assignment recorded as a "read".
- UNCLEAR: an env read inside generated-code text (`"$$process.env.X$$"`).
- grafana non-import supplement (12 links, seed 99), 6 fake:
  - 2 object keys in test fixtures (`name:`, `editor:`) recorded as handlers.
  - 3 SQL table links that point at the **schema** (`` `grafana`.`user` `` → `table:grafana`, `test_schema`).
  - 1 frontend HTTP client call recorded as a route **definition** (`getBackendSrv().post('/api/datasources', …)`).

## 2. Scale test (grafana, 25,539 files in map, 55,627 links)

| Query | Time / peak | Forward | Impacted (direct) | Candidates | JSON size |
|---|---|---|---|---|---|
| `packages/grafana-data/src/index.ts` | 0.78 s / 196 MB | 181 | 7,722 (4,491) | 8,169 | 4.6 MB |
| `public/app/core/services/backend_srv.ts` | 0.43 s / 185 MB | 22 | 513 (145) | 5,620 | 1.9 MB |
| `pkg/api/api.go` (the Go HTTP router) | 0.40 s / 182 MB | 0 | **0** | 0 | 249 B |
| `route:/api/datasources` | 0.43 s / 182 MB | 0 | 38 (7) | 38 | 22 KB |
| `table:dashboard` | 0.43 s / 182 MB | 0 | **2** (a schema snapshot + one e2e test) | 2 | 1.3 KB |

Speed and memory are fine at this scale.

The answers are lopsided:
- A hub TS file returns 8,000 candidates.
- The Go router returns nothing.
- The core `dashboard` table returns 2 files, while about 162 Go files under `pkg/` mention the table.

## 3. What kinds of connections are missed (by project)

**(a) Rabby (wallet extension).**
- Imports, events and env vars are well covered.
- **Missed: the UI → background RPC channel.** The UI calls `wallet.<method>()` 961 times (376 distinct methods) through a proxy over extension messaging. None of it links to the background controller method it reaches.
- **Missed: dapp → provider RPC method names** (`eth_*`, `personal_*`, `wallet_*`), which are dispatched by string to the provider controller.
- These are the paths that move money (approvals, signing), so impact on the signing controller does not reach the screens that trigger it.

**(b) scaffold-eth-2 (Solidity + TS).**
- **Solidity is not read:** contracts, their imports and inheritance are invisible.
- **Missed: contract-by-name links:**
  - frontend hooks such as `useScaffoldReadContract({ contractName: "YourContract" })`, used in 8 files;
  - deploy scripts that deploy a contract by name;
  - the generated `deployedContracts` ABI file that connects them.
- Next.js app-router pages are not routes (a documented limit).
- Template files that *write* code produce text-only links (the fake above).

**(c) mercur (multi-vendor marketplace).**
- **Missed (silent): the seller side of the marketplace.**
  - The default ignore `**/vendor/**`, meant for third-party code, drops `packages/vendor/` (the seller dashboard) and `packages/core/src/api/vendor/**` (the seller API): 2,153 files in all. `factory sections` raises no warning, because ignored files need no section.
  - When I removed that ignore and assigned the folders (7 more decisions), the files appear, but 1,998 are still skipped as "vendored", and the README lists no setting to override that.
  - In a marketplace, "vendor" is the domain word.
- **Missed: framework file-based API routes.** 352 `api/**/route.ts` files, 191 of them seller routes, export `GET`/`POST` handlers by convention. The map has **0 route nodes**.
- **Missed: admin/storefront calls through an SDK client** (`sdk.client.fetch("/admin/…")`, 25 sites), which have no route to land on.
- **Missed: event subscribers** configured through exported config objects and event-name constants; only 9 event nodes are found.
- **Missed: workflow/step composition and module links,** which go through framework helpers, not imports.

**(d) netbox (Python/Django).**
- **Python is not read:** 1,310 `.py` files and 410 Django templates contribute 0 links.
- **Missed:**
  - Django URLconfs (26 `urls.py`, about 384 `path()` routes) → views;
  - models → migrations / serializers / filtersets;
  - template inheritance and includes;
  - REST/GraphQL schema → model.
- The 101 links in the map are TypeScript imports inside the small frontend bundle.
- Calls from that frontend to the API pass URLs read from page data, which no scanner could resolve.

**(e) grafana (Go + TS).**
- **Go is not read:** 7,895 files, the whole backend, including 244 route registrations in `pkg/api/api.go` and the Go SQL.
- **Missed: frontend → backend calls,** because no route definitions are found on the Go side. Worse, 53 frontend client calls (`getBackendSrv().get/post`) are recorded as route definitions.
- **Missed or wrong: SQL tables.** 661 of 1,334 table links (50%) point at the schema name instead of the table.
- **Missed: CUE schema kinds → generated Go/TS code.**
- **Missed silently: the default `**/build/**` ignore drops `pkg/build/` (365 first-party Go files),** and Rabby's `build/` scripts with their tests.

## 4. Verdict: does it work for any project today? **No.**

It is fast, deterministic and precise wherever it can read. On a JS/TS-first project it is genuinely useful: Rabby and scaffold-eth-2 have about 96–98% of code files read and a 1–9% zero-link share for TS.

It does not represent "any project":
1. **Language coverage.** Projects whose core is Python (netbox: 3% of code read), Go (grafana: 41% of code unread, the whole backend) or Solidity (scaffold-eth-2's contracts) get maps with large blind spots. A blind spot looks exactly like "no dependents", and impact cannot warn about it.
2. **Silent exclusion by default.** Generic ignore and skip words (`vendor`, `build`) remove first-party code with no warning. mercur loses its seller side, 31% of its TypeScript, and the user cannot opt back in to scanning it.
3. **Framework conventions.** File-based routes (Medusa `route.ts`, Next.js app router), RPC-over-messaging (wallet UI ↔ background), contract-by-name and SDK clients are the main links in these architectures, and they are not seen.
4. **Setup effort grows with structure, not size.** init left 16 to 376 folder decisions; grafana needed 376.

Fair claim today: "works for JS/TS Express-style and React apps"; not yet "any project".
