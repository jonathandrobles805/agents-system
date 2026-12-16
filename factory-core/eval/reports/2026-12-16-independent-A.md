VERDICT: not ready for "never silently safe" + evidence-based skipping + setup. Ready (with minor issues) for the Go/Python/Solidity language packs and the unknown-without-add-on behaviour.

# Independent tester A, factory-core ed131d7

Repos (shallow, never used in development): saleor/saleor b53cd68 (Python, 4,743 files), go-gitea/gitea fab4e50 (Go+TS, 6,495), Uniswap/v4-core bea7f6d (Solidity + Foundry submodules), grafana/k6 3c13917 (Go, `vendor/modules.txt`), temporalio/ui f66677e (TS/Svelte + Go). I also built adversarial repos (`work/adv1..7`, `setup1..3`). `scripts/repro.sh` rebuilds the main defects from scratch in `/tmp/A_repro`. `F` = `scripts/f.sh` (`node factory-core/bin/factory.js <cmd> --repo <dir>`). `FN` = the same tool copied without `node_modules`, to run without the add-on.

## Defects

**D1 (blocker). `init --force` wipes the files people write by hand.**
Repro: repro.sh D1, or `work/setup2`. I edited `declared.json`, `consumers.json`, `settings.json` (`coverage.allow`) and `cards/backend.json`, committed, then ran `F . init --force`. Afterwards `git diff --stat` shows all four reset to defaults: declared `[]`, consumers `[]`, allow gone, owner_agent back to `backend-agent`. The output says `created` for each, not "replaced".
Expected: "**Re-running keeps your edits.**" (README). Declared links exist "so the same miss can't happen twice".
Actual: `map check` then reports `map.json is out of date. Run "factory map build" and commit`. Following that advice commits the lost declared link. `init --check` lists only sections.json and provenance changes, so it never warns about this.
Cause: `lib/init.js:412-415` writes the cards, declared, consumers and settings files unconditionally under `--force`. Sections.json edits do survive (`setup3`).

**D2 (major). A dynamic import built by joining strings gives a `complete` answer.**
Repro: repro.sh D2. `import('../api/' + m + '.js')` in `src/ui/dyn.js`. `F . impact src/api/index.js` prints `Coverage: complete (every code file in scope was read).` and exits 0. dyn.js is not listed and has no `partial`.
Expected: README: "`dynamic-import` (`import(x)`, `require(x)` with a computed path)" makes the file partial.
`import(name)`, `require(name)` and `` import(`../api/${n}.js`) `` are flagged. `require('../api/' + name)` is missed too.
Cause: `lib/map/build.js:60`. `DYNAMIC_IMPORT` skips any call whose first argument starts with a quote, so a literal followed by `+` is neither linked nor reported.

**D3 (major). Hand-written code skipped as "minified" gives a `complete` answer that misses a real importer.**
Repro: repro.sh D3. `strings.js` is 47 lines (6.8 KB) of long message strings plus `import { getUser } from '../api/index.js'`. Its node gets `reason: minified`, evidence `average-line: 159`. Impact on the target: `complete`, exit 0, and strings.js appears 0 times in the output.
Real case: k6 `internal/cmd/testdata/example.js`, a 400-line hand-written k6 script, is skipped as `minified` (average line 176).
Because "minified" counts as evidence, `map check` passes and the answer stays complete. The only trace is `coverage.explained` in `--json`. The text output does not mention explained files, yet it says "every code file in scope was read" (in `adv2` JSON: `unread: 3`, `explained: {disabled-by-attribute:1, minified:1, vendored-proven:1}`).

**D4 (major). An unread dependent in a section outside the scope is missed and the answer says `complete`.**
Repro: repro.sh D4, or `work/adv3`. `worker/run.rb` (backend, text-only) runs `node src/api/index.js`. `py/app/client.rb` does `require_relative '../../src/api/index'`. Impact on `src/api/index.js`: `complete`, exit 0, `mentions: []`.
The scope is api+ui. Backend is consumed *by* api, so it is out of scope, and the text search is restricted to the scope too. This matches the README's scope rule but breaks "A blind spot must never look like 'no dependents'" and plan gate 1.2 ("0 of 7 planted dependents missed silently").

**D5 (major). `map check --base <ref that does not resolve>` passes and turns the ratchet off.**
Repro: `work/adv3`. Unread code rose from 3 to 4. `F . map check --base HEAD~2` gives `ui: unread code rose from 3 to 4`, exit 1, which is correct. `F . map check --base nosuchref` prints `note: no factory/map/coverage.json at nosuchref…` and exits 0.
A shallow CI checkout without `origin/<base>` fetched does exactly this. In contrast, `scope-check --base nosuchref` correctly errors with exit 1.
Cause: `bin/factory.js:182-186` treats any `git show` failure as "no baseline".

**D6 (major). Symlinks are followed: files outside the repo and real `.env` files get read.**
Repro: repro.sh D6, or `work/adv5`. `src/ui/cfg.js -> ../../.env`: the `.env` node is `secret-never-read`, but through the link the map records `env:FROM_DOTENV` from the `.env` content. `src/ui/link.js -> /tmp/A_outside/x.js` (outside the repo) is `syntactic`, and its `env:OUTSIDE_SECRET_NAME` ends up in map.json.
Expected: "Real `.env` files are never opened". The README's `not-a-regular-file` reason should cover this.
Cause: `lib/map/build.js:121-143` checks `isSecretPath` on the link's own name and uses `statSync`/`readFileSync`, which follow links. A dangling symlink is missing from the map entirely, with no node and no reason.

**Minor**
- m1: The `complete` banner text is false whenever explained files are in scope (see D3).
- m2: `F gitea …` treats `gitea.dev/actionslib`, a separate required module listed in go.mod (`gitea.dev/actionslib v1.7.2`), as first-party. That gives 78 false `unresolved-import` and 78 needlessly partial files. The go command picks the longest required module path.
- m3: tree-sitter-go 0.25.0 cannot parse Go 1.26 `new(expr)`. The whole file becomes `extractor-error`: gitea 50 of 3,253 Go files, k6 4 of 918. My own parse puts the ERROR nodes on the `new(...)` lines. This is reported honestly, but `map check` fails until someone writes a reason.
- m4: temporalio/ui: `./event-groups` → `event-groups.d.ts` and Vite `./x.tf?raw` are reported as `unresolved-import` (36+ `./$types`, 5 `.d.ts`, 11 `?raw`) even though the files exist. Impact on `event-groups.d.ts` lists 0 importers (5 real ones). The answer is partial, so this costs recall but is not silent.
- m5: Go false same-package link. `models/db/engine.go:35`, the interface method spec `Delete(...any)`, is linked to `func Delete` in `context.go`. That was 1 of 45 sampled Go links.
- m6: Python: `from ....core.types import common` links only to `types/common.py`, not to `types/__init__.py`, which also runs. That is 9 of 402 importers of `saleor/graphql/core/types/__init__.py`.
- m7: `map skips --reason bogus` prints "No file was skipped." and exits 0.
- m8: init on k6 proposes vendored packages into sections (`vendor/github.com/chromedp/cdproto/security/**` → security, `…esbuild/pkg/api/**` → api), even though `vendor/modules.txt` proves they are vendored. It also lists 154 vendor folders as "needs a section". On v4-core, `remappings.txt` (a build file) goes to knowledge. On saleor, backend is empty although the root pyproject.toml depends on `django` (557 files in no section).
- m9: Outside git, init writes `**/vendor/**` to `ignore` even when `packages/vendor` is a declared workspace member, so the first-party package is ignored (impact correctly says `unknown`).

## Verified working (numbers)

- **Exit codes** (adv1n/adv2):
  - complete → 0, partial → 3, Go/Py/Sol target without the add-on → 4.
  - `--allow-partial` turns 3 and 4 into 0.
  - A mixed complete + unknown target set → 4. A missing target, a folder, outside the repo, `../`, `--depth 0`, `--depth 1.5`, `--bogus`, no args or no map → 1.
  - A 1.3 MB piped `--json` output parses intact.
- **Read states:**
  - NUL byte → `binary`, `\xff` → `invalid-utf8`, a 1.7 MB file → `too-large`, `.rb` → text-only, `.zig`/`.pyx` → `lang: unknown`, counted as code.
  - chmod 000 run as `nobody` → `unreadable`, partial (exit 3).
  - Git submodules → `not-a-regular-file`.
  - Python syntax error and Go `new(expr)` → `extractor-error`, partial.
- **No add-on** (`FN`): gitea `modules/json/json.go`, saleor `order/utils.py` and adv `Base.sol` → `UNKNOWN`, exit 4. Gitea `web_src/js/utils.ts` → partial (907 text-only Go files in scope).
- **Through an unread language:** `py/lib/ext.pyx` → `main.py`. Impact on `core.py` is partial; ext.pyx is listed with 3 mentions and main.py's `lib.ext` is under unresolved callers.
- **Disabling a pack:** `packs.disable:["solidity"]` makes every answer partial ("pack(s) disabled: solidity").
- **map check:** unread code with no reason fails, naming the files. An allow entry with a blank reason or empty paths fails. A stale map fails. The ratchet with a valid `--base` fails on a rise of 3→4, and `check --base` does too.
- **Evidence-based skips (adv4):**
  - A workspace member `packages/vendor` (including `vendor/socket.io/` inside it) is scanned.
  - `gosvc/vendor` next to `modules.txt` → `vendored-proven`.
  - `dist/` and `lib/third_party/` → scanned, `suspect-vendored`, with paste-ready `.gitattributes` lines.
  - `-linguist-vendored`, `factory-scan` (forced a "minified" file to be read), `linguist-generated=false` and `-factory-scan` all behave as documented.
  - gitea's `*.pb.go`/svg are tagged generated (667). Saleor's 465 `*_auto_*.py` migrations are tagged generated and scanned.
- **Python (saleor):** 4,397 of 4,397 .py files read. For 5 targets, a resolver built on Python's `ast` found 1,169 importers and the map links 1,160 (99.2%), with 0 extra. All 4 `unresolved-import` sites are real: a missing `saleor/translation`, and `....celeryconf` going past the top-level package.
- **Go (gitea):** 13,076 first-party import statements. 12,998 have a link into the imported package, and all 78 misses are m2. Hand checks: 25 of 25 same-package links real, 19 of 20 mixed links real.
- **Solidity (v4-core):** 132 of 132 .sol files read, 657 of 657 first-party imports linked. The 78 imports into forge-std/solmate submodules are correctly left as third-party. `Top is Base` through a chain of whole-file imports gives `basis: inherits`. The remapping `base/=sol/src/` resolves. A dangling `./Nope.sol` is `unresolved-import`.
- **Setup:**
  - `init --check` exits 1 with a diff after hand edits and 0 after `--force`.
  - The review list stays within 20 lines: saleor 11, gitea 20, v4-core 11, ui 17, k6 20.
  - Section patterns a person edited survive `--force` (apart from D1).
- **Speed:** builds 2.1 s (v4-core) to 15.3 s (gitea); gitea impact 0.43–0.69 s.

## Re-test on 6140974

VERDICT: not ready for "never silently safe": all 6 reported defects are fixed, but 2 new false `complete` answers exit 0 (N1, N2). Ready for evidence-based skipping, setup and the Go/Python/Solidity packs.

I rebuilt every map and re-ran `scripts/repro.sh` (D1–D6). The new attempts are in `scripts/repro2.sh`. I also refreshed the no-add-on copy (`FN`) from 6140974.

### Reported defects

| # | Before (ed131d7) | After (6140974) | Result |
|---|---|---|---|
| D1 | `init --force` reset declared, consumers, settings and cards (`git diff --stat`: 3 files changed) | prints `kept factory/cards/*.json … (exists; init never replaces it)`, the same for declared and consumers. `declared.json` is still there, `allow` count is 1, `owner_agent: "my-agent"` | PASS |
| D2 | `import('../api/' + m + '.js')`: `complete`, exit 0 | `COVERAGE: PARTIAL … (dynamic-import 1)`, exit 3. All 4 lines of `adv2/dyn2.js` are flagged, including `require('../api/' + name)` | PASS |
| D3 | long-line `strings.js` skipped as minified: `complete`, missing it | read as `syntactic`, listed as a direct importer. k6 `example.js` is now `syntactic` | PASS |
| D4 | out-of-scope `worker/run.rb`: `complete` | `COVERAGE: PARTIAL. 1 other file(s) the map could not read name a target's path`; mention `worker/run.rb:1 "src/api" (text-only, by path)`. This only catches a literal path, see N4 | PASS |
| D5 | `map check --base nosuchref`: exit 0 | `git ref "origin/main" was not found … Fetch it first`, exit 1. Same for `check --base` | PASS |
| D6 | symlink to `.env` read (`env:FROM_DOTENV`), outside link `syntactic` | `cfg.js` is `unread`, `not-a-regular-file`, with `link: ".env"`; no env node. The outside link and the dangling link (`link: src/ui/nowhere.js`) are now nodes with that reason | PASS |
| m1 | banner said "every code file in scope was read" with explained files | `Coverage: complete for the code that was read; 1 code file(s) in scope skipped with a reason (vendored-proven 1).` | PASS |
| m2 | gitea: 78 false Go `unresolved-import` (actionslib) | 0, and partial files 58 → 0. The only remaining unlinked import is the external `gitea.dev/sdk v1.5.2`, which is correct | PASS |
| m3 | Go 1.26 `new(expr)` → `extractor-error` | still 50 in gitea and 4 in k6; not documented in the README | FAIL (minor) |
| m4 | `.d.ts` and `?raw` unresolved | `event-groups.d.ts` now has 5 importers, the `.tf?raw` file 2. `./$types` (36) is still unresolved; it is generated at build time, so that is honest | PASS |
| m5 | false link at `engine.go:35` (interface `Delete`) | edge gone. Same-package links 3,897 → 3,845 | PASS |
| m6 | submodule import skipped the package `__init__` | `payment_capture.py:12` → `types/__init__.py`. 417 importers now, the extra 15 are real `weak` links (`from ..core.types.base import …`) | PASS |
| m7 | `skips --reason bogus` exit 0 | `unknown reason "bogus". Valid reasons: …`, exit 1 | PASS |
| m8 | k6 vendor packages put into sections; `remappings.txt` → knowledge; saleor backend empty | k6 prints `ignored vendor/** (vendored (go-mod-vendor): vendor/modules.txt)` and no vendor patterns go into sections; `remappings.txt` → platform; saleor backend = `saleor/**`, and unplaced-file errors fell from 557 to 23 | PASS |
| m9 | outside git, `**/vendor/**` ignored the workspace member | the ignore list now holds only `gosvc/vendor/**` and `vendor/acme.io/**`; `packages/vendor` is kept | PASS |

### Regression checks: all still pass

- **Exit codes:** the whole matrix gives the same results.
  - Go, Py and Sol targets without the add-on → 4; partial → 3.
  - `--allow-partial` → 0; complete + unknown targets together → 4.
  - Missing target, folder, `/etc/passwd`, `--depth 0` or `1.5`, `--bogus`, no map → 1.
- **Read states:** unchanged for binary, invalid-utf8, too-large, text-only `.rb`/`.zig`/`.pyx`, extractor-error, vendored-proven, disabled-by-attribute, generated and suspect-vendored. A chmod 000 file run as `nobody` → `unreadable`, partial.
- **Ratchet:** a new 20 KB one-line file raised unread code from 2 to 3. `map check --base HEAD~2` → exit 1. Without `--base` after rebuilding → 0, as documented.
- **`map skips` on adv4:** the suspect list and its paste-ready `.gitattributes` lines are unchanged.
- **Python (saleor):** 61/61, 142/142, 139/139 and 425/425 importers linked, and 402/402 plus 15 real weak links.
- **Go (gitea):** 12,998 of 12,999 first-party imports linked; the 1 unlinked is the external module above.
- **Solidity (v4-core):** 657/657 imports linked, 132/132 .sol files read.
- **Speed:** gitea build 14.8 s on its own; `impact api.go` 1.37 s, 1,782 candidates.

### New adversarial attempts (`scripts/repro2.sh`)

- **N1 (major), `createRequire`.** `const req = createRequire(import.meta.url); req('../../lib/src/other.js')` in `packages/app/src/cr.js` is neither linked nor flagged. `impact packages/lib/src/other.js` → `Coverage: complete (every code file in scope was read).`, exit 0, and cr.js is missing.
- **N2 (major), Python dynamic imports.** `py/app/dyn.py` holds `__import__('lib.core')`, a literal, and `importlib.import_module('lib.' + name)`. Neither gives a link or a `partial`. `impact py/lib/core.py` → `complete`, "nothing found", exit 0, though dyn.py imports it twice.
- **N3 (minor), dropped subpath.** `import … from '@x/lib/nonexistent'` names a subpath of a first-party workspace package that matches no file. It is dropped as if third-party: 0 occurrences in map.json, no `unresolved-import`.
- **N4 (minor, residual of D4), path built in pieces.** An out-of-scope `worker/job.rb` reads `File.join(ROOT, 'packages', 'lib', 'src', 'other.js')`. The path-mention check only matches a literal path, so the answer stays `complete`, with `mentions: []`.
- **N5 (minor), triple-slash reference.** `/// <reference path="../../lib/src/other.d.ts" />` is not linked. `impact other.d.ts` → `complete`, exit 0, without `ref.ts`.
- **Tried with no defect found:**
  - Conditional exports `{"./*":{"types":"./src/*.ts","default":"./dist/*.js"}}` with `dist/` not committed: linked to `src/k.ts` (`res: exact`).
  - An `.mdx` page importing code is counted as code: text-only, so the answer is partial.
  - A file matching two sections gets section null, but `factory sections` fails on it, so it is not silent.

## Re-test 2 on 11497d9

VERDICT: not ready for "never silently safe": everything from round 1 is fixed, but 5 new patterns still give a false `complete` with exit 0 (R1–R5). Ready for evidence-based skipping, setup and the Go/Python/Solidity packs.

### Round-1 items (`scripts/repro2.sh`)

| # | Before (6140974) | After (11497d9) | Result |
|---|---|---|---|
| N1 `createRequire` | `complete`, exit 0, cr.js missing | `cr.js → other.js` linked (`cr.js:1`), exit 3 | PASS |
| N2 Python dynamic import | `complete`, "nothing found", exit 0 | `__import__('lib.core')` is linked (`dyn.py:4`); `import_module('lib.' + name)` is a `dynamic-import` at `dyn.py:3`; exit 3 | PASS |
| N3 workspace subpath | silently dropped | `unresolved-import @x/lib/nonexistent` ("no file in workspace package @x/lib matches this path") | PASS |
| N4 path built in pieces | `mentions: []` | mention `worker/job.rb:2 "'src', 'other.js'" (text-only, by path)`; answer partial | PASS |
| N5 triple-slash reference | not linked, `complete` | `ref.ts → other.d.ts` linked | PASS |
| m3 Go `new(expr)` | not documented | still 50 files in gitea and 4 in k6, but the README now states the limit and the `coverage.allow` remedy | PASS (documented) |

### D1–D6 and regressions (`scripts/repro.sh`)

- **D1–D6:** all still PASS.
  - D2: partial, exit 3.
  - D3: strings.js read.
  - D4: path mention makes it partial.
  - D5: an unknown `--base` gives exit 1.
  - D6: no env node from the symlink.
  - D1: `git diff` is empty after `--force`.
- **Exit codes:** the matrix gives `4 4 4 3 0 4 1 1 1 1`, the same as before.
- **Read states:** unchanged for binary, invalid-utf8, too-large, text-only, extractor-error, vendored-proven and disabled-by-attribute.
- **Ratchet:** a rise from 3 to 4 gives exit 1 with `--base HEAD~2`.
- **Python (saleor):** 61/61, 142/142 and 425/425 importers linked.
- **Solidity (v4-core):** 657 links.
- **Go (gitea):** 24,339 links, 0 unresolved.

### New attempts (`scripts/repro3.sh`)

Each of these is a real dependent that the map does not link, while impact reports `Coverage: complete (every code file in scope was read).` and exits 0:

- **R1 (major), module worker.** `new Worker(new URL('../api/worker.js', import.meta.url), { type: 'module' })` is how Vite, webpack 5 and browsers load workers. `impact src/api/worker.js` misses `src/ui/w.js`.
- **R2 (major), Vite glob import.** `import.meta.glob('../api/glob*.js')`: there is no link and no `dynamic-import`. `impact src/api/glob1.js` misses `g.js`.
- **R3 (major), inherited TS paths.** The aliases live in `config/tsconfig.base.json` (`baseUrl: ".."`, `@app/* → src/*`), and the root `tsconfig.json` pulls them in with `"extends"`. `import … from '@app/api/alias'` is dropped silently: not linked and not listed as `unresolved-import`, apparently treated as a third-party package. `impact src/api/alias.js` misses `al.ts`. Many monorepos are set up this way.
- **R4 (minor), renamed `import_module`.** `from importlib import import_module as im; im("lib.core")` gives no link and no flag. `impact py/lib/core.py` reports "nothing found" while `alias.py` imports it. The unrenamed `importlib.import_module(".core", package="lib")` is flagged correctly.
- **R5 (minor), Vue external script.** `<script src="../api/vueimp.js">` in an SFC is not linked.

Also tried, with no defect found:
- Solidity `import * as Lib from "./L.sol"` followed by `Lib.L.f()` is linked.
- Python `importlib.import_module(".core", package="lib")` is flagged as `dynamic-import`.

## Re-test 3 on 011b63a

VERDICT: not ready for "never silently safe". R1–R5 and all earlier repros pass and the safety net caused no false partials, but 5 of my 11 new loaders still give a false `complete` with exit 0 (S1–S5, three of them major). Ready for evidence-based skipping, setup and the Go/Python/Solidity packs.

### R1–R5 (`scripts/repro3.sh`)

| # | Before (11497d9) | After (011b63a) | Result |
|---|---|---|---|
| R1 `new Worker(new URL(...))` | not linked, `complete` | `w.js → worker.js` (`w.js:1`) | PASS |
| R2 `import.meta.glob` | not linked | `g.js → glob1.js` | PASS |
| R3 inherited tsconfig `paths` | dropped silently | `al.ts → alias.js` | PASS |
| R4 `import_module as im` | not linked | `alias.py → lib/core.py` (`alias.py:2`) | PASS |
| R5 Vue `<script src>` | not linked | `V.vue → vueimp.js` | PASS |

### Earlier repros and regressions

- **`repro.sh`, D1–D6:** all PASS. D2 and D4 are now also caught by the net ("1 other file(s) name a target's path but have no link to it").
- **`repro2.sh`, N1–N5:** all PASS.
- **Exit-code matrix:** `4 4 4 3 0 4 1 1 1 1`, unchanged.
- **Python (saleor):** importers still 61/61, 142/142 and 425/425.
- **Speed:** `impact api.go` on gitea takes 1.64 s, up from 1.37 s.

### Does the net cause false partials? (`scripts/flip.py`, 20 random read targets in each repo)

- **saleor:** 12 complete and 8 partial, with **0** answers partial because of the net. All 8 partials come from 2 files in scope: `saleor/graphql/schema.graphql`, which is `too-large` and counted as code, and `views.py`, which has a `dynamic-import`.
- **gitea:** 2 complete and 18 partial, with **0** caused by the net. These come from `.tmpl` text-only files, binary git fixtures and extractor errors.
- **Net false partials: 0 of 40.**

### New attempts (`scripts/repro4.sh`, one fresh repo per case)

| Case | Dependent | Answer |
|---|---|---|
| S1 (major) | `new Worker(path.join(__dirname, '..', API_DIR, 'index.js'))` with `const API_DIR = 'api'` | `complete`, exit 0 |
| S2 (major) | `package.json` `"scripts": {"start": "node src/api/index.js"}` | `complete`, exit 0 |
| S3 (major) | `pyproject.toml` `[project.scripts] xcli = "lib.core:main"` | `impact py/lib/core.py` `complete`, exit 0 |
| S4 (minor) | Go `//go:embed assets/app.js` | `impact assets/app.js` `complete`, exit 0 |
| S5 (minor) | `INSTALLED = [APP + ".core"]` with `APP = "lib"` | `complete`, exit 0; a hard case |
| caught | multi-line `'../api/' +\n 'index.js'` (S6) | partial |
| caught | out-of-scope `start.sh` with an unquoted `node src/api/index.js` | partial |
| caught | `webpack.config.js` alias `'@svc' → src/api` | partial via the net |
| caught | Dockerfile `CMD ["node","src/api/index.js"]` | partial |
| caught | Go `exec.Command("node", \`src/api/index.js\`)` | partial |
| not counted | `fetch(\`/src/api/${mod}.js\`)` | `complete`; this one is a URL, not a loader |

- **S1:** the net joins consecutive quoted pieces, so a variable segment in the middle breaks it. `path.join` is not recognised as a loader either.
- **S2:** `package.json` is not searched because it is not a code file. The README itself names "a config entry" as a loader.
- **S3:** a Python console-script entry point in TOML, which the net also skips as data.
- **S4:** the embed directive is a comment and `.js` is the target, so nothing links the Go binary to the asset. The answer should be partial or linked.

A related point from the webpack case: `u.js`'s import `'@svc/index'` is still not linked and not reported as `unresolved-import`. Only the net's hit on the config file makes the answer partial.
