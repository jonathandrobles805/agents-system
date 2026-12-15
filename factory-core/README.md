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

All config lives in a `factory/` folder in the target repo:

```
factory/
  sections.json        Part 1: the sections and their paths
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

**`factory init`** writes a first version for you. It proposes eight sections (ui, api, backend, data, security, platform, quality, knowledge) and fills in paths by recognizing common folder names (`components`, `pages`, `routes`, `services`, `prisma`, `auth`, `.github`, `tests`, `docs` and so on). Folders it can't place are listed so a person can decide. It never overwrites existing files unless you pass `--force`.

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
- a `section` that doesn't match the file name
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
| Imports | `import … from`, `export … from`, `require()`, `import()` with a fixed path; relative paths and `aliases` | file `imports` file |
| Routes | `router.get('/x')`, `app.post(...)`, `.route('/x').get`, and prefixes from `app.use('/api', router)` | file `defines` route:/api/x |
| Route callers | Any string that looks like a URL path and matches a known route, including `${base}/api/x/${id}` | file `calls` route:/api/x/:param |
| Env vars | `process.env.X`, `process.env['X']`, `import.meta.env.X`; names in `.env.example` / `.env.sample` / `.env.template` | file `reads` / `declares` env:X |
| Tables | Prisma `model` blocks; `prisma.user.findMany(...)`; table names in SQL strings and `.sql` files | file `declares` / `uses-table` table:user |
| Events | `.emit/.publish/.send/...('topic')` and `.on/.subscribe/.consume/...('topic')`; common DOM and stream names ignored | file `emits` / `listens` event:topic |

Comments are ignored, so commented-out code never creates a link. Real `.env` files are never opened.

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

Node kinds: `file`, `route`, `env`, `table`, `event`, `consumer`.

### Same code, same map

The output has no timestamp and is sorted, so the same code always gives exactly the same file. `factory map check` rebuilds the map in memory and fails if the committed `map.json` differs. CI runs it, so the map can't go stale. It also fails when a declared link points at something that no longer exists.

### History: files that change together

`factory map cochange` reads git history and writes `factory/map/cochange.json`. It lists pairs of files that keep changing in the same commits even when no import links them. By default it requires at least 3 times together, in at least half the commits touching the rarer file, ignoring commits of more than 30 files. It depends on history rather than code, so it runs weekly, not on every pull request.

### Asking the map

```
factory impact src/api/history.js
factory impact route:/api/history env:DATABASE_URL --depth 3
factory impact table:user --json
```

Targets can be files or ids (`route:`, `env:`, `table:`, `event:`). `--depth` (default 2) limits how far it follows chains. `--json` gives machine-readable output for Step 3.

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
```

These are **candidates**, each with the reason and the line behind it. Deciding which ones must really change is Step 3's job.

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

**Protected config.** `factory/**`, `.claude/**` and `.factory/**` can't be written by section agents. Only the main agent or a person may change them; their hooks pass `--allow-factory`.

**The guard** (`hooks/scope-guard.js`) is a Claude Code `PreToolUse` hook for `Write|Edit|MultiEdit|NotebookEdit`.
- Exit 0 allows the write.
- Exit 2 blocks it, and the message tells the agent why and to send an expansion request to the main agent.
- A file that belongs to no section, or to two sections, is blocked until `sections.json` is fixed.
- If the guard itself fails, it blocks to be safe.

`examples/claude-settings.json` registers it for every session with `--allow-factory`, so it applies the job limit everywhere but lets the main session edit the factory's config. Section agents add their own hook with `--section <id>` (see `examples/agent-ui.md`). That second hook has no `--allow-factory`, so section agents stay blocked from `factory/`, `.claude/` and `.factory/`. When several hooks run, the strictest answer wins.

**In CI**, `factory scope-check --base <ref>` lists the sections a branch touched. It fails if a changed file isn't in `.factory/scope.json` or belongs to no section. See `ci/factory.yml`.

---

## Not built yet

- **Part 4, single source of truth per contract:** an OpenAPI schema and typed config, with generated code and a CI check that it is up to date.
- **Part 5, field tags:** every API response field marked public, internal or personal data, enforced by a linter rule.
- **Part 6, skills:** one small skill per domain, each with its own validation script, plus a precedence order for conflicts.

---

## Known limits

- **The scanners use patterns, not a full parser.** They miss imports whose path is built from a variable, routes whose path is built at runtime, and URLs assembled from many pieces. Add these to `declared.json`.
- **Framework file-based routing isn't detected yet** (e.g. Next.js `pages/api/` or `app/` routes). Add those links to `declared.json` until a scanner exists.
- **Only JavaScript and TypeScript code is scanned today** (`.js .jsx .ts .tsx .mjs .cjs .vue .svelte`), plus `.prisma`, `.sql` and example env files.
- **Route callers are matched by path, not HTTP method.** A string that happens to look like a known route path counts as a caller. A false link costs a little review time; a missed link costs a bug.
- **Real `.env` files are never read, by design.** They hold secrets. Only `.env.example`, `.env.sample` and `.env.template` are read.
