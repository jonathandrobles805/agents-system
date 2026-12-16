# Research: where factory-core's impact map fails, and how large engineering organizations close each gap

- Question: On real projects of different kinds, what does factory-core v4's map miss or get wrong, why, and what do established tools and companies do about each failure?
- Slug: factory-core-impact-map-gaps
- Date: 2026-12-15
- Commit: d416460
- Requested by: owner (factory-core Step 0 evaluation); decision 0020

## Method

Two independent testers measured factory-core v4 (`factory-core/eval/README.md`). They could read only its README, never its source, and the authors could not edit their tests. Their reports are copied verbatim into `factory-core/eval/reports/`. External practice comes from the official documentation and engineering blogs listed under Sources, read on 2026-12-15.

## Findings

- F1. On the five-project benchmark, sampled links were almost all real. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:44-44] `96 of 100 sampled links were REAL`
- F2. On the acceptance projects, the tester judged v4 production-ready for JS/TS Express-style projects within its documented limits. [verified: factory-core/eval/reports/2026-12-15-acceptance-v4.md:16-16] `YES for JS/TS Express-style projects`
- F3. Python, Go and Solidity code is not read, and unread code contributes no links. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:36-36] `Python 1,310`
- F4. An unread file is indistinguishable from a file with no dependents, so impact cannot warn about it. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:122-122] `A blind spot looks exactly like "no dependents"`
- F5. The default ignore word `vendor` dropped a marketplace's whole seller side. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:92-92] `2,153 files in all`
- F6. The default ignore word `build` dropped first-party Go code. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:115-115] `365 first-party Go files`
- F7. File-based API routes produced no route nodes. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:95-95] `0 route nodes`
- F8. A wallet extension's UI-to-background calls through a messaging proxy were not linked. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:77-77] `961 times (376 distinct methods)`
- F9. On a mixed Go + TS repository, half the table links pointed at a schema name instead of a table. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:113-113] `661 of 1,334 table links (50%)`
- F10. The map built a 26,027-file repository; one impact query on a shared file returned 8,169 candidates. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:60-60] `8,169`
- F11. On Actual's held-out commits, the full candidate list held 61% of the files the commits changed. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:46-46] `0.608 (115/189)`
- F12. On the same commits, the top 10 held 16%. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:47-47] `0.159 (30/189)`
- F13. Listing every file in the changed file's folder did about as well as the top 20. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:76-76] `A trivial yardstick does about as well as v4's top 20`
- F14. On Outline, a repository nobody used during development, the full list held 59% and the top 10 held 14%. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:125-126] `0.585 (162/277)`
- F15. On Outline, the same-folder yardstick reached a pooled recall close to the top 10. [verified: factory-core/eval/reports/2026-12-15-replay-v4.md:135-135] `pooled 0.137`
- F16. GitHub's code navigation runs on the tree-sitter parser library across many languages. [docs: https://docs.github.com/en/enterprise-cloud@latest/repositories/working-with-files/using-files/navigating-code-on-github @ 2026-12-15]
- F17. GitHub's stack graphs produce navigation data with no configuration and without running the build. [docs: https://github.blog/2021-12-09-introducing-stack-graphs/ @ 2026-12-15]
- F18. Sourcegraph uses compiler-accurate (precise) navigation where an index exists and labels search-based results as the fallback. [docs: https://sourcegraph.com/docs/code-navigation/precise-code-navigation @ 2026-12-15]
- F19. GitHub's code-scanning status page reports scanned files per language and errors. [docs: https://github.blog/changelog/2023-03-27-code-scanning-shows-the-health-of-tools-enabled-on-a-repository/ @ 2026-12-15]
- F20. GitHub Linguist ships default vendored and generated path lists and lets each repository override them per path in `.gitattributes`, including un-vendoring with `linguist-vendored=false`. [docs: https://github-redirect.dependabot.com/github-linguist/linguist/blob/master/docs/overrides.md @ 2026-12-15]
- F21. Nx lets plugins add dependencies to its single project graph through `createDependencies`, each plugin analysing its own files. [docs: https://nx.dev/docs/kb/project-graph-plugins @ 2026-12-15]
- F22. Next.js defines route handlers by the file convention `route.js|ts` inside the `app` directory. [docs: https://nextjs.org/docs/app/getting-started/route-handlers @ 2026-12-15]
- F23. Chrome extension ports carry a name that tells connection types apart, and the receiving side gets the port in `onConnect`. [docs: https://developer.chrome.com/docs/extensions/mv2/messaging @ 2026-12-15]
- F24. MetaMask's messenger names each action with a namespace tied to a typed handler, for example `PermissionController:clearState`. [docs: https://cdn.jsdelivr.net/npm/@metamask/permission-controller@13.0.0/dist/PermissionController-method-action-types.d.cts @ 2026-12-15]
- F25. The wagmi CLI generates typed contract code from ABIs taken from Foundry or Hardhat projects. [docs: https://wagmi.sh/cli @ 2026-12-15]
- F26. Google combines per-language Kythe graphs into one graph for cross-references. [docs: https://opensource.googleblog.com/2020/04/code-search-for-google-open-source.html @ 2026-12-15]
- F27. Meta's test selection learns from historical changes and reports accuracy against the number of items selected per change. [docs: https://engineering.fb.com/developer-tools/predictive-test-selection/ @ 2026-12-15]
- F28. Coverage must be a reported state of every file, because a missing state makes unread code read as safe. [inferred: from F3,F4,F16,F18,F19]
- F29. Vendored code must be decided from evidence and repository overrides, with every skip listed. [inferred: from F5,F6,F20]
- F30. Convention links belong in separately measured plugins that write into one graph, preferring generated typed artifacts. [inferred: from F7,F8,F21,F22,F23,F24,F25,F26]
- F31. The ranking needs learning from each repository's history and a measured list budget, because fixed scores match a same-folder baseline. [inferred: from F12,F13,F14,F15,F27]

## What I could not verify

- U1. Recall for ports, messages, storage keys and convention routes, which have no independent source of truth yet [unknown] Resolve by: planted links and audited samples per link kind (plan step 1).
- U2. Precision beyond the testers' 20-link samples per project [unknown] Resolve by: larger audited samples per link type in the measurement harness (plan step 1).
- U3. Behaviour on repositories larger than 26,027 files [unknown] Resolve by: a scale run on a repository of 100,000+ files after incremental builds land.
- U4. Results on private projects, which are not recorded in this public repository [unknown] Resolve by: running the evaluation on the private project when the tool is installed there.

## Confidence

High for F1 to F15: they come from verbatim reports by testers independent of the code. Medium-high for F16 to F27: they come from official documentation and engineering blogs, read through search results and not all in full. Medium for F28 to F31: they are design conclusions drawn from the findings above.

## Recommendation

Adopt decision 0020 and follow `docs/plans/factory-core-plan.md`: measurement first, then fail-safe coverage, then the browser-extension pack, then barrels and two-tier lists, universal parsing, further packs, confirmed link types, init from existing metadata, and a learned ranker. Each step is gated by the independent testers on the benchmark and on held-out commits.

## Sources

- `factory-core/eval/reports/2026-12-15-acceptance-v4.md`
- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- `factory-core/eval/reports/2026-12-15-replay-v4.md`
- https://docs.github.com/en/enterprise-cloud@latest/repositories/working-with-files/using-files/navigating-code-on-github
- https://github.blog/2021-12-09-introducing-stack-graphs/
- https://sourcegraph.com/docs/code-navigation/precise-code-navigation
- https://github.blog/changelog/2023-03-27-code-scanning-shows-the-health-of-tools-enabled-on-a-repository/
- https://github-redirect.dependabot.com/github-linguist/linguist/blob/master/docs/overrides.md
- https://nx.dev/docs/kb/project-graph-plugins
- https://nextjs.org/docs/app/getting-started/route-handlers
- https://developer.chrome.com/docs/extensions/mv2/messaging
- https://cdn.jsdelivr.net/npm/@metamask/permission-controller@13.0.0/dist/PermissionController-method-action-types.d.cts
- https://wagmi.sh/cli
- https://opensource.googleblog.com/2020/04/code-search-for-google-open-source.html
- https://engineering.fb.com/developer-tools/predictive-test-selection/
