# Packs: adding links to the map without touching build.js

A pack teaches the map one framework, protocol or language: file-based routes,
an RPC client, extension messaging, a Go or Python scanner. Its output goes into
the ONE map (`factory/map/map.json`), next to what the core scanners found.

factory-core ships nine packs. Four route packs share one engine
(`routes-engine.js`: package detection, folder -> route pattern, exported verbs,
and linking a call behind the ambiguity gate): `nextjs`, `medusa`, `rpc-dotted`
and `openapi`. `analytics` turns product-analytics calls into events. `xproc/` links separately running parts (extension entries,
messages, ports, storage keys, proxied methods). `go/`, `python/` and
`solidity/` parse with tree-sitter through `tree-sitter.js` (the optional
add-on: without web-tree-sitter they never detect). Their rules are in the main
README; the contract example is in `test/packs.test.js`.

## Where a pack lives

`lib/map/packs/<id>.pack.js`, or `lib/map/packs/<id>/pack.js` for a pack with
helper files. Every such file is loaded by `index.js`; nothing else needs to
change. Shared helpers go in files with any other name (they are not loaded as
packs). Fixtures go in `eval/packs/<id>/`; tests in `test/`.

## The contract

```js
export default {
  id: 'nextjs',          // lowercase letters, digits, dashes; unique
  version: 1,            // bump when the output changes; part of the producer name
  detect(ctx) {          // -> evidence, or null when the pack does not apply
    const pkg = JSON.parse(ctx.read('package.json') || '{}');
    return pkg.dependencies?.next ? ['package.json:dependencies.next'] : null;
  },
  produce(ctx) {         // -> { nodes, edges, coverage, unresolved }, all optional
    return {
      nodes: { 'route:/api/orders': { kind: 'route', methods: ['GET'] } },
      edges: [{ from: 'app/api/orders/route.ts', to: 'route:/api/orders', type: 'defines',
                at: 'app/api/orders/route.ts:3', confidence: 0.9, method: 'GET' }],
      coverage: { 'app/api/orders/route.ts': { read: 'syntactic' } },
      unresolved: [{ from: 'app/lib/client.ts', kind: 'unresolved-call', at: 'app/lib/client.ts:40',
                     detail: 'base URL built at runtime' }],
    };
  },
};
```

**Evidence** is a string or a list of strings saying what proved the pack
applies (`package.json:dependencies.next`, `go.mod`). It is shown by
`factory packs` and stored in map.json. Return `null` when nothing proves it.

### `ctx`

| Field | What it is |
|---|---|
| `root` | Absolute path of the repository. |
| `files` | Every file in the map (not ignored), sorted, repo-relative. |
| `read(file)` | The file's text, or `null` when it is unread (secret, over 1 MB, binary, not UTF-8, proven vendored, minified). Same byte cap as the core scanners. Never read files yourself. |
| `code(file)` / `lineOf(file)` | For JS/TS files the core scanned: the text with comments blanked (line numbers kept), and an offset-to-line function. `null` otherwise. |
| `nodes` | A frozen snapshot of the core node table: every file node (`section`, `lang`, `read`, `reason`, `tags`) and every core route, env, table, event and key node. |
| `edges` | A frozen snapshot of the core links found before packs ran (route callers are linked after packs). |
| `isNode(id)` | Whether an id is in the core map. |
| `isTest(file)` | Whether the path is a test file. |
| `imports(file)` | For a JS/TS file the core scanned: its import table, local name -> `{ spec, imported }` (`imported` is `'default'`, `'*'` or the exported name; names from `import type` add `type: true`). `null` otherwise. Read it instead of parsing imports again. |
| `resolve(from, spec)` | The core import resolver: relative paths, workspace packages, `exports`/`imports`, tsconfig paths, aliases, platform variants. Returns files. Each answer is worked out once and shared with the core, so call it freely; don't cache it yourself. |
| `settings` | `factory/map/settings.json`. Read your own options from `settings.packs.<id>`. |
| `evidence` | In `produce` only: what `detect` returned. |

Every pack gets the same core view; packs never see each other's output. So the
order packs run in (always sorted by id) can't change the map. The view is
read-only: `resolve` answers and import entries are frozen (writing to one
throws, so the pack fails with `status: "error"`); never add to a table.

### Output rules

- **nodes**: id -> `{ kind, ... }`. Ids look like `<kind>:<name>` (`route:/x`,
  `rpc:trpc:post.byId`, `channel:port:popup`). Packs never add file nodes. A node
  that already exists keeps its fields; `methods` lists are merged. The same id
  with a different kind fails the pack.
- **edges**: `from`, `to`, `type`, `at` (`file:line`) and `confidence` (above 0,
  at most 1) are required. Both ends must be in the map or in the pack's nodes.
  The registry adds `producer: "pack:<id>@<version>"`; don't set it. Any other
  field (`method`, `basis`, `why`) is kept. Use the existing `route:<path>` ids
  for HTTP routes: core then links every `fetch('/x')` caller to routes your pack
  defines, for free. Suggested confidence: 1.0 through a contract, 0.9 a file
  convention plus an exact literal, 0.7 a suffix or name-only match.
- **coverage**: file -> `{ read, reason }`. `read` is `precise`, `syntactic`,
  `text-only` or `unread`; below `syntactic` needs a `reason` from the fixed list
  in `../coverage.js`. The strongest state wins (a Go pack that reads `.go` files
  sets them to `syntactic`); the node's `extractor` becomes your producer. One
  exception: a below-syntactic state with a reason replaces
  `no-extractor-for-language`, so a language pack can mark a file it could not
  parse `unread` with `extractor-error`.
- **impact**: a node of a kind the core does not know (`channel:`, `member:`)
  joins every file linked to it, in both directions, so a sender's impact
  lists its receivers and a receiver's its senders. Such a node can also be
  an impact target. `unresolved` entries on a target file are shown with the
  answer (e.g. "3 dynamic message name(s) may reach here").
- **unresolved**: `{ from, kind, at, detail? }` for every site the pack saw but
  could not link. `kind` is one of `dynamic-import`, `unresolved-import`,
  `unresolved-call`, `ambiguous-call`, `unknown-name`. Each one marks its file
  `partial`, so impact answers say "partial" instead of "nothing found". When a
  call fits too many targets (more than 3), report `ambiguous-call` instead of
  linking it.

### Failing safe

If `detect` or `produce` throws, or the output breaks a rule above, the pack's
whole output is dropped and the pack is reported with `status: "error"`.
`factory map check` then fails, and every `factory impact` answer is `partial`
with the pack listed. A pack that is detected but disabled in settings
(`"packs": { "disable": ["<id>"] }`) is reported as `disabled`, and answers are
`partial` too. `"packs": { "enable": [...] }` runs only the listed packs, and
runs a listed pack even when `detect` finds nothing.

### Determinism

Sort anything you emit from a Map or Set, use no timestamps or randomness, and
limit work by bytes or counts, never by time. The registry dedupes identical
links (same from, to, type, at, method), keeping the surer one.

## Checking a pack

```
factory packs           # each detected pack: status, evidence, counts
factory packs --json
factory map build       # map.json "packs" holds the same report
```

Test a pack by passing it straight to the builder:
`buildMap(root, { packs: [myPack] })` (see `test/packs.test.js`).
