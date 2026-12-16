# factory-core plan: from "precise where it reads" to "works on any project"

Date: 2026-12-15 · Status: proposed · Decision: 0020 · Evidence: `docs/research/factory-core-impact-map-gaps.md`

## Where it stands (v4, commit d416460)

The links it records are real (96 of 100 sampled), it builds 26,000 files in about 10 seconds, and its write guard fails safe. Its gaps:

- Only JavaScript and TypeScript are read, and unread code looks safe.
- Folder-name guesses drop first-party code.
- Links made by convention or across processes are not seen.
- Mixed-language repos get some link types wrong.
- The ranked list matches a same-folder baseline.

## Steps, in order

Each step names the research finding (F) it answers and the proof required before it ships.

| # | Step | Answers | Proof required |
|---|---|---|---|
| 1 | **Measurement harness.** History replay, compiler cross-check, audited samples and planted links, reported per link type, in `factory-core/eval/` | U1, U2 | The harness reproduces the v4 numbers in the reports; planted links of each kind are counted |
| 2 | **Fail safe.** Read level per file (precise, syntactic, unread); impact lists unread files in affected sections as unknown; every skipped file listed with a reason; vendored code decided from evidence and `.gitattributes` | F3–F6, F28, F29 | Impact on an unread file says "unknown"; Mercur's seller side and Grafana's `pkg/build` are mapped; vendored bundles are still skipped, with a listed reason |
| 3 | **Browser-extension pack.** Manifest entry points, named ports, message types, page messages, storage keys, method proxies, two-way name links, a protocol package as a contract | F8, F23, F24, F30 | Rabby's UI-to-background calls are linked; planted ports and messages are detected; sampled precision ≥ 95% |
| 4 | **Barrels and two-tier lists.** Imports resolve through `index.ts` re-exports to the defining file; a "must review" list sized by budget plus the full set by section | F10, F31 | Fan-out on Grafana's shared files falls; nothing is dropped from the full set |
| 5 | **Universal parsing.** Tree-sitter for every language as the floor, SCIP indexes where an indexer exists, Solidity via its grammar plus Slither | F3, F16–F18 | NetBox and Grafana's Go are read; the blind-spot report matches the testers' count |
| 6 | **More packs.** File-based routes, dotted RPC routes, SDK clients, generated contract bindings | F7, F21, F22, F25 | Mercur's 352 routes appear; each pack ships with fixtures from two public projects it wasn't written against |
| 7 | **Confirmed link types.** Both ends confirmed; qualified table names | F9 | Grafana's sampled non-import links are real |
| 8 | **Init from existing truth.** Workspace manifests, `CODEOWNERS`, catalogs and the repo's own architecture map before keyword guesses | — | Manual edits drop on every benchmark project |
| 9 | **Learned ranker.** Per repository, trained on older commits, judged on held-out ones | F12–F15, F27 | The top 10 beats the same-folder baseline on every benchmark project |

## The gate for every step

- The same independent testers run the step on the benchmark (Rabby, scaffold-eth-2, Mercur, NetBox, Grafana, Outline) and on held-out commits.
- A step ships only if its target improves, no project gets worse, and sampled precision stays at or above 95%.
- Private projects are measured too. Their reports stay in their own repositories, and a fix they reveal must also hold on a public project.

## How the work runs

Open: whether these steps run through the kit's own pipeline (goal → research → spec approval → tests first → build → gate → review → merge) is the owner's decision.
