# factory-core plan: nine solutions in three waves, from "precise where it reads" to "works on any project"

Date: 2026-12-15 · Status: built (v5, 2026-12-16), open items below · Decision: 0020 (amended 2026-12-15) · Evidence: `docs/research/factory-core-impact-map-gaps.md` and the nine gap records `docs/research/factory-core-gap-<N>-*.md`

## Status, 2026-12-16 (v5)

All nine steps are built (295 tests). Three independent testers who did not write the code tested them on public repositories never used during development, then re-tested after each of four fix rounds. Their reports: `factory-core/eval/reports/2026-12-16-independent-{A,B,C}.md`.

| Area | Verdict (last re-test) | Measured |
|---|---|---|
| Links: barrels, route packs, cross-process (2.1, 2.3, 2.4) | ready, with known gaps | Precision on 50-link samples: cal.com 49/50, MetaMask 50/50, b2b-starter-medusa 49/50, TanStack barrels 3,779/3,779; MetaMask sender→receiver pairs 16/16 real; 0 false "complete" in 19 attempts |
| Harness and ranker (1.4, 3.1) | ready | The tester's own replay matches `eval replay` with 0 mismatches on 305 queries; top 10 beats the whole same-folder list on safe-wallet-web (+0.108, CI above 0); predicted top-20 recall within ±5 points on both repos; `p` calibration error 0.10 → 0.02; leaks, edited files and missing queries fail the gate |
| Skipping, setup, Go/Python/Solidity (1.3, 2.2, 2.5) | ready | Python 99–100% of real importers linked (saleor), Go 12,998/12,999 (gitea), Solidity 657/657 (v4-core); review lists ≤ 20 lines; `init --force` keeps hand edits |
| Never silently safe (1.2) | last re-test before round 4: not ready; round 4 not yet re-tested | Round 3 added a safety net: any tracked code or config file that names a target by path or module name without a link makes the answer partial. 0 false partials in 40 random answers; caught 6 of 11 new loaders, and round 4 linked 4 of the other 5 |

**Gates not met (kept open, not hidden):**
- 2.1 barrels: candidates on Actual leaf seeds down 59.5% (gate ≥ 70%; Grafana 79.7%).
- 2.2 languages: Grafana with Go ~26 s and ~805 MB on 2 cores (gates ≤ 30 s on 4 cores, ≤ 600 MB); tree-sitter-go 0.25 cannot parse Go 1.26 `new(expr)` (documented).
- 2.3 routes: packs add ~17% build time on Mercur (gate ≤ 10%; Grafana +8.8%, Rabby +17% pass).
- 2.4 cross-process: channels paired on MetaMask 5% (gate ≥ 80%) — its `submitRequestToBackground` handlers live in `@metamask` packages outside the repo, and polkadot-js's `case` handlers are three calls from the port; both are reported `unknown`, never silent.
- 3.1 ranker: on documenso the top 10 beats the whole same-folder list only without lock files in the truth (−0.006 lower bound with them); top 10 ≥ before + 0.08 fails on safe-wallet-web (+0.054).
- Known limits: a Python module name built from a constant (`APP + ".core"`); a path split across lines or built from variables in another language; cal.com's runtime-set axios base; the older text-mention list is noisy on common words (about 1,700 entries for `prisma` on cal.com; it never changes the answer).
- Next: tester A re-tests round 4; then the open gates above, in this order: MetaMask pairing through messenger handlers, barrel weighting of type-only imports, route caller-pass speed, ranker features.

## Where it stands (v4)

The links it records are real (96 of 100 sampled), it builds 26,000 files in about 10 seconds, and its write guard fails safe. Its gaps, each now researched in its own record:

| Gap | Record | In one line |
|---|---|---|
| 1 | `docs/research/factory-core-gap-1-measure-misses.md` | Nothing in the repo measures what the map misses |
| 2 | `docs/research/factory-core-gap-2-unread-fail-safe.md` | Unread files look safe |
| 3 | `docs/research/factory-core-gap-3-any-language.md` | Only JavaScript and TypeScript are read |
| 4 | `docs/research/factory-core-gap-4-skip-evidence.md` | Folder names like `vendor` and `build` drop first-party code |
| 5 | `docs/research/factory-core-gap-5-framework-links.md` | File routes, dotted RPC names and SDK clients are not linked |
| 6 | `docs/research/factory-core-gap-6-cross-process.md` | Links between separately running parts are not linked |
| 7 | `docs/research/factory-core-gap-7-barrels.md` | Barrel files tie everything together |
| 8 | `docs/research/factory-core-gap-8-ranking-budget.md` | The ranked list matches a same-folder baseline, and lists are unbounded |
| 9 | `docs/research/factory-core-gap-9-init-from-manifests.md` | `factory init` places folders by keyword and needs manual fixes |

## The owner's decisions, 2026-12-15

1. **Tree-sitter is an optional add-on.** The core stays zero-dependency. Without the add-on, files in languages the core cannot read are `unread` with reason `no_extractor:<lang>`, and impact reports them as unknown, never as "no dependents". With it, they become `syntactic` (gap 3).
2. **Exit codes change.** `factory impact` exits 0 when the answer is complete, 3 when it is partial, 4 when it is unknown; `--allow-partial` maps 3 and 4 to 0 for interactive use (gap 2). The README's "0 = passed, 1 = failed" line changes with the code.
3. **Research is kept in the repo.** The nine gap records live in `docs/research/` and pass `node kit/scripts/validate_docs.js --type research`. Private projects' measurements still stay in their own repositories.

## Wave 1: foundations, with the gap 1 harness in parallel

Wave 1 builds what every later step writes into or reports through. The harness is built at the same time, because every gate below is measured with it.

| # | Step | Record | Proof required (gate numbers) |
|---|---|---|---|
| 1.1 | **Shared pack interface.** One contract for every producer: `{id, version, detect, extract(parsed, ctx) → {nodes, edges, coverage}}`, after Nx `createDependencies`. Every edge carries `producer`, `confidence` and `at` (file:line). A file or call a pack cannot decide is reported through the 1.2 coverage contract, never guessed. Language packs (gap 3), convention packs (gap 5) and the cross-process pack (gap 6) all implement it. | gaps 3, 5, 6 (pack shapes in each record's Design) | v4's JS/TS scanner runs behind the interface with a byte-identical map on the five benchmark projects; no pack is detected on a repository without its evidence |
| 1.2 | **Gap 2: file states and exit codes.** One state per file: `precise`, `syntactic` (with `partial`), `text-only`, `unread` with a closed reason, `not_code`. Every impact answer carries `status` (`complete`, `partial` or `unknown`); exit codes 0 / 3 / 4 with `--allow-partial`; `factory coverage`; `factory check` fails on unread code without an allow entry, on a rising unread count, and on extractor crashes. | `docs/research/factory-core-gap-2-unread-fail-safe.md` | Totality 100% on all 5 projects; Grafana `pkg/api/api.go` and NetBox `devices.py` answer `unknown`, exit 4; `backend_srv.ts` answers `partial` with `api.go` in `mentions`; 0 of 7 planted dependents missed silently per repository; 0 `complete` answers missing an unread co-changed file on replay; Rabby ≥ 90% of queries `complete` with ≤ 10 allow entries and median unknown size ≤ 30; Grafana build ≤ 10.9 s and memory ≤ +10% |
| 1.3 | **Gap 4: evidence-based skips.** `lib/map/classify.js`: user intent, then first-party proof from workspace members, then ecosystem vendoring proof, then generated markers (scanned, down-ranked), then compiled output; name-only suspicion is scanned and listed. `build`, `dist`, `out`, `vendor` and `__generated__` leave the git-mode default ignore. `factory map skips` lists every skip with its evidence. | `docs/research/factory-core-gap-4-skip-evidence.md` | Mercur: 0 of 2,153 benchmark files missing, 0 of 2,001 path-hit files skipped; Grafana: all 366 `pkg/build` files mapped (196 tagged fixture), ≥ 1,100 tagged generated, flot listed with a reason; Rabby `build/`, `__tests__/build` and `_raw/vendor/bitbox02` scanned, `.yarn/releases` skipped with a reason; 0 first-party files skipped in a 50-file audit per reason on NetBox and scaffold-eth-2; 6 of 6 planted faults; Grafana build ≤ +5% |
| 1.4 | **Gap 1: measurement harness** (in parallel). `factory eval`: replay at each parent with history rebuilt only up to the parent, baselines (same-folder, co-change, one-hop, random), miss attribution with the silent-miss rate, a SCIP oracle, planted links with decoys, audited precision samples, observation mode, and a gate command. | `docs/research/factory-core-gap-1-measure-misses.md` | `--legacy` mode reproduces v4 within ±0.01 (Outline 0.141 / 0.184 / 0.585, same-folder 0.137; Actual held-out top 10 0.159); byte-identical `scores.json` on Outline and Grafana; import plant recall ≥ 99% and 0 decoy links on Actual, Outline and Rabby; 20 Python and 20 Go plants give 20 silent misses before 1.2 and 20/20 `unknown` after |

## Wave 2: in parallel, after Wave 1

Each step writes into the one map through the 1.1 interface and reports what it cannot decide through the 1.2 contract. The five steps do not depend on each other, except that gap 7's Python and Go part waits for gap 3, and gap 9 reuses gap 4's workspace-member detection.

| # | Step | Record | Proof required (gate numbers) |
|---|---|---|---|
| 2.1 | **Gap 7: barrels.** Spec-exact `ResolveExport` with zero dependencies; import edges point at the defining file with the names and the chain; the barrel stays as a weak edge never queued for depth 2; unresolvable names fall back to linking everything at tail weight; full-precision sorting. Optional oxc record source; TypeScript checker as the oracle only. | `docs/research/factory-core-gap-7-barrels.md` | ≥ 99% agreement with the TypeScript oracle on `exact`, < 0.5% exact-but-wrong; median candidates on leaf seeds down ≥ 70% with the full set ⊇ v4's and ≥ 25 distinct scores in the top 50; top-20 pooled recall ≥ v4 and full-list recall ≥ v4 − 0.01 on Actual and Outline; Grafana build ≤ +15% time, ≤ +20% memory; 5 of 5 planted faults |
| 2.2 | **Gap 3: any language.** Core: language detection from Linguist's table, unknown extensions kept as `lang: "unknown"`. Optional tree-sitter add-on: per-language packs with resolvers for Go, Python, Solidity, Rust and Java/Kotlin, a worker pool with sorted output, a content cache. Opt-in SCIP ingestion, rejected whole when stale. | `docs/research/factory-core-gap-3-any-language.md` | With the add-on: NetBox ≥ 95% of `.py` read and ≥ 95% of first-party imports resolved, 50-link audit ≥ 95% REAL; Grafana ≥ 95% of Go read, `api.go` impacted > 0, cold ≤ 30 s on 4 cores, warm ≤ 12 s, ≤ 600 MB; scaffold-eth-2 and OpenZeppelin 100% of `.sol` read and imports resolved; tokio and spring-petclinic ≥ 90% resolved; ≥ 0.95 precision and ≥ 0.70 recall against scip-python and scip-go; byte-identical across 1 to 8 workers. Without it: those files `unknown`, exit 4 |
| 2.3 | **Gap 5: framework convention links.** Declarative packs (path grammar plus caller rows): Next.js, Medusa, SvelteKit, Nuxt, Remix, dotted RPC (Koa/Express names and tRPC), OpenAPI. A caller matching more than 3 routes links nothing and reports "unknown, check" with a candidate count. | `docs/research/factory-core-gap-5-framework-links.md` | Medusa ≥ 345 of 352 Mercur routes and ≥ 20 of 25 SDK sites; Next.js route recall ≥ 98% against the manifest; SvelteKit, Nuxt, Remix recall ≥ 95%; dotted RPC ≥ 180 of 186 Outline endpoints and client-server top-20 misses from 35 to ≤ 7; caller precision ≥ 95% on a 100-link audit per pack; two unseen public projects per pack; 5 of 5 planted faults on Mercur; all packs ≤ +10% build time |
| 2.4 | **Gap 6: cross-process links.** Pack `xproc`: manifest entry chains, transport adapters, channel names (literal, constant, value set, template prefix, else unknown), proxy joins checked against the receiver's dispatch, shared contracts, two-way impact and `member:` ids; every channel `paired`, `sender-only`, `receiver-only`, `unknown-name` or `ambiguous`. | `docs/research/factory-core-gap-6-cross-process.md` | ≥ 95% of Rabby's 1,018 proxy sites joined to the right member, `switchSceneAccount` `sender-only`; all 7 `approveToken` callers in the top 10; Rabby provider names 6 paired, 5 fallback, 0 unlinked; 5/5 entries plus the `sw.js` chain; Rainbow 48/48 oRPC sites; ≥ 95% audited precision on 50 edges per project; ≥ 80% of channels paired on the MetaMask extension and Actual's desktop app, 0 silent drops; top-10 recall +0.10 on background-and-UI commits; 6 of 6 planted faults; ≤ +20% build time |
| 2.5 | **Gap 9: setup from manifests.** An evidence ladder in `lib/init/`: existing `sections.json`, then catalogs and architecture files, then manifests (with kind from manifest), then CODEOWNERS, then content and import neighbours, then keywords; tiers 0 to 2 `confirmed`, 3 to 5 `proposed`; docs never in code sections; `init --check`; hand edits kept. | `docs/research/factory-core-gap-9-init-from-manifests.md` | Review list ≤ 20 lines everywhere; Grafana ≤ 40 edits (from 376), Outline ≤ 10 (from 80); median drop ≥ 70% with no project worse; ≤ 1% of `confirmed` placements misplaced; 0 docs files in code sections outside listed exceptions; byte-identical across runs and shuffled order; acceptance leftovers ≤ 1 file / 2 folders; 7 of 7 planted faults; five held-out projects with truth files |

## Wave 3: the ranker, after Wave 2

| # | Step | Record | Proof required (gate numbers) |
|---|---|---|---|
| 3.1 | **Gap 8: learned ranker and list budget.** Logistic regression per repository on time-split history (a dependency-free GBDT behind the same interface, adopted only if it wins by ≥ 0.03 recall@10 on 4 of 5 projects); the candidate pool adds same-folder files and co-change neighbours; `must_review` = top k ∪ {p ≥ cutoff} from held-out calibration, with card rules, declared and tested-by links pinned; the full set always listed by section; `uncalibrated` when the model cannot be trusted. | `docs/research/factory-core-gap-8-ranking-budget.md` | On every project, top-10 pooled recall beats the whole same-folder list with the CI lower bound above 0; top 10 ≥ v4 + 0.08 and beats a pure ROSE top 10; predicted `recall_at[20]` within ±5 points on a later window; Grafana `index.ts`: `must_review` ≤ 50 files, `full` still all 8,169, under 1 s; byte-identical `ranker.json`; 4 of 4 planted faults (leakage, planted coupling, shuffled labels, changed schema) |

It comes last because it trains on the Wave 2 links as features and is judged by the 1.4 harness.

## Then: independent testing

- The same independent testers run every gate above on the benchmark (Rabby, scaffold-eth-2, Mercur, NetBox, Grafana, Outline), on Actual and Outline held-out commits, and on each step's held-out public projects. They read only the README and the public `--json` contracts, as for v4.
- A step ships only if its target improves, no project gets worse, and sampled precision stays at or above 95% (decision 0020 item 4).
- Private projects are measured too. Their reports stay in their own repositories, and a fix they reveal must also hold on a public project.

## Carried over, not yet researched

- Qualified table names and links confirmed at both ends (Grafana's schema-name table links, F9 in `docs/research/factory-core-impact-map-gaps.md`). It needs its own record before it is scheduled.

## How the work runs

Open: whether these steps run through the kit's own pipeline (goal → research → spec approval → tests first → build → gate → review → merge) is the owner's decision.
