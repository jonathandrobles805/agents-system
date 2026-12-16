# Research: how factory-core can link code across separately running parts (extension messaging, RPC proxies, ports, storage)

- Question: How can factory-core link a browser extension's UI to its background through message passing, named ports, storage keys and RPC proxies, and pair both ends of each channel, and how do Chrome, extension frameworks, RPC libraries and tracing systems model these links?
- Slug: factory-core-gap-6-cross-process
- Date: 2026-12-15
- Commit: cee3063
- Requested by: owner (factory-core gap 6 of 9, plan Wave 2); decision 0020

## Method

A researcher read factory-core v4's evaluation reports and source, re-measured public clones of Rabby (c261e7a7) and the Rainbow browser extension (62ea10cc) with scripts kept outside this repository, and read the documentation listed under Sources on 2026-12-15. Measurements and readings of the two clones are tagged `[inferred]`. Line citations were re-checked against the copies in this repository.

## Findings

### The gap

- F1. Rabby's UI calls `wallet.<method>()` 961 times (376 distinct methods) through a proxy over extension messaging, and none of it links to the background controller method it reaches. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:77-77] `961 times (376 distinct methods)`
- F2. Dapp-to-provider RPC method names (`eth_*`, `personal_*`, `wallet_*`) are also missed. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:78-78] `dapp → provider RPC method names`
- F3. The testers list RPC-over-messaging among the main links of these architectures that the map does not see. [verified: factory-core/eval/reports/2026-12-15-benchmark-v4.md:124-124] `RPC-over-messaging (wallet UI ↔ background)`
- F4. The earlier gap record holds this as F8 and leaves recall for ports, messages and storage keys unmeasured. [verified: docs/research/factory-core-impact-map-gaps.md:49-49] `Recall for ports, messages, storage keys`
- F5. The key scanner registers handlers only through literal `method`, `handle`, `registerHandler` and similar calls. [verified: factory-core/lib/map/keys.js:32-35] `registerHandler|addHandler`
- F6. It reads calls only as literal `.send`, `.invoke`, `.call` and similar, with no rule for `reply`, `onMessage`, `onConnect`, ports, storage or proxies. [verified: factory-core/lib/map/keys.js:58-61] `send|invoke|call|request|rpc`
- F7. Rabby has 1,018 `wallet.X()` call sites in 263 UI files (385 names); Rainbow has 48 `popupClient.a.b` sites in 18 files. [inferred: from the researcher's re-measurement of the two public clones]
- F8. 1,017 of Rabby's 1,018 proxy names are real members of the receiver; the one miss, `wallet.switchSceneAccount` (`src/ui/state/account.ts` line 260), has no such member and throws at runtime. All 48 of Rainbow's sites (31 of 32 procedures) are real. [inferred: from the same re-measurement]
- F9. v4's impact of Rabby's receiver file `controller/wallet.ts` returns 803 candidates, and the 7 `approveToken` callers rank 190 to 708; Rainbow's `wallet/sendTransaction.ts` caller ranks 49 of 77. [inferred: from the same re-measurement]
- F10. Other channels: Rabby has 25 persist-store names, 38 `storage.*` calls, 17 `sendMessage`, 12 `onMessage`, 5 port names, 1 BroadcastChannel pair and 11 provider wire names; Rainbow has 8 literal and 20 template-literal topics. [inferred: from the same re-measurement]

### How others model cross-process links

- F11. Chrome extensions have a finite set of transports: `sendMessage` with `onMessage`; `connect` with a `name` to tell connections apart, received in `onConnect`; JSON payloads; and `externally_connectable` for web pages. [docs: https://developer.chrome.com/docs/extensions/develop/concepts/messaging @ 2026-12-15]
- F12. Plasmo makes the file name the message name and generates static types for the handler names. [docs: https://docs.plasmo.com/framework/messaging @ 2026-12-15]
- F13. In WXT the entrypoint's name dictates its type, and the manifest is generated from the entry files. [docs: https://wxt.dev/guide/essentials/entrypoints @ 2026-12-15]
- F14. webext-bridge declares a `ProtocolMap` (message id to payload, `ProtocolWithReturn`) in a shim `.d.ts`. [docs: https://serversideup.net/open-source/webext-bridge/docs/guide/type-safe-protocols @ 2026-12-15]
- F15. MetaMask's messenger identifies actions and events by namespaced strings. [docs: https://socket.dev/npm/package/@metamask/messenger @ 2026-12-15]
- F16. Comlink is "an RPC implementation for `postMessage` and ES6 Proxies", and `wrap()` returns `Remote<T>`. [docs: https://raw.githubusercontent.com/GoogleChromeLabs/comlink/main/README.md @ 2026-12-15]
- F17. Rabby does the same by hand: a `Proxy` turns any key into `request({type:'controller', method:key})` cast `as WalletControllerType` (`src/ui/wallet/createWallet.ts` lines 135-147); that type is mapped over `keyof WalletController`, type-imported from the background (`src/ui/utils/WalletContext.tsx` lines 4 and 12-23); the background accepts ports named `popup|notification|tab|desktop` and calls `walletController[data.method]` (`src/background/index.ts` lines 355-405). [inferred: from the researcher's reading of RabbyHub/Rabby at c261e7a7]
- F18. Rainbow does the same with oRPC: `RouterClient<PopupRouter>` over a named port, received by the nested object `popupRouter` (`src/entries/popup/handlers/background.ts` lines 11-24; `src/entries/background/procedures/popup/index.ts` lines 46-59). [inferred: from the researcher's reading of rainbow-me/browser-extension at 62ea10cc]
- F19. In both proxies the contract type is the join key, and both sides already name it. [inferred: from F17,F18]
- F20. Rabby turns `eth_sendTransaction` into `ethSendTransaction`, and unknown `eth_*` names go to a catch-all `ethRpc` (`src/background/controller/provider/rpcFlow.ts` lines 104-117); 6 of 11 UI wire names join under the transform and 5 reach the fallback. [inferred: from the researcher's reading and measurement of the Rabby clone]
- F21. Rabby's entry chain takes several hops: the manifest names `sw.js`, which is `_raw/sw.js` running `importScripts('/background.js')` (lines 115-118), and webpack maps `background` to `src/background/index.ts` (`build/webpack.common.config.js` lines 54-63). [inferred: from the researcher's reading of the Rabby clone]
- F22. Electron IPC uses arbitrary bidirectional channels with `invoke` and `handle`. [docs: https://electronjs.org/docs/latest/tutorial/ipc @ 2026-12-15]
- F23. An AsyncAPI channel has `send` or `receive` operations, and an absent address is treated as unknown. [docs: https://www.asyncapi.com/docs/reference/specification/v3.0.0 @ 3.0.0]
- F24. React Native Turbo Native Modules use a typed `Native*` spec looked up by a string name. [docs: https://reactnative.dev/docs/turbo-native-modules-introduction @ 2026-12-15]
- F25. OpenTelemetry's service graph pairs client and server spans, counts the unpaired ones and adds virtual nodes for peers without instrumentation, so the unpaired side is reported, never dropped. [docs: https://pkg.go.dev/github.com/open-telemetry/opentelemetry-collector-contrib/connector/servicegraphconnector @ 2026-12-15]
- F26. The TypeScript checker (option D) is `typescript` 7.0.2, Apache-2.0, a 2.5 MB package plus a native binary, and covers JS/TS only. [inferred: from the researcher's `npm view typescript` output on 2026-12-15]
- F27. Cross-process links are joined best from a shared contract (type, protocol map or spec) checked against the receiver's dispatch, with literal names as the fallback and every unpaired end reported rather than dropped. [inferred: from F11,F14,F16,F17,F18,F19,F23,F25]

## What I could not verify

- U1. How bundler configs built in code resolve [unknown] Resolve by: measuring the share of literal `entry` objects on 10 public extensions.
- U2. Whether name-only binding over-links when several proxies share method names [unknown] Resolve by: a precision audit on the MetaMask extension.
- U3. Queues and HTTP between services in separate repositories [unknown] Resolve by: importing AsyncAPI and OpenAPI files as `contract:` on a public multi-service repository.
- U4. Whether the TypeScript 7 checker (option D) fits the time budget [unknown] Resolve by: timing `tsc --noEmit` on Grafana's frontend.
- U5. Firefox MV2 and Safari manifest differences [unknown] Resolve by: fixtures from Rabby's `firefox-mv2` manifest.

## Confidence

High for F1 to F6: the testers' reports and the v4 source in this repository. Medium-high for F11 to F16 and F22 to F25: official documentation. Medium for F7 to F10, F17 to F21 and F26: the researcher's reading and measurement of public clones, not yet reproduced by the independent testers. Medium for F27: a design conclusion.

## Recommendation

Build the cross-process pack `xproc` (option C now, option D as a later opt-in), on the shared pack interface from Wave 1, reporting undecidable names through the gap 2 coverage contract. This is a Wave 2 step in `docs/plans/factory-core-plan.md`.

### Options

| Option | Recall | Precision | Cost / risk |
|---|---|---|---|
| A. More regexes in `keys.js` | Rainbow literals only; 0 of Rabby's 1,018 sites | generic names (`message`, `request`) over-link | trivial; adds noise |
| B. Hand-declared protocols | whatever people write | high | goes stale; no gate |
| **C. Cross-process pack: contract first, conventions, pairing gate** | ceiling ≥ 99% on both proxies (F8) | anchored on member existence | moderate; zero dependencies |
| D. C plus the TypeScript checker | best | best | 2.5 MB package plus a native binary (F26); JS/TS only |
| E. Runtime tracing | real paths only | exact | needs a running browser; not deterministic |

### Design

- **Modules.** `lib/map/packs/xproc/` holds `entries.js`, `transports.js` (a data table, one row per API), `adapters.js`, `proxy.js`, `contract.js` and `join.js`. `build.js` calls the pack through `{detect, extract(parsed, ctx) → {nodes, edges, coverage}}`, modelled on Nx `createDependencies`. It writes into the one map.
- **Nodes.** `entry:<runtime>:<name>` (service worker, popup, content script, offscreen, worker, Electron main/renderer/preload); `channel:<transport>:<name>` (port, runtime/tab/window message, broadcast, storage, ipc, worker, queue; HTTP reuses `route:`); `member:<Contract>.<name>` with a line range; `contract:<file>`.
- **Edges.** `hosts`, `sends`/`receives`, `connects`/`accepts`, `writes-key`/`reads-key`, `proxies-to`, `implements`, each with a `confidence`: `contract`, `literal`, `constant`, `value-set`, `pattern` or `fallback`.
- **Steps.**
  1. **Entries.** Read the manifest's background, popup, content-script, offscreen and web-accessible entries. Resolve built file names through literal bundler `entry`/`input` objects, static copies, `importScripts`/`<script>`, and WXT/Plasmo conventions. A hop that cannot be resolved stays `unresolved`.
  2. **Adapters.** A first-party wrapper of a raw transport API is an adapter (Rabby's `PortMessage`, Rainbow's messengers). Its method call sites become channel sites. Its internal framing (`_type_: request`) is never a channel name, so nothing links through the name `message`.
  3. **Names**, first that works: a literal; a constant (reusing `constOf`); an enum member; a value set (a function returning 8 or fewer literals, such as `getUITypeName()` giving 4 port names); a template prefix (`` `accountsChanged:${host}` `` becomes `accountsChanged:*`); otherwise `unknown`. Receivers include `port.name === X`, `case X` or `msg.type === X` inside `onMessage`/`onConnect`, and `reply/handle(X)`. An unnamed `connect()` pairs with the receiver's fall-through branch.
  4. **Proxy joins.** Detect a `new Proxy` whose `get` trap forwards its key as `method` through an adapter. Find the contract from the cast type, resolved through aliases to `keyof C`, `typeof router` or `Remote<T>`. Check it against the receiver's dispatch `obj[data.method]`, where `obj` is an instance of `C`; agreement gives confidence `contract`. Index members once (depth-1 class members including the base class, or nested router keys). Bind `X.m(` when `X` is the proxy's export, a hook that returns it, or a parameter typed with the contract; binding by name alone needs `m` to be a member and gets lower confidence. Accept a name transform (snake to camel) only if the dispatcher applies it and at least 90% of wire names join; a catch-all handler gets `fallback` edges.
  5. **Contract.** A file imported by both a sender and a receiver of one channel is a `contract:` (a type import, port-name constants, a `ProtocolMap`, a `Native*` spec or an AsyncAPI file). A change to it impacts every participant, ranked by the members each one uses.
  6. **Two-way.** Impact walks `sends`/`receives` in both directions; `impact` accepts `file:line` and `member:` ids; with `--base`, changed lines map to members, so editing `approveToken` yields its 7 callers, not 803 files.
- **Ambiguity gate.** Each channel or member gets one state: `paired`; `sender-only` (a possible dead call, such as `switchSceneAccount`); `receiver-only`, marked `external` with a virtual `consumer:web-page` when an entry exposes it to pages; `unknown-name`; `ambiguous` (more than 25 receivers, or a generic name on the stop list), listed, not linked. Impact on a file whose runtime has `unknown-name` sites on the same transport prints "unknown: N dynamic messages on <transport> may reach here", never "no dependents". Coverage reports sites, the paired share and unknowns per transport.
- **Determinism and scale.** No dependencies, one linear pass over the already-parsed text, hash-map joins, member indexing only for contract classes, sorted output. Budget: at most +20% build time at 30k files.

### Proof gates

Development projects: Rabby `c261e7a7` and Rainbow `62ea10cc`. Held out: the MetaMask extension and Actual's `packages/desktop-electron`.

| Gate | Target |
|---|---|
| Rabby proxy sites joined to the correct member | ≥ 95% of 1,018; `switchSceneAccount` is `sender-only` |
| Impact of `member:WalletController.approveToken` | all 7 callers in the top 10 (today they rank 190 to 708) |
| Rabby provider names | 6 paired, 5 `fallback`, 0 unlinked |
| Rabby entries | 5/5 plus the `sw.js` chain |
| Rainbow | 48/48 oRPC sites; template topics paired; `eth_call`, `rainbow_ethereumChainEvent` and `rainbow_setDefaultProvider` are `unknown` (because of a dynamic `reply(topic)` in `createTransport.ts` line 35), never "dead" |
| Audited precision, 50 edges per project | ≥ 95% REAL |
| Held-out projects | ≥ 80% of hand-listed channels paired, 0 silent drops |
| Determinism and time | byte-identical runs; ≤ +20% build time on Grafana |
| History replay on commits touching both background and UI | top-10 recall +0.10 over v4 |

- **Planted faults** (6 of 6 detected, 0 "safe"): (1) rename `approveToken`, so its 7 callers become `sender-only`; (2) a `sendMessage` with no receiver; (3) a `case` with no sender; (4) a port name with no `onConnect` branch; (5) a misspelled storage key on the read side; (6) `send(topicVar)`, which gives `unknown-name` and a warning in the receiver's impact.

## Sources

- `factory-core/eval/reports/2026-12-15-benchmark-v4.md`
- `factory-core/lib/map/keys.js`
- `docs/research/factory-core-impact-map-gaps.md`
- RabbyHub/Rabby at c261e7a7: `src/ui/wallet/createWallet.ts`, `src/ui/utils/WalletContext.tsx`, `src/background/index.ts`, `src/background/controller/provider/rpcFlow.ts`, `_raw/sw.js`, `build/webpack.common.config.js`
- rainbow-me/browser-extension at 62ea10cc: `src/entries/popup/handlers/background.ts`, `src/entries/background/procedures/popup/index.ts`
- https://developer.chrome.com/docs/extensions/develop/concepts/messaging
- https://docs.plasmo.com/framework/messaging
- https://wxt.dev/guide/essentials/entrypoints
- https://serversideup.net/open-source/webext-bridge/docs/guide/type-safe-protocols
- https://socket.dev/npm/package/@metamask/messenger
- https://raw.githubusercontent.com/GoogleChromeLabs/comlink/main/README.md
- https://electronjs.org/docs/latest/tutorial/ipc
- https://www.asyncapi.com/docs/reference/specification/v3.0.0
- https://reactnative.dev/docs/turbo-native-modules-introduction
- https://pkg.go.dev/github.com/open-telemetry/opentelemetry-collector-contrib/connector/servicegraphconnector
