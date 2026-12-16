# factory-core

## What this is

This is Step 0 of the software factory: the one-time setup. It records how the platform is divided into sections, the rules for each section, and how every file connects to every other file. Steps 1–4 (intake, triage, impact, plan) don't read the codebase directly. They ask this foundation. Everything here is scripts and plain JSON files. No agent builds or guesses any of it.

It runs on Node 22 or newer and has no npm dependencies.

## Quick start

Run these inside the repository you want the factory to work on:

```
factory init                       # create factory/ with a first sections.json and one card per section
factory sections                   # check: every file belongs to exactly one section
factory cards                      # check: every card is complete and valid
factory map build                  # scan the code and write factory/map/map.json
factory impact src/api/index.js    # ask the map what a change to this file touches
```

`factory check` runs the sections, cards and map checks together. Use it in CI.

### Command-line rules

- `factory`, `factory --help` and `factory -h` print the help and exit 0. `--help` works after any command too.
- Every command accepts `--repo <path>` (default: the current folder's repository). Other flags belong to one command: `init --force` or `init --check`, `impact --depth N --json`, `scope-check --base <ref>`. An unknown flag exits 1 and lists the valid ones.
- `--depth` must be a whole number of 1 or more.
- `impact` takes paths as you'd type them: `src/a.js`, `./src/a.js`, or an absolute path inside the repository.
- Exit codes: 0 = passed, 1 = a check failed or the command was used wrongly. Output is never cut short, even when piped (`factory impact x --json | jq`).

All config lives in a `factory/` folder in the target repo:

```
factory/
  sections.json        Part 1: the sections and their paths
  init-provenance.json Part 1: why init wrote each pattern (evidence, confirmed or proposed)
  cards/<id>.json      Part 2: one card per section
  map/map.json         Part 3: generated, never edited by hand
  map/cochange.json    Part 3: generated weekly from git history
  map/consumers.json   Part 3: apps outside this repo that use it
  map/declared.json    Part 3: links no script can see
  map/settings.json    Part 3: scanner settings (optional)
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
- **No evidence, no guess.** A folder with no evidence is left unplaced and listed as "needs a section". Files a reader cannot parse are listed as unread with the reason, never guessed: a Gradle settings file that builds its project list with code, a `!` or `[ ]` line in CODEOWNERS, YAML or TOML outside the small subset the readers support (no anchors, aliases or tags, for example).
- **Why each pattern was written** is in `factory/init-provenance.json`: `{pattern, section, status: confirmed|proposed|unplaced, tier, evidence: [{file, line, note}], files}`, plus conflicts, exceptions, unread files and patterns a person removed. `sections.json` keeps its format.
- **The review list** at the end of the output has at most 20 lines, largest first; more items roll up into their parent folders. `factory sections` warns while `proposed` entries remain. Accept one by setting its `status` to `"confirmed"` in the provenance file, or move the pattern.
- **Re-running keeps your edits.** `factory init --force` keeps every pattern a person added or moved, every proposal they accepted, and does not re-add one they removed. `factory init --check` writes nothing, prints what would change and exits 1 if anything would (use it in CI).
- **Ignored by default:** dependencies, build output, and vendored or generated code (`node_modules`, `dist`, `build`, `coverage`, `.yarn`, `vendor`, `*.min.js`, `*.bundle.js`, `__generated__`, `*.snap`, lock files).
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

**Files that are not scanned** stay in the map as file nodes with `"skipped": "<reason>"`, so sections and impact still see them: vendored code (`.yarn/`, `vendor/`, `*.min.js`, `*.bundle.js`), files over 1 MB, files whose first line says `@generated`, and minified files (one very long line).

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

### map.json format

```json
{
  "version": 1,
  "nodes": {
    "src/api/history.js": { "kind": "file", "section": "api" },
    "route:/api/history": { "kind": "route", "methods": ["GET"] },
    "env:DATABASE_URL":   { "kind": "env" }
  },
  "edges": [
    { "from": "src/api/history.js", "to": "route:/api/history", "type": "defines", "at": "src/api/history.js:12", "method": "GET" },
    { "from": "src/ui/history.js",  "to": "route:/api/history", "type": "calls",   "at": "src/ui/history.js:8" }
  ]
}
```

Node kinds: `file`, `route`, `env`, `table`, `event`, `key`, `consumer`.

### Same code, same map

The output has no timestamp and is sorted, so the same code always gives exactly the same file. `factory map check` rebuilds the map in memory and fails if the committed `map.json` differs. CI runs it, so the map can't go stale. It also fails when a declared link points at something that no longer exists.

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

Targets can be files or ids (`route:`, `env:`, `table:`, `event:`, `key:`). `--depth` (default 2) limits how far it follows chains. `--json` gives machine-readable output for Step 3.

Output shape:

```
Impact of: src/api/history.js  (depth 2)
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

These are **candidates**, each with the reason and the line behind it. Deciding which ones must really change is Step 3's job.

**Ranked candidates** put everything above into one list, highest score first. In `--json` it is the `candidates` array: `{ file, score, why[] }`. How scores are given:

| Reason | Score |
|---|---|
| Imports the changed file, calls its route or handler, listens to its event, uses its table | 1.0 (0.9 for mocks, declared links, card rules) |
| A file the changed **test** file tests (the start was a test, so the code it imports matters) | 0.85 |
| A file the changed file imports | 0.6 |
| Changed together in history | 0.7 × how often |
| Each extra step away | half the score of the step before |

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
- **Framework file-based routing isn't detected yet** (e.g. Next.js `pages/api/` or `app/` routes). Add those links to `declared.json` until a scanner exists.
- **Only JavaScript and TypeScript code is scanned today** (`.js .jsx .ts .tsx .mjs .cjs .vue .svelte`), plus `.prisma`, `.sql` and example env files.
- **Route callers are matched by path, not HTTP method.** A string that happens to look like a known route path counts as a caller. A false link costs a little review time; a missed link costs a bug.
- **`factory init` reads manifests, not build tools.** Bazel and Pants `BUILD` files, Gradle settings built by code, and JavaScript dependency-cruiser configs are not read (the last two are listed as unread). The dependency-to-layer list and the CODEOWNERS team words are heuristics: their placements are confirmed (dependencies) or proposed (team names) and always carry the evidence line.
- **Real `.env` files are never read, by design.** They hold secrets. Only `.env.example`, `.env.sample` and `.env.template` are read.

## Evaluation and plan

- `eval/`: how factory-core is measured, and the independent testers' reports.
- `../docs/research/factory-core-impact-map-gaps.md`: what fails today, why, and how large engineering organizations close each gap.
- `../docs/decisions/0020-factory-core-impact-map.md`: the design decision that follows from it.
- `../docs/plans/factory-core-plan.md`: the ordered steps, and the proof each step must pass.
