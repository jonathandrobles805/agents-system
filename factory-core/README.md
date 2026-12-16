# factory-core

## What this is

This is Step 0 of the software factory: the one-time setup. It records how the platform is divided into sections, the rules for each section, and how every file connects to every other file. Steps 1–4 (intake, triage, impact, plan) don't read the codebase directly. They ask this foundation. Everything here is scripts and plain JSON files. No agent builds or guesses any of it.

It runs on Node 22 or newer and has no npm dependencies. Reading Go, Python and Solidity is an optional add-on (`npm install` in factory-core pulls its `optionalDependencies`; see "Language packs" below).

## Quick start

Run these inside the repository you want the factory to work on:

```
factory init                       # create factory/ with a first sections.json and one card per section
factory sections                   # check: every file belongs to exactly one section
factory cards                      # check: every card is complete and valid
factory map build                  # scan the code and write factory/map/map.json and coverage.json
factory impact src/api/index.js    # ask the map what a change to this file touches
factory map skips                  # every file the map did not scan, and why
factory packs                      # the framework packs detected, with their evidence
```

`factory check` runs the sections, cards and map checks together. Use it in CI.

### Command-line rules

- `factory`, `factory --help` and `factory -h` print the help and exit 0. `--help` works after any command too.
- Every command accepts `--repo <path>` (default: the current folder's repository). Other flags belong to one command: `init --force` or `init --check`, `impact --depth N --json --allow-partial`, `map check --base <ref>`, `map skips --reason R --json`, `packs --json`, `scope-check --base <ref>`, `check --base <ref>`. An unknown flag exits 1 and lists the valid ones.
- `--depth` must be a whole number of 1 or more.
- `impact` takes paths as you'd type them: `src/a.js`, `./src/a.js`, or an absolute path inside the repository.
- Exit codes: 0 = passed, 1 = a check failed, an error, or the command was used wrongly. `factory impact` also uses 3 = the answer is **partial** and 4 = the answer is **unknown** (see "How complete an answer is"); `--allow-partial` turns 3 and 4 into 0. Output is never cut short, even when piped (`factory impact x --json | jq`).

All config lives in a `factory/` folder in the target repo:

```
factory/
  sections.json        Part 1: the sections and their paths
  init-provenance.json Part 1: why init wrote each pattern (evidence, confirmed or proposed)
  cards/<id>.json      Part 2: one card per section
  map/map.json         Part 3: generated, never edited by hand
  map/coverage.json    Part 3: generated: how much code was read, and every ignored file
  map/cochange.json    Part 3: generated weekly from git history
  map/consumers.json   Part 3: apps outside this repo that use it
  map/declared.json    Part 3: links no script can see
  map/settings.json    Part 3: scanner settings, written reasons for unread code, packs (optional)
```

---

## Part 1: Sections

**What it is.** `factory/sections.json` names the sections of the platform and the path patterns each one owns.

**What problem it solves.** Every agent and every step uses the same names for the same parts of the code. "This change touches api and ui" means one exact thing.

**`factory init`** writes a first version for you. It proposes eight sections (ui, api, backend, data, security, platform, quality, knowledge) and never overwrites existing files unless you pass `--force`. Each folder is placed by the best evidence there is, from highest to lowest:

| Tier | Evidence | Written as |
|---|---|---|
| 0 | The existing `factory/sections.json`: a person's edits are kept on `--force` | confirmed |
| 1 | Declared architecture: Backstage `catalog-info.yaml` `spec.type` (`website` → ui, `service` → backend, `documentation` → knowledge, plus the TechDocs folder), Structurizr `!docs`/`!adrs`, dependency-cruiser (`.dependency-cruiser.json`) and ArchUnit layers named after a section | confirmed |
| 2 | Build manifests: npm/yarn/pnpm/lerna workspaces (and any `package.json` one folder down), Nx `project.json`, Cargo workspaces (`members`/`exclude`, path dependencies), `go.work`/`go.mod`, `pyproject.toml` (uv workspaces, PEP 621, Poetry), Maven `<modules>`, Gradle `include("...")`. A unit is placed by what it depends on: react/next/vue → ui, `@docusaurus/core`/vitepress/mkdocs → knowledge, express/fastify/nest/django/axum/gin → backend, prisma/typeorm/drizzle/sqlalchemy → data. Also fixed file kinds: tests, documentation, `docs/` folders, `.github/` and other tool folders, build files at the root | confirmed |
| 3 | CODEOWNERS (`.github/`, root or `docs/`; the last match wins): team names such as `@org/web-frontend` → ui, and a team whose other folders are 80% in one section | proposed |
| 4 | File kinds and imports: only documents and images → knowledge; most code files import react → ui; mostly `.tsx`/`.vue` files → ui; mostly `.sql` → data | proposed |
| 5 | Folder and package names (`components`, `routes`, `migrations`, `auth`, `scripts`, `*-server`, `eslint-*`, ...) | proposed |

- **A higher tier wins**, and every disagreement goes on the review list (e.g. a Backstage `website` in a folder named `server` goes to ui, and the conflict is listed).
- **A unit takes in everything inside it**, so a renamed package keeps its section and folders inside it are never left loose. Inside a section, only clear switches happen: `migrations` becomes data and `auth` security inside server code, `routes` becomes api inside a backend, `tests`/`e2e` quality anywhere; `api/` or `auth/` inside a UI stays UI.
- **Documentation goes to knowledge at any depth** (`*.md`, `*.mdx`, `*.rst`, `README`, `LICENSE`, `CHANGELOG`, ... and `.gitattributes` `linguist-documentation`), and every code section excludes it. The listed exceptions: prompts under `.claude/`, `.cursor/`, `.codex/`, `.agents/` and `factory/` stay platform, and a UI unit whose routes are `.mdx` pages keeps its `.mdx` files.
- **No evidence, no guess.** A folder with no evidence is left unplaced and listed as "needs a section". Files a reader cannot parse are listed as unread with the reason, never guessed: a Gradle settings file that builds its project list with code, a JavaScript dependency-cruiser config, a `!` or `[ ]` line in CODEOWNERS, YAML or TOML outside the small subset the readers support (no anchors, aliases or tags, for example).
- **Why each pattern was written** is in `factory/init-provenance.json`: `{pattern, section, status: confirmed|proposed|unplaced, tier, evidence: [{file, line, note}], files}`, plus conflicts, exceptions, unread files and patterns a person removed. `sections.json` keeps its format.
- **The review list** at the end of the output has at most 20 lines, largest first; more items roll up into their parent folders. `factory sections` warns while `proposed` entries remain. Accept one by setting its `status` to `"confirmed"` in the provenance file, or move the pattern.
- **Re-running keeps your edits.** `factory init --force` keeps every pattern a person added or moved, every proposal they accepted, and does not re-add one they removed. `factory init --check` writes nothing, prints what would change and exits 1 if anything would (use it in CI).
- **Ignored by default:** dependencies, caches and lock files (`node_modules`, `coverage`, `.next`, `.cache`, `.yarn`, `*.min.js`, `*.bundle.js`, `*.snap`, lock files). In a git repository, folder names such as `dist`, `build`, `out`, `vendor` and `__generated__` are **not** ignored: untracked build output is already left out by `.gitignore`, and a folder name is no proof that code isn't the team's own (a seller app in `packages/vendor`, build tooling in `pkg/build`). The map decides on evidence instead (see "Which files are scanned"). Outside git they are still ignored. Ignored files are listed in `factory/map/coverage.json`, never silently dropped.
- **Never two sections for one file.** The output is the same on every run and in any file order.

On the three projects used in acceptance testing, what was left for a person to assign (re-measured with the evidence ladder; these projects were also used while developing the tool, so expect more manual work on a project it hasn't seen):

| Project | Left to assign |
|---|---|
| RealWorld API (67 files) | 1 file (`src/main.ts`) |
| ProShop (92 files) | 1 folder (`uploads/`) |
| Actual monorepo (4,832 files) | 2 folders (`data/`, `packages/cli/`) |

### One level now

```json
{
  "version": 1,
  "ignore": ["dist/**", "coverage/**"],
  "risk_tags": ["auth", "payments", "migrations", "secrets", "pii", "infra"],
  "aliases": { "@/": "src/" },
  "sections": {
    "ui":  { "description": "Screens and components", "paths": ["src/ui/**", "!**/*.test.*"] },
    "api": { "description": "HTTP endpoints",         "paths": ["src/api/**", "!**/*.test.*"] },
    "quality": { "paths": ["**/*.test.*", "tests/**"] }
  }
}
```

| Field | Meaning |
|---|---|
| `version` | Always `1`. |
| `ignore` | Path patterns the factory never looks at. |
| `risk_tags` | The only risk words cards may use. Defaults to the list above. |
| `aliases` | Import shortcuts, so `@/lib/x` resolves to `src/lib/x`. |
| `sections` | Section id → `{ "description", "paths", "children" }`. **The entries here are your first level.** `children` is optional; leave it out to stay at one level. |

The first four fields are settings for the whole file. Only the entries under `sections` are levels.

**Path patterns.** `**` matches any number of folders, `*` matches within one folder name, `?` matches one character. A pattern starting with `!` excludes. In the example, test files sit next to the code but belong to `quality`, not `ui`.

### Adding a level later

Any section can get `children` with the same shape. Nothing else has to change.

Before:

```json
"ui": { "paths": ["src/ui/**"] }
```

After:

```json
"ui": {
  "paths": ["src/ui/**"],
  "children": {
    "forms":      { "paths": ["src/ui/forms/**"] },
    "components": { "paths": ["src/ui/components/**"] }
  }
}
```

**More than two levels.** A child can have its own `children`, to any depth. Each level is written the same way:

```json
"ui": {
  "paths": ["src/ui/**"],
  "children": {
    "forms": {
      "paths": ["src/ui/forms/**"],
      "children": {
        "validation": { "paths": ["src/ui/forms/validation/**"] }
      }
    }
  }
}
```

With this, `src/ui/App.jsx` belongs to `ui`, `src/ui/forms/Login.jsx` to `ui.forms`, and `src/ui/forms/validation/rules.js` to `ui.forms.validation`. Add a level only where a part needs its own rules, card or reviewer.

Rules once levels exist:
- **The deepest match wins.** `src/ui/forms/Login.jsx` belongs to `ui.forms`. A file under `src/ui/` that matches no child stays in `ui`.
- **Sub-section ids are written with a dot:** `ui.forms`.
- **A child must stay inside its parent.** A file matching a child but not its parent is an error.
- **An agent allowed to write `ui` may also write `ui.forms`** (see Part 7).
- **Sub-section cards are optional and inherit** from the parent card (see Part 2).

### How it's checked

`factory sections` fails when any file:
- belongs to no section
- matches two sibling sections
- matches a child but not its parent

It warns when a pattern matches no file (a dead pattern) or a section has no paths yet. On success it prints how many files each section owns.

---

## Part 2: Cards

**What it is.** One JSON file per section, `factory/cards/<section id>.json`. It is the section's ID card: who owns it, what it promises, and what must not break.

**What problem it solves.** An agent working on a section never has to work out the rules from scratch. And risk tags let scripts spot dangerous files without asking an LLM.

```json
{
  "section": "api",
  "owner_agent": "api-agent",
  "purpose": "HTTP endpoints of the platform",
  "skills": ["api-conventions"],
  "verify": ["npm test -- src/api"],
  "contracts": [{ "id": "history-api", "files": ["src/api/history.js"], "description": "GET /api/history" }],
  "consumes": ["backend", "data"],
  "co_change": [{ "when": ["src/api/**"], "also_update": ["docs/api.md"], "why": "API docs list every endpoint" }],
  "invariants": ["Error responses keep the shape { error, code }"],
  "risk": [{ "paths": ["src/api/auth/**"], "tags": ["auth"] }]
}
```

| Field | Required | Meaning |
|---|---|---|
| `section` | yes | The section id. Must match the file name. |
| `owner_agent` | yes | The specialist agent for this section. Expected at `.claude/agents/<name>.md`. |
| `purpose` | yes | One line: what this section is for. |
| `skills` | yes | Skills this section's work loads. Expected at `.claude/skills/<name>/SKILL.md`. May be empty. |
| `verify` | yes | At least one command that proves the section works. |
| `contracts` | no | What this section promises to others: `{ id, files, description }`. |
| `consumes` | no | Sections this one depends on. Must be real section ids. |
| `co_change` | no | "If this changes, also update that": `{ when, also_update, why }`, both as path patterns. |
| `invariants` | no | Rules that must always hold. |
| `risk` | no | `{ paths, tags }`. Tags must come from `risk_tags` in sections.json. |

**Sub-section cards.** A top-level section must have a card. A sub-section may have its own (`factory/cards/ui.forms.json`). Any field it leaves out comes from the parent's card. The one exception is `risk`: risk rules from every card up the chain always add together. Adding a level can never quietly drop a risk tag.

### How it's checked

`factory cards` fails on:
- a missing card for a top-level section
- a card for a section that doesn't exist
- a missing required field, a wrong type, or an unknown field
- a missing `section`, or one that doesn't match the file name (every card file, sub-section cards included, must say which section it is)
- a blank `owner_agent` or `purpose`, or a blank entry in `verify`, `skills`, `invariants` or `consumes`
- an empty `verify`
- `consumes` naming a non-existent section
- a risk tag that isn't in `risk_tags`

It warns when a pattern in `contracts`, `co_change` or `risk` matches no file, or when an owner agent or skill file doesn't exist yet.

---

## Part 3: The system map

**What it is.** `factory map build` scans the code with scripts and writes `factory/map/map.json`. The map lists every file with its section, everything files connect through, and every link with the file and line it came from.

**What problem it solves.** Step 3 can answer "what does this change touch?" in seconds, without an agent reading the codebase. Because scripts build it, it doesn't drift or invent links.

### What the scanners find

| Scanner | What it reads | Link it records |
|---|---|---|
| Imports | `import … from`, `export … from`, `require()`, `import()` with a fixed path. Resolved like Node and TypeScript do: relative paths, workspace packages by name (using each `package.json`'s `exports`), `#subpath` imports (the package's `imports` map), TypeScript `paths` from any `tsconfig*.json`, and `aliases`. One import can link several files: every platform variant (`store.ts`, `store.web.ts`, `store.electron.ts`) and every build condition. | file `imports` file |
| Mocks | `__mocks__/name.ts` next to `name.ts` | mock `mocks` real file |
| Routes | `router.get('/x')`, `app.post(...)`, every method of `.route('/x').get(...).post(...)`. Only on a real router: created with `express()`, `Router()`, Hono, Koa and similar, or named like `app`, `router`, `*Router` (never `map.get`, `cache.get`, an `axios.create` client). Prefixes from `.use('/api', router)` on any router, followed across files and through `import * as X`, default, named and `require` imports. Routes and mounts inside test files (mock servers) are ignored. `app.get('*')` becomes `route:/*`, which no caller is ever linked to. | file `defines` route:/api/x |
| Route callers | A URL string with at least one literal segment (`/${x}` alone gives nothing). Template heads and `X + '/path'` are resolved through string constants in the same or imported files (up to 3 hops). A `:param` in the URL only fills a `:param` in the route, and only the most specific route is linked. When the base can't be resolved, the URL's ending is matched instead, and dropped if it fits more than 3 routes; a base named after a route (`BILLING_SERVER`) picks the `/billing/...` route. URLs to other hosts are ignored; localhost is kept. Mount and route-definition strings never count as calls. | file `calls` route:/api/x/:param |
| Env vars | `process.env.X`, `process.env['X']`, `import.meta.env.X`, and destructuring (`const { A, B: b } = process.env`); names in `.env.example` / `.env.sample` / `.env.template` | file `reads` / `declares` env:X |
| Tables | Prisma `model` blocks (linked at the model's own line); `prisma.user.findMany(...)`; table names in SQL statements and `.sql` files. SQL comments and quoted values are ignored, as are SQL keywords and built-in table functions (`json_each`, `sqlite_master`). | file `declares` / `uses-table` table:user |
| Events | `.emit/.publish/.dispatch/...('topic')` and `.on/.subscribe/.consume/...('topic')`; common DOM, Node.js and browser-automation names ignored | file `emits` / `listens` event:topic |
| Text-named calls | Handlers registered by name (`app.method('x')`, `ipcMain.handle('x')`, `handlers['x'] =`, keys of objects named like `*handlers`/`*modals`/`*registry`/`*flags`, `case 'x':` in switches with 8+ name cases) and calls by name (`send('x')`, `invoke('x')`, `pushModal({ name: 'x' })`, `useFeatureFlag('x')`). A call links only to a handler of the same kind (`call`, `modal`, `flag`) and name. | file `defines` / `calls` key:call:x |

Comments are ignored, so commented-out code never creates a link. Real `.env` files are never opened.

### How well each file was read

Every file the map covers gets one **read state** on its node, so a file the map could not read never looks like a file with no links:

| State | Meaning |
|---|---|
| `precise` | A compiler-grade index covered it (reserved for an imported index; none ships yet). |
| `syntactic` | A scanner ran on it: the core scanners above (`"extractor": "core"`) or a pack (`"extractor": "pack:<id>@<v>"`). |
| `text-only` | No scanner reads it, but it is valid text, so it can be searched. Shell, Ruby, Java... files today, and Go, Python and Solidity without the add-on. |
| `unread` | Nothing read it. |

Below `syntactic`, the node has a `reason` from a fixed list: `no-extractor-for-language` (with `lang`), `too-large` (over 1 MB), `binary` (a NUL byte in the first 8 KB), `unreadable`, `invalid-utf8`, `extractor-error` (a scanner threw on it), `ignored-by-pattern`, `vendored-proven`, `minified`, `compiled`, `disabled-by-attribute`, `secret-never-read` (real `.env` files and keys are never opened), `not-a-regular-file`.

A `syntactic` file can also be **partial**: `"partial": [...]` names what could not be followed, and each site is listed in map.json's `unresolved` with its line: `dynamic-import` (`import(x)`, `require(x)` with a computed path), `unresolved-import` (a relative import that names no file), and for packs `unresolved-call`, `ambiguous-call`, `unknown-name`.

Only code counts toward completeness. Docs, data, styles and assets (`.md`, `.json`, `.yaml`, `.css`, `.html`, images, ...) are a closed list; a file with an unknown extension counts as code, so a new language shows up as unread instead of looking safe.

`factory map build` also writes `factory/map/coverage.json`: counts per state for every section and language, counts per reason, the unread code per section (the CI baseline, below) and every ignored file under the pattern that ignored it. Like map.json it is sorted and has no timestamp.

### Which files are scanned

Skipping is decided from evidence, never from a folder name alone (`lib/map/classify.js`). The first rule that decides wins:

1. **What you wrote.** `ignore` in sections.json. `.gitattributes`: `factory-scan` forces a scan, `-factory-scan` skips (`disabled-by-attribute`); `linguist-vendored` skips (`vendored-proven`) and `-linguist-vendored` or `linguist-vendored=false` turns every vendoring guess off; `linguist-generated` tags the file generated, `=false` turns the marker check off. These are GitHub Linguist's attributes, so GitHub's diffs and the map agree.
2. **First-party proof.** A file inside a declared workspace member (`package.json` workspaces, `pnpm-workspace.yaml`, `lerna.json`, `go.work`, Cargo `[workspace]`) is never treated as vendored.
3. **Proven vendoring: skipped.** `vendor/modules.txt` beside `go.mod`, composer's `vendor/autoload.php` or `vendor/composer/installed.json`, `vendor/<domain>.<tld>/...`, `bower_components/`, `.yarn/releases|plugins|sdks/`.
4. **Generated code: scanned and tagged** `"tags": ["generated"]`, not skipped, because generated code holds real links. Found by a `Code generated ... DO NOT EDIT.` line or `@generated` in the first 40 lines. `testdata/`, `__fixtures__/` and `fixtures/` are scanned and tagged `fixture`.
5. **Compiled output: skipped.** `*.min.*`, `*.bundle.*`, one very long line, an average line over 110 characters (JS/CSS over 4 KB), or a trailing `sourceMappingURL` comment.
6. **A folder name alone** (`vendor`, `third_party`, `dist`, `build`, `out`) with no proof: **scanned** and tagged `suspect-vendored`.

Every decision is stored on the node as `evidence: [{ rule, detail }]`. `factory map skips` lists every unread or ignored file grouped by reason, with its evidence, then every suspect file with a paste-ready `.gitattributes` line (`src/vendor/** linguist-vendored`). `--reason minified` shows one reason; `--json` gives everything.

### Packs: frameworks and languages

A pack adds what one framework or language needs (file-based routes, an RPC client, a Go scanner) to the same map, without touching the core scanners. factory-core ships eight packs: three language packs (an optional add-on), four route packs and `xproc` (all below); the contract for writing one is in `lib/map/packs/README.md`. Each pack proves it applies (`detect` returns evidence such as `package.json:dependencies.next`), then returns nodes, links, read states and unresolved sites. Packs run in a fixed order and each sees the same core map, so the result never depends on pack order. Routes a pack defines are linked to callers by the core URL matcher.

**Route packs** (shipped). Each finds its framework through the nearest `package.json` that depends on it:

| Pack | Routes | Callers |
|---|---|---|
| `nextjs` (`next`) | `app/**/page.*` (GET) and `app/**/route.*` (its exported `GET`/`POST`/...), `pages/**` (`pages/api/**` as ALL), also under `src/`. `(group)` and `@slot` folders leave the URL; `_private` and `(.)intercepted` folders are no route; `[x]` and `[...x]` become `:param`; `[[...x]]` gives both `/x` and `/x/:param`. A `basePath` in `next.config` is reported, not applied. | core URL matcher |
| `medusa` (`@medusajs/framework`, `@medusajs/medusa`) | `src/api/**/route.ts` (or `src/<block>/api/**` registry blocks) with its exported verbs; `[id]` becomes `:param`. | `sdk.client.fetch("/admin/...")`, with or without the leading `/` |
| `rpc-dotted` (a `router.post("documents.list")` or `router.register("a.b", [...])` in the code) | the dotted name under the prefix of the `mount("/api", x)` / `.use("/api", x)` that covers its folder | `client.post("/documents.list")`, matched by the RPC name |
| `openapi` (an `openapi.json`/`.yaml` or swagger file) | each operation is a `contract:openapi:<file>#<METHOD> <path>` node; the spec `calls` the route at `servers[0]` + path, so changing the handler lists the spec | `client.GET("/orders/{id}")` when `openapi-fetch` is a dependency (confidence 1) |

A call that fits more than 3 routes gets no link, only an `ambiguous-call` with the candidate count ("could reach 21 routes (/*.create): unknown, check"). A call that fits none is an `unresolved-call` "dangling: no route for ...". A computed path on a known client, a route file with no exported verb, an RPC name built at runtime, a router no mount covers and a spec outside the YAML subset are reported too. All of these make the file `partial` and show under "Unresolved callers" in `factory impact`.

`factory packs` lists each detected pack, its status (`ran`, `disabled`, `error`), its evidence and how many nodes, links, read states and unresolved sites it added. `"packs": { "disable": ["id"] }` or `"enable": [...]` in settings.json overrides detection. A pack that throws or returns invalid output adds nothing, fails `factory map check`, and makes every impact answer `partial`.

#### The `xproc` pack: links between separately running parts

Detected by a browser-extension `manifest*.json` (with `manifest_version`) or an `electron` dependency. Parts that run separately (background, popup, content scripts, offscreen pages, Electron processes, workers) never import each other; this pack finds where they meet and joins both sides:

| Node | What it is | Links |
|---|---|---|
| `entry:<runtime>:<built file>` | A manifest entry (background `service_worker`/`scripts`/`page`, `action`/`browser_action` popup, `options`, content scripts, `web_accessible_resources`) or `offscreen.createDocument({ url })`, traced to source through webpack `entry` / vite `input`, HtmlWebpackPlugin `chunks`, CopyPlugin `from` folders, html `<script src>` and `importScripts()` | manifest `declares` entry, source `runs-in` entry |
| `channel:<transport>:<name>` | A message name: `message` (`runtime/tabs.sendMessage` ↔ `onMessage`, checked as `msg.type === 'x'`, `case 'x'`, `startsWith('x')`), `port` (`connect({ name })` ↔ `port.name ===` in `onConnect`), `window` / `worker` (`postMessage` ↔ `addEventListener('message')`, `onmessage`), `ipc` (Electron), `storage` (`storage.*.set/remove` ↔ `get`, `onChanged`). Object messages are named per field: `type=getReady`. | `sends`/`receives`, `connects`/`accepts`, `writes-key`/`reads-key` |
| `member:<Contract>.<path>` | A method reached through a proxy: `new Proxy(..., { get(_, key) { ... method: key ... } }) as T` where `T` maps over `keyof C`, or a client typed `RouterClient<typeof router>` / `Remote<T>` | definer `defines`, caller `calls` (`basis`: `contract`, or `name` for an untyped `wallet.x()` that names a real member) |
| `contract:<file>` | The class or router behind a proxy (`confirmed` when the receiver dispatches through it, `controller[data.method]` or `new RPCHandler(router)`), or a constants file both sides of a channel take the name from | `declares`, `proxies-to`, `dispatches`, `uses-contract` |

- **Names**: a literal, a constant or enum member (also imported), a key of a constant object, a function returning at most 8 literals, or a template with a fixed head (`` `accountsChanged:${host}` `` → `accountsChanged:*`, which also meets literal names with that head). Anything else is `unknown-name` in `unresolved`, never dropped.
- **Every channel and member has a `state`**: `paired`, `sender-only` (possibly dead: `wallet.switchSceneAccount()` with no such method), `receiver-only`, `unknown` (no other side found, but a dynamic name on the same transport could be it) or `ambiguous` (a generic name such as `message`, or more than 25 receivers: listed in `unresolved` as `ambiguous-call`, not linked).
- **Wrappers are looked through**: a first-party messenger whose raw calls take the name from a parameter (`send(topic) { chrome.runtime.sendMessage({ topic }) }`) is found, and its callers (`messenger.send('ping')`, `m.reply('ping', ...)`) become the sites. The wrapper's own framing is never a channel name.
- **Impact goes both ways**: a sender's impact lists the receivers and a receiver's lists the senders. `factory impact member:WalletController.approveToken` lists only the callers of that method. A receiver on a transport with dynamic names gets `N dynamic <transport> name(s) may reach here` under "Unresolved callers", so its answer is `partial`.

#### Language packs (optional add-on)

`go`, `python` and `solidity` parse files with [tree-sitter](https://tree-sitter.github.io/) (WASM, through `web-tree-sitter`). The parser and grammars are `optionalDependencies` (all MIT): web-tree-sitter 0.27.3, tree-sitter-go 0.25.0, tree-sitter-python 0.25.0, tree-sitter-solidity 1.2.13. Without them nothing changes: those files stay `text-only` and impact answers about them are `unknown`.

| Pack | Links | Resolved like |
|---|---|---|
| `go` | an import links the files of the package that define the names used (`pkg.Name`; blank and dot imports link the whole package); files of one package link to siblings that define the package-level names they use (`"basis": "same-package"`, confidence 0.8) | the go command: longest module path among the file's module, `go.work` `use` and local `replace`; a nested module is not part of the outer one; `vendor/` when `vendor/modules.txt` proves it |
| `python` | each `import` / `from ... import` to the module or package file | the import system: roots are the repo root, folders with `pyproject.toml`/`setup.py`/`setup.cfg`, their `src/`, and the parent of each top-level package; every portion of a namespace package; leading dots relative |
| `solidity` | each `import`, plus `is Base` to the file defining Base through the imports (`"basis": "inherits"`) | solc with Foundry/Hardhat files: relative paths, the closest `remappings.txt` or `foundry.toml` `remappings` (longest prefix), then the project folder, `lib/` and `node_modules/` |

A file that does not parse is `unread` with `extractor-error`, so impact says `unknown` for it. A first-party import that names nothing is listed as `unresolved-import`; standard-library and third-party imports are outside the repository and are not listed. Large file sets are parsed in worker threads; the map does not depend on how many.

### Links no script can see

- **`factory/map/consumers.json`**: apps outside this repo.
  ```json
  [{ "name": "mobile-app", "owner": "mobile team", "uses": ["route:/api/history"] }]
  ```
- **`factory/map/declared.json`**: links a person or reviewer found.
  ```json
  [{ "from": "src/ui/report.js", "to": "src/api/export.js", "why": "builds the export URL at runtime" }]
  ```
  It reads as "`from` depends on `to`". When a reviewer finds a missed file, the fix is to add a line here, so the same miss can't happen twice.

Optional `factory/map/settings.json`:
- `platform_variants`: the words that mark a build variant (`store.web.ts`, `index.native.tsx`). Default: web, browser, electron, renderer, node, server, client, worker, native, ios, android, mobile, desktop, api, dom, edge, deno, bun. Other names such as `auth.service.ts` are separate files, never variants.
- `ignored_events`: replaces the default list of event names to skip
- `cochange`: tunes the history scan
- `coverage.allow`: written reasons for code that may stay unread, e.g. `[{ "paths": ["scripts/**/*.sh"], "reason": "deploy scripts, reviewed by platform" }]`. Every entry needs both.
- `packs`: `{ "enable": [...], "disable": [...] }`

### map.json format

```json
{
  "version": 2,
  "nodes": {
    "src/api/history.js": { "kind": "file", "section": "api", "lang": "javascript", "read": "syntactic", "extractor": "core" },
    "pkg/api/api.go":     { "kind": "file", "section": "backend", "lang": "go", "read": "text-only", "reason": "no-extractor-for-language" },
    "src/ui/lazy.js":     { "kind": "file", "section": "ui", "lang": "javascript", "read": "syntactic", "extractor": "core", "partial": ["dynamic-import"] },
    "route:/api/history": { "kind": "route", "methods": ["GET"] },
    "env:DATABASE_URL":   { "kind": "env" }
  },
  "edges": [
    { "from": "src/api/history.js", "to": "route:/api/history", "type": "defines", "at": "src/api/history.js:12", "method": "GET", "producer": "core", "confidence": 1 },
    { "from": "src/ui/history.js",  "to": "route:/api/history", "type": "calls",   "at": "src/ui/history.js:8", "producer": "core", "confidence": 0.9 }
  ],
  "unresolved": [
    { "from": "src/ui/lazy.js", "kind": "dynamic-import", "at": "src/ui/lazy.js:3", "producer": "core" }
  ],
  "packs": []
}
```

**Barrel files.** A named import is linked to the file that **defines** the name, following `export * from`, `export { x } from`, `export * as ns from` and `import { x } …; export { x }` the way JavaScript does (ECMA-262 `ResolveExport`): `default` never comes through `export *`, and a cycle ends the search. `import * as ns` counts the `ns.x` it reads; a namespace used any other way, `import 'x'`, `import()` and a bare `require()` link to the whole module. Each named link carries `res`:

| `res` | Meaning |
|---|---|
| `exact` | The name was followed to its definition. Through a barrel the link also has `names` and `via` (the barrels passed, in order). |
| `namespace` | The name is an `export * as ns`: the link goes to that module. |
| `ambiguous` | Two `export *` give the name from different files: both are linked. |
| `syntactic-fallback` | The name could not be followed (`reason`: `name-not-found`, `default-not-exported`, `outside-the-repo`, `star-export-outside-the-repo`, `star-export-not-read`, `chain-too-deep` past 32 hops, `too-many-star-exports` past 5,000 per name). The link goes to the barrel itself, never dropped. |

The link to the barrel the names passed through stays, marked `"weak": true`.

Node kinds: `file`, `route`, `env`, `table`, `event`, `key`, `consumer`, plus any kind a pack adds (`entry`, `channel`, `member`, `contract` from xproc). Every link carries its `producer` (`core`, `pack:<id>@<v>`, `declared`, `consumers`) and a `confidence` from 0 to 1: 1 for resolved imports, definitions, env reads and links people wrote; 0.9 for an exact route call, a table use or a named handler; 0.8 for events and calls by name; 0.7 for a route call matched by its ending only.

### Same code, same map

The output has no timestamp and is sorted, so the same code always gives exactly the same file. Every limit is in bytes, never in time. `factory map check` rebuilds the map in memory and fails when:

- the committed `map.json` or `coverage.json` differs, so the map can't go stale;
- a declared link points at something that no longer exists;
- **a code file in a section is unread or text-only with no reason**: no evidence (`vendored-proven`, `minified`, `compiled`, `ignored-by-pattern`, `disabled-by-attribute`, `secret-never-read`) and no `coverage.allow` entry. The message names the section, the reasons and languages with counts, and the files. `extractor-error` always needs a written reason;
- **unread code rose**: a section has more unread code (not covered by `coverage.allow`) than the baseline. The baseline is the committed `coverage.json`, or with `--base <ref>` the one on that branch, so rebuilding and committing in the same pull request does not hide a rise. CI runs `factory check --base origin/<base branch>`;
- a pack failed, or a `coverage.allow` entry has no paths or no reason.

### History: files that change together

`factory map cochange` reads git history and writes `factory/map/cochange.json`. It lists pairs of files that keep changing in the same commits even when no import links them. By default it requires at least 3 times together, in at least half the commits touching the rarer file, ignoring commits of more than 30 files. It depends on history rather than code, so it runs weekly, not on every pull request.

- Run `factory map build` first: only files in the map are counted.
- A file's total counts every commit that touched it, including commits that changed only that file. So a pair changed together 4 times out of 14 is reported at 29% and dropped, not at 100%. Pairs themselves only come from commits of at most 30 files.
- Outside a git repository it fails with a clear message instead of writing an empty file.

### Asking the map

> **Experimental: the order of the ranked candidates.** The links in the map are verified (an independent tester found 90 of 90 sampled links real). The *ranking* is not yet reliable. Measured by an independent tester on real commit history, as the share of files a change really touched that appear in the list:
>
> | Project | Full list | Top 10 | Top 20 | Same-folder baseline |
> |---|---|---|---|---|
> | Actual (held-out commits) | 61% (349 files) | 16% | 21% | about equal to top 20 |
> | Outline (never seen during development) | 59% (538 files) | 14% | 18% | about equal to top 20 |
>
> Use the full list as a checklist of what to look at, not the order as a decision. A learned ranker is planned.

```
factory impact src/api/history.js
factory impact route:/api/history env:DATABASE_URL --depth 3
factory impact table:user --json
```

Targets can be files or ids (`route:`, `env:`, `table:`, `event:`, `key:`, and pack ids such as `channel:` or `member:`). `--depth` (default 2) limits how far it follows chains. `--json` gives machine-readable output for Step 3.

Output shape:

```
Impact of: src/api/history.js  (depth 2)
Coverage: complete (every code file in scope was read).
Sections involved: api, quality, ui
Risk tags: none

Depends on (forward):
  src/services/history.js  [imports]  src/api/history.js:2

Depended on by (reverse), grouped by section:
  quality
    direct    tests/history.test.js  (calls route:/api/history, tests/history.test.js:5)
  ui
    direct    src/ui/history.js  (calls route:/api/history, src/ui/history.js:8)
    indirect  src/ui/widget.js  (imports, src/ui/widget.js:1, via src/ui/history.js)

Outside consumers (cannot be changed in this repo):
  consumer:mobile-app  (calls route:/api/history)

Card rules ("if this changes, also update"):
  docs/api.md  (because src/api/history.js changed: API docs list every endpoint)

Usually changed together (git history):
  src/ui/history.js  (5 times, 83%)

Ranked candidates (score 0-1, highest first):
  1.00  src/ui/history.js  (calls route:/api/history (src/ui/history.js:8))
  0.90  docs/api.md  (card rule: src/api/history.js - API docs list every endpoint)
  0.60  src/services/history.js  (imported by src/api/history.js (src/api/history.js:2))
  0.50  src/ui/widget.js  (imports (src/ui/widget.js:1))
```

### How complete an answer is

A blind spot must never look like "no dependents". Every answer carries a `status`:

| Status | When | `factory impact` exits |
|---|---|---|
| `complete` | Every target was read (`precise` or `syntactic`), and no code file in scope is unread, text-only or partial without a reason. | 0 |
| `partial` | A target is partial, or code in scope wasn't fully read, or a pack failed or is disabled. The lists are a lower bound. | 3 |
| `unknown` | A target itself was not read (a Go file, an ignored file, a minified file). | 4 |

An error (a target that does not exist, a missing map) exits 1. `--allow-partial` turns 3 and 4 into 0 for interactive use. A caller such as Step 3 should treat anything but `"status": "complete"`, including a missing status, as "widen the plan or send the unknown list to review".

The **scope** is the sections involved, the sections whose cards consume them, and each target's own package folder (`package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`). Code with a reason (evidence or `coverage.allow`) does not lower the status; it is only counted in `coverage.explained`.

In `--json`, `coverage` gives the scope and counts per read state, and `unknown` gives:
- `targets`: targets that were not read, with the reason;
- `files`: every code file in scope that the map can't see into, with section, state and reason (or partial flags);
- `by_reason`: counts;
- `unresolved_callers`: dynamic imports and other unresolved sites in scope, with their line;
- `mentions`: a text search (`git grep`, word match) of those files for the target's name, route path, env var or table. **Search hits, not links**: they are never merged into `candidates`;
- `pack_errors`, `packs_disabled`.

The text output adds a banner under the first line (`UNKNOWN: pkg/api/api.go was not read (no-extractor-for-language: go). ...` or `COVERAGE: PARTIAL. 12 code file(s) in scope not fully read (...). Lists below are a lower bound.`), never prints a bare "nothing found" (it says `nothing found among read files (N unknown, see below)`), and ends with the unknown files grouped by section, reason and folder, the unresolved callers and the text mentions.

These are **candidates**, each with the reason and the line behind it. Deciding which ones must really change is Step 3's job.

**Ranked candidates** put everything above into one list, highest score first. In `--json` it is the `candidates` array: `{ file, score, why[] }`. How scores are given:

| Reason | Score |
|---|---|
| Imports the changed file, calls its route or handler, listens to its event, uses its table | 1.0 (0.9 for mocks, declared links, card rules) |
| A file the changed **test** file tests (the start was a test, so the code it imports matters) | 0.85 |
| A file the changed file imports | 0.6 |
| Changed together in history | 0.7 × how often |
| Each extra step away | half the score of the step before |

Through barrels: a file that imports a name through a barrel counts as a direct importer of the file that defines it. A barrel edge is followed one step from the start (changing a barrel lists everyone who imports from it) but never further. A name the map could not follow counts at half weight. Files reached **only** through a barrel edge (they import other names from it) stay in the list marked `"weak": true` (`[weak: only through a barrel]` in the text) and always come after every other candidate, so the full list still holds everything. Scores are sorted at full precision (the JSON keeps it); only the text output rounds.

Step 3 can take the top of the list first and stop when candidates stop holding up.

---

## Part 7: Write permissions

**What it is.** Two limits, enforced by code instead of prompts.

**What problem it solves.** "Only edit these files" in a prompt is a request. A blocked write can't be ignored, and it forces agents to ask instead of drifting.

1. **Section limit.** A section agent may only write files in its own section, and in its sub-sections once they exist. Each specialist gets the guard in its own frontmatter with its section, e.g. `hooks/scope-guard.js --section ui`. See `examples/agent-ui.md`.
2. **Job limit.** While a job runs, only the files in its plan may be written. Step 4 writes the plan to `.factory/scope.json`:
   ```json
   { "job": "T-12", "files": ["src/api/history.js", "src/ui/history.js", "src/ui/**/*.test.js"] }
   ```
   With no such file, there is no job limit.

**Rules for every write.** The guard applies these in order. With or without `--section`, and with or without `--allow-factory`:
1. **Secrets are never writable.** Real env files (`.env`, `.env.local`, `.env.production`, ...), `*.pem`, `*.key` and SSH keys (`id_rsa*`, `id_ed25519*`, ...) are blocked for every agent. `.env.example`, `.env.sample` and `.env.template` are ordinary files.
2. **Protected config.** `factory/**`, `.claude/**` and `.factory/**` can't be written by section agents. Only the main agent or a person may change them; their hooks pass `--allow-factory`. Letter case doesn't matter (`FACTORY/` counts).
3. **Every other file must belong to exactly one section.** A file in no section, or in two, is blocked until `sections.json` is fixed. This applies to the main session too.
4. **Section limit** (with `--section <id>`): only that section and its sub-sections.
5. **Job limit** (when `.factory/scope.json` exists): only the files in the plan.

**Links can't get around the rules.** Each rule is checked on the path as written and again on its real path after following symlinks, including for new files in folders that don't exist yet. A link that leads outside the repository is blocked.

**The guard** (`hooks/scope-guard.js`) is a Claude Code `PreToolUse` hook for `Write|Edit|MultiEdit|NotebookEdit`.
- Exit 0 allows the write.
- Exit 2 blocks it, and the message tells the agent why and to send an expansion request to the main agent.
- It **fails safe**: empty or broken input, input that isn't a JSON object, a missing `tool_name` or `tool_input`, a write without a file path, `--section` without a value, or any error inside the guard (such as a missing `sections.json`) all block with exit 2. It never exits 1, which Claude Code would treat as "not blocked".
- Tools that don't write (`Read`, `Bash`, ...) are allowed; register the guard only for the write tools.

`examples/claude-settings.json` registers it for every session with `--allow-factory`, so it applies the job limit everywhere but lets the main session edit the factory's config. Section agents add their own hook with `--section <id>` (see `examples/agent-ui.md`). That second hook has no `--allow-factory`, so section agents stay blocked from `factory/`, `.claude/` and `.factory/`. When several hooks run, the strictest answer wins.

**In CI**, `factory scope-check --base <ref>` lists the sections a branch touched. It fails if a changed file isn't in `.factory/scope.json` or belongs to no section. See `ci/factory.yml`.

---

## Not built yet

- **Part 4, single source of truth per contract:** an OpenAPI schema and typed config, with generated code and a CI check that it is up to date.
- **Part 5, field tags:** every API response field marked public, internal or personal data, enforced by a linter rule.
- **Part 6, skills:** one small skill per domain, each with its own validation script, plus a precedence order for conflicts.

---

## Known limits

- **Some changes can't be predicted by any map:** unrelated edits bundled into one commit, and links the commit itself creates. Step 7 re-traces the finished change to catch the second kind.
- **The write guard reads its arguments strictly.** Only `--section <id>`, `--section=<id>` and `--allow-factory` are accepted. Any other argument (a typo such as `--sectoin`) blocks every write until the hook command is fixed, so a typo can never silently remove a limit.
- **Text-name handlers from `switch` statements** are recorded even when nothing calls them; they create no links until a caller exists.
- **SQL inside test strings** can create table nodes for test-only tables.
- **URL paths with non-ASCII or percent-encoded segments** are not linked to routes.
- **The write guard only watches file-writing tools.** A shell command can still write a file. Enforce section limits at the operating-system level too: run each agent in its own worktree or sandbox with write access only to its section.
- **The scanners use patterns, not a full parser.** They miss imports whose path is built from a variable, routes whose path is built at runtime, and URLs assembled from many pieces. Add these to `declared.json`.
- **File-based routing covers Next.js, Medusa, dotted RPC names and OpenAPI only.** SvelteKit, Nuxt, Remix, tRPC, Medusa's typed `sdk.admin.product.list()` methods and routers mounted at runtime (plugin hooks) are not followed yet.
- **Only JavaScript and TypeScript code is scanned today** (`.js .jsx .ts .tsx .mjs .cjs .vue .svelte`), plus `.prisma`, `.sql` and example env files. Other languages are `text-only`: answers that touch them are `partial` or `unknown`, and `factory check` fails until a pack reads them or a `coverage.allow` entry says why they may stay unread.
- **Import-looking text inside a string** (a test fixture) can still create an import link when it resolves; it is never reported as an unresolved import.
- **Generated code is tagged, not yet down-ranked** in the candidate list.
- **Route callers are matched by path, not HTTP method.** A string that happens to look like a known route path counts as a caller. A false link costs a little review time; a missed link costs a bug.
- **`factory init` reads manifests, not build tools.** Bazel and Pants `BUILD` files are not read. The dependency-to-layer list and the CODEOWNERS team words are heuristics: their placements are confirmed (dependencies) or proposed (team names) and always carry the evidence line.
- **Real `.env` files are never read, by design.** They hold secrets. Only `.env.example`, `.env.sample` and `.env.template` are read.

## Evaluation and plan

- `eval/`: how factory-core is measured (`factory eval`: replay, plants, precision audits, SCIP check, gate), and the independent testers' reports.
- `../docs/research/factory-core-impact-map-gaps.md`: what fails today, why, and how large engineering organizations close each gap.
- `../docs/decisions/0020-factory-core-impact-map.md`: the design decision that follows from it.
- `../docs/plans/factory-core-plan.md`: the ordered steps, and the proof each step must pass.
