# factory-core v4 — re-acceptance report

Target: `/home/claude/factory-core-v4`. Same rules as before: only README.md was read, only the CLI and hook were run, and nothing in v4 was edited. Date: 2026-12-15.

Artifacts:
- `tests-v4/`: the frozen suite, with only the `ROOT` path changed (one-line diff).
- `scripts-v4/`: the v3 probes re-pointed at v4.
- `results-v4.txt` and `sample-v4-*.json`.
- Fresh project copies in `/tmp/acc/v4/`.

README changes since v3:
- A new `platform_variants` setting.
- The hook now reads its arguments strictly.
- Three new Known limits: `switch`-case handlers, SQL in test strings, and non-ASCII/percent-encoded URLs.

## Verdict: YES for JS/TS Express-style projects, with the documented limits

All three v3 blockers (N1–N3) are fixed, and every earlier fix still holds.
- The fresh sample is **90/90 real links**.
- In actualbudget, `View.tsx` is now linked from **435 files** (v3: 27).
- The guard fails closed on argument typos.
- What remains is minor or documented.

## 1. Frozen suite

164 tests: **158 pass, 6 fail**, identical to v3 test by test.

The 6 failures are the ones already classified:
- 1 × spec changed (`${base}` constant resolution).
- 4 × spec changed: cochange needs `map build` first. Two of these are also "test was wrong" (fixture counts).
- 1 × test was wrong (Risk tags: none).

No failure is caused by a defect.

## 2. N1–N8

| # | Status | Evidence |
|---|---|---|
| N1: hook ignores unknown args | **FIXED** | `typo-repro.js`: `--sectoin ui` and `-s ui` exit 2 "unknown argument"; `--section=ui` is now honoured (exit 2 for a write to api); `--section ui --bogus` exits 2; `--section=` with no value exits 2 |
| N2: workspace package dropped | **FIXED** | `wsrepro-repro.js`: 0 "NO LINK" cases; actualbudget `View.tsx` has 435 distinct importer files (grep finds ≥428 single-line imports) |
| N3: any `name.<word>.ts` as variant | **FIXED** | `variant-repro.js`: `./auth` → `auth.ts` only; `./store` → `store.ts` + `store.web.ts`; realworld has 0 multi-target imports (was 7 fake); actualbudget variants are only `api`/`electron`/`browser`/`mobile` |
| N4: non-ASCII / %-encoded URLs | NOT FIXED, **now documented** | `uni-repro.js`: only `/api/plain` is linked |
| N5: `--repo` position | **PARTLY** | `factory --repo X sections` now works (exit 0). `impact ./src/main.ts --repo R` from another folder still says "outside the repository": `./` is resolved against the current folder. Defensible, but unstated |
| N6: `mocks` links without a line | **FIXED** | `at` is now `…/__mocks__/index.ts:1` |
| N7: `case` labels as handlers, SQL in test strings | NOT FIXED, **now documented** | 313 case-label key defines, 231 without callers (they create no links); `table:x` still present |
| N8: unknown top-level keys | **FIXED** | `"sectionz"` → exit 1, `unknown top-level field "sectionz" (valid: …)` |

## 3. Precision: fresh sample, seed 777, 30 links per project

| Project | imports | defines | calls | uses-table | reads | Total |
|---|---|---|---|---|---|---|
| realworld | 13 R | 5 R | – | 9 R | 3 R | **30/30 R** |
| proshop-v2 | 22 R | 4 R | 4 R | – | – | **30/30 R** |
| actualbudget | 22 R | 1 R (key handler) | – | 4 R (test-DB tables) | 3 R | **30/30 R** |

Points worth noting in the sample:
- Cross-package imports now resolve, e.g. `@actual-app/components/text` → `component-library/src/Text.tsx` and `/view` → `View.tsx`.
- Variant links are real: `connection/index.electron.ts` and `sqlite/index.api.ts`.
- Prefixed routes are correct: `/api/articles`, `/api/users/login`.
- Constant-based calls are correct: `` `${ORDERS_URL}/${orderId}/pay` ``.

## 4. Robustness regression

| Probe | Result |
|---|---|
| Hook garbage, `null`, missing fields, symlinks, `../`, `FACTORY/`, secrets | all exit 2. The 5 exit-0 cases are legitimate: an in-section write, and the `Read`/`Bash` tools |
| Odd files (spaces, unicode, CRLF, BOM, empty, binary, >1 MB, symlink loop, link to `/etc/passwd`) | no crash, no leak; whole run 0.89 s / 90 MB |
| CLI: `--help` 0; `--depth -1/0/(missing)` 1; unknown flag 1; unknown map subcommand 1 | as specified |
| cochange outside git | exit 1, clear message |
| Piped `impact --depth 4 --json` | 602,220 bytes; the piped JSON parses |
| cochange ratio, route prefixes, chained methods, wildcard callers | all still fixed (`ratioprobe2.js`, `prefix-repro.js`) |
| actualbudget `map build` | 1.46–1.53 s, peak 168 MB; two builds byte-identical (sha256 `a3b51faf…a62`); `check` 1.50 s / 172 MB; 14,774 links |
| init leftovers | 1 file / 1 folder / 2 folders, matching the README |

## 5. Remaining defects

**Blocker / major:** none found.

**Minor**
- **N5 (partly):** `impact ./path --repo R` resolves `./` against the current folder, not the repo. Absolute paths and repo-relative paths work.
- **New:** a repeated `--section` silently uses the last value. `--section ui --section api` acts as `api`; it does not fail closed. This is low risk because it is never more open than one section.
- **Documented limits:** non-ASCII and percent-encoded URL paths are not linked; switch-case handler orphans; SQL in test strings creates test-only tables; `.mts` is not scanned; the hook only watches file-writing tools.
