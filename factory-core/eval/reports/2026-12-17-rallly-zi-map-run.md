# /zi-map run on Rallly

Final exit code: 0. I made 10 `factory setup --json` runs after resuming. Exit codes in order: 3, 1, 1, 1, 3, 1, 0, 0, 0, 0. The first exit 0 was run 7; runs 8 to 10 were re-checks after I confirmed more entries. The factory/ folder already existed when I resumed, so earlier runs from before the stop may not be counted.

## Review items and decisions

First list (16 items, exit 3):

- proposed: ui (i18n/**, packages/translations/**, packages/languages/**, assets/**, ...): confirmed. Translation data and locale helpers.
- proposed: ui, `packages/tailwind-config/**`: moved from platform to ui. It is shared Tailwind CSS and PostCSS config for the UIs.
- proposed: backend (features data/loaders/service/mutations, actions.ts, packages/billing/**, packages/utils/**, landing lib data.ts, get-locale.ts): confirmed. I read landing `data.ts` (server-only, Prisma and Stripe), and the billing and utils package contents.
- proposed: api (app/api route.ts, trpc/**, middleware, rate-limit.ts, stripe/**, integrations/**): confirmed. They are HTTP and tRPC entry points.
- proposed: platform (scripts/**, packages/logger/**, tsconfig/**, docker/**, .oss-scanner/**, env.ts, biome-plugins/**): confirmed.
- proposed: platform, `biome.json` and `skills-lock.json`: confirmed (config files).
- proposed: security (oauth/**, auth-plugins/**, auth.ts, auth-client.ts, auth-config.ts, client-ip.ts, safe-action/server.ts, ability.ts): confirmed. client-ip.ts holds trusted-proxy handling shared by auth and rate limits. safe-action/server.ts builds the actor and ability and does rate limits and sign-out.
- proposed: security, `apps/web/src/**/proxy.ts`: moved to platform. `apps/web/src/proxy.ts` is Next middleware for maintenance mode, the locale cookie and the ref cookie. It does no auth.
- proposed: quality (apps/web/tests/**, apps/web/src/test/**, packages/test-helpers/**, packages/screenshots/**): confirmed. They are Playwright and Vitest helpers and capture specs.
- proposed risk: auth: the rules in ui, api, backend and data are confirmed. The one in quality is dropped, because `test-helpers/src/login.ts` is a test login helper and enforces nothing. Noise I noticed but could not split out: `session-storage.ts` is an in-memory storage shim, and `lib/utils/permissions.ts` is an `isOwner` helper.
- proposed risk: payments (ui, api, backend, data): confirmed. They use the billing and licensing paths.
- proposed risk: secrets (ui, backend, data, platform): confirmed. They cover credentials, encryption, signature.ts, env.ts and the env sample paths. I did not open any .env file.
- unread code: .oss-scanner/Dockerfile: allowed. Reason: build recipe for the external OSS Scanner, no app logic, not built in our CI.
- unread code: apps/web/Dockerfile: allowed. Reason: the production image build, covered by .github/workflows/docker-image.yml. I read only the first stages.
- unread code: biome-plugins/*.grit (2 files): allowed. Reason: Biome lint rules, loaded by biome.json and run through `pnpm turbo check` in CI.
- unread code: .claude/skills/pr-screenshots/upload.sh: allowed. Reason: agent dev tooling that pushes PR screenshots to a git ref, never shipped, no test.
- unread code: .oss-scanner/start-db.sh: allowed. Reason: starts a local Postgres for the scanner image only.
- unread code: scripts/create-release.sh and scripts/docker-start.sh: allowed. Reason: the first is a manual release bump, the second is the container entrypoint. Neither has a test, and I said so in the reason.
- unread code: .husky/pre-commit: allowed. Reason: one line, `pnpm lint-staged`.

Later lists:

- The second list (after run 5) had `proposed: api` (12 per-route patterns) and `proposed: platform` (biome.json, skills-lock.json). I confirmed the api ones, which are Next route handlers. See problem 3 for why they came back.

## Where the skill was unclear or wrong

1. **A move does not stick under the skill's recipe.** The skill says to take the pattern out of one section and put it in another. That does not work as written.
   - `factory setup` re-runs init each time. Init re-proposes the original placement, and exit 1 follows with "matches more than one section".
   - A manual `!` exclusion in the old owner (ui) is dropped as "generated" once the pattern appears in init-provenance.json. The next run then exits 1 with "matches more than one section (ui, platform)".
   - It worked only when I wrote an exact-file pattern, `apps/web/src/proxy.ts`, in platform. I added the exclusion `!apps/web/src/proxy.*` in ui, a form init does not treat as generated.
   - Editing the section in init-provenance.json instead made init propose the old section again. The skill should say how to move a pattern. I moved `packages/tailwind-config/**` without trouble because it is a folder pattern.
2. **Statuses can be lost between runs.** The skill gives no hint that init rewrites provenance and sections.json on every run. After my edits, some patterns were rewritten into different shapes, such as `route.ts` patterns per folder. Statuses I had set earlier were lost, and the items came back in a later list. The skill should warn that a group may reappear in a different form.
3. **Confirming `biome.json` and `skills-lock.json` does not stick.** I set both to `"confirmed"`, but init writes them back as `"proposed"` every run. The review still lists "proposed: platform: 2 files" while the exit code is 0. This looks like a tool bug. The skill says to stop at exit 0, so I stopped, but an item remains in the list.
4. **The proposed-risk group is per rule, not per path.** A rule is a section and tag with many paths. The skill only allows confirm or drop of the whole rule. I could not remove just the noisy paths (`session-storage.ts`, `permissions.ts`). The list shows "29 path(s)" but evidence is one string per rule.
5. **The skill says `"status"` goes on each rule.** The security auth rule has no status field. It was not in the review list, and it still held the wrong `proxy.ts` path. The skill does not say what to do with a rule outside the list. I removed that path by hand, which goes beyond "edit only those four places".
6. **"Group by first words and ask one AskUserQuestion per group" assumes a human is available.** In this test I played the maintainer, as asked. The proposed groups of 6 sections plus 3 risk tags each have many patterns. The skill gives no rule for splitting a large group. The `proposed:` items give only the first three patterns as examples, so I had to read init-provenance.json to review the rest.
7. **The `unread code:` text.** The reason must be the human's own words, and the skill says "never write a reason yourself". I wrote them as the maintainer after reading the files, as the task asked. The skill's wording gives no way to know whether the file was actually read.
8. **No instruction for factory/ contract entries.** Some `contracts` entries in cards (api and data) hold `"status": "proposed"`. They are not in the review list, and the skill does not mention them. I left them alone.
9. **Step 4 asks for the list of changed files.** Factory/ is not a git repository here, so I could not diff. I know I touched sections.json, init-provenance.json, cards/quality.json, cards/security.json, and map/settings.json (and the cards I rewrote when confirming risk rules).
