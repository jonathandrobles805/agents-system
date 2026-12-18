# Review: factory setup on Rallly

**Verdict: not usable yet.** The ui section owns all server, API and auth code. 166 files have no section. The public API isn't linked to its handler. `verify` fails everywhere.

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| 1 | blocker | `apps/web/**` is all ui, so api, backend and security own 0 files | sections.json; `src/trpc/**`, `src/app/api/**` (17 routes), `features/*/{actions,data,mutations}.ts` | api: `app/api/**`, `trpc/**`. backend: feature server files. security: `lib/auth*`, `lib/oauth/**`, `proxy.ts`, `*/ability.ts`, `trpc/trpc.ts`, `env.ts` |
| 2 | blocker | 166 files are unowned | /tmp/rallly-sections.log | billing and utils to backend, logger and translations to platform, languages and `i18n/**` to ui, screenshots and `vitest.workspace.ts` to quality, `.oss-scanner` and `biome-plugins` to platform |
| 3 | blocker | Hono `basePath` is ignored: the v1 handler defines `route:/polls` (merged with the UI page), and the openapi `/v1/polls` has no definer | map.json; `api/v1/[...route]/route.ts:95` | Apply `basePath` and the `/v1` rewrite |
| 4 | major | Auth tags are missing on `trpc/trpc.ts`, `proxy.ts`, `*/ability.ts`, `features/api-keys`, `safe-action`, `user.prisma` | cards/ui.json | Tag them auth |
| 5 | major | Payments tags are missing on `packages/billing` (unplaced) and on licensing | cards/*.json | Tag them payments |
| 6 | major | Auth and payments tags are on 13 old migration folders. `encryption.ts`, `env.ts` and `signature.ts` have no secrets tag. `credentials` holds OAuth tokens, so secrets is fine there but auth is missing | cards/data.json | Drop the migration tags, add the missing ones |
| 7 | major | Contracts are empty, and `verify` is `npm test`, but there is no root test script and the repo is pnpm-only on Node 24 | package.json; /tmp/rallly-pnpm.log | Use `pnpm test:unit`. Seed contracts from Prisma models, tRPC and `/api/v1` |
| 8 | major | 0 events (about 56 PostHog captures missed). tRPC procedures and i18n keys are unmapped | map.json | Add those scanners |
| 9 | major | Junk tables (`fall`, `of`, `true`, `old_manitoba_winters`), model/`@@map` duplicates, and junk keys (`key:call:INCR`, `key:flag:en-GB`) | map.json | Merge on `@@map`, filter the noise |
| 10 | major | `openapi.json`, `package.json` and `tsconfig.json` are read but labelled "no-extractor". `.mdx` docs and `.claude/skills` symlinks count as unread code and fail check | coverage.json; /tmp/rallly-check.log | Count them as non-code |
| 11 | minor | 37% vs 19% same-folder is plausible, but the holdout is 17 days of mostly UI commits. `pack` feature is always 0. must_review is always 50 | ranker.json | Use a longer holdout, drop the dead features |
| 12 | major | The review list shows 17 of 29 items, leads with migration tags, and never says three sections are empty | /tmp/rallly-init.log | List empty sections and unowned packages first |

## v2 re-review

**Verdict: much better, still needs a person.** `check` fails right after install, and the new rules list single files where they should use patterns.

| # | Status | Evidence |
|---|---|---|
| 1 | partly | 41 `server-only` files are still in ui (`*/loaders.ts`, `*/service.ts`, `env.ts`), as are `trpc/routers/index.ts` and `context.ts` |
| 2 | fixed | /tmp/rallly2-sections.log: all files owned |
| 3 | fixed | `/v1/polls` is defined by the v1 handler; Hono prefixes are kept |
| 4 | partly | `app/api/middleware/api-key.ts` (bearer auth) is untagged |
| 5 | partly | licensing (`features/licensing`, `licensing.prisma`) is untagged |
| 6 | fixed | migration tags dropped; `encryption.ts`, `env.ts` and `signature.ts` tagged secrets |
| 7 | partly | All 8 cards share one whole-repo `pnpm run test:unit`; no tRPC, env or event contracts |
| 8 | partly | 156 events and 15 procedures look right, but `/api/trpc/polls.modify` shows as dangling (`edit-options.spec.ts:227`) |
| 9 | fixed | 41/41 models mapped; new false tables `persons` and `person_distinct_ids` (HogQL) |
| 10 | partly | `apps/web/Dockerfile` is still in ui; locale JSON claims "syntactic" |
| 11 | fixed | 377 commits over 90 days, 43% vs 14%; `pack` feature now live |
| 12 | not fixed | 37 lines (README cap 20) and 155 proposals |

**New problems**
- N1, major: the map includes `factory/**`, so `ranker.json` makes `check` report "map.json is out of date". Leave the factory's own outputs out of the map.
- N2, major: backend and security are lists of single files (91 and 18), so a new `mutations.ts` lands in ui. Use globs.
- N3, major: the import rule tags 96 files auth, among them `app/error.tsx` and every `authActionClient` action. Tag only files that define or enforce auth.
- N4, minor: `lib/oauth/server.ts` is in api, the rest of `lib/oauth` in security.

**Known open items**
- `user.prisma` untagged: not acceptable (it holds sessions, accounts and verifications; a one-line fix).
- i18n keys unmapped: acceptable if locale JSON stops claiming "syntactic".
- Old table nodes: acceptable (true history).
- `check` failing on files without a reason: acceptable by design, but it is 9 files, not 7, because the `apps/web/Dockerfile` belongs in platform. N1 is not acceptable.
