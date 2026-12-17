# Independent review: zi-platform Phase 1 on Umami 3.5.1

Reviewer: independent agent. I did not build or run the skill. All paths below are relative to `/tmp/zi-review/umami-run` unless they start with `skill/` (= `/tmp/zi-review/skill`). The owner's answers in `architecture/data/phase-1.json` are treated as true; everything else was checked against the code.

## Verdict in one paragraph

Phase 1 produced a readable, mostly accurate picture of the main code paths, and the interview found the owner's real priorities (no lost events, privacy, cost per event, keep self-hosting simple). The owner should **not** approve it as it stands. One code "fact" is false and hides a privacy conflict with the owner's own requirement (session replay records page text by default). One problem and one conflict are based on a false reading of the code, and that false reading was put to the owner as a question. Three rendered files do not match the data, so the owner would approve files that say "no reference products" when there are three. Phase 1 also missed whole areas a design phase needs: data retention and deletion, who can write into collection and what they can forge, whether anyone would notice lost events, and what Cloud actually runs. None of these was asked or found.

---

## 1. Accuracy

**Score: 57 of 77 items correct (74%). 15 partly correct, 5 wrong.**

| Group | Checked | Correct | Partly | Wrong |
|---|---|---|---|---|
| Facts (all) | 19 | 14 | 4 | 1 |
| Problems (all) | 14 | 10 | 3 | 1 |
| Parts (today.json) | 12 | 11 | 1 | 0 |
| Connections (all) | 16 | 15 | 1 | 0 |
| Data items | 2 | 0 | 2 | 0 |
| Dependency "used" flags | 2 | 0 | 0 | 2 |
| Hosting (all) | 5 | 3 | 2 | 0 |
| Key action | 1 | 0 | 1 | 0 |
| Open questions (all) | 6 | 4 | 1 | 1 |
| **Total** | **77** | **57** | **15** | **5** |

`check_proof.js` passed all 357 pieces of evidence. That only proves each quote exists at its line. Every "wrong" item below has a quote that exists but does not support the claim.

### Facts

| ID | Claim (short) | Verdict | Where I checked | Note |
|---|---|---|---|---|
| FACT-001 | One Next.js app; dashboard and all APIs in the same process | Partly | `src/app/api/send/route.ts:23`, `src/app/(main)/App.tsx:22`, `rollup.tracker.config.js:15-16` | One codebase and one image is true. The quotes only show that a POST handler and a React component exist; they prove nothing about "same process". `COLLECT_API_HOST` and `COLLECT_API_ENDPOINT` (`rollup.tracker.config.js:15-16`) exist so that collection can be served from another host. How Cloud actually runs it was never asked. |
| FACT-002 | PostgreSQL via Prisma is main; ClickHouse when CLICKHOUSE_URL set | Correct | `prisma/schema.prisma:8`, `src/lib/db.ts:27` | |
| FACT-003 | Every analytics read and write has a PostgreSQL and a ClickHouse version | Partly | `src/queries/sql/events/getEventUsage.ts:9`, `src/queries/sql/events/getEventDataUsage.ts:9` | 76 of 78 `runQuery` files have both. The two usage queries have `[PRISMA]: notImplemented`. "Every" is false. |
| FACT-004 | Events written straight to the DB during the request unless Kafka is on | Correct | `src/queries/sql/events/saveEvent.ts:141,269-273` | |
| FACT-005 | Session id = hash of website, IP, UA, rotating salt; no cookie | Correct | `src/lib/collection-session.ts:106-111`, `src/tracker/index.ts:313` | The default rotation is **monthly** (`src/lib/crypto.ts:92`). That matters for the privacy promise and is not recorded anywhere. |
| FACT-006 | **Session replay masks all inputs and all text by default** | **Wrong** | `src/recorder/index.js:53` (`let maskLevel = 'moderate';`), `src/recorder/index.js:324-336` | Lines 328-329 are the `'strict'` case. The default is `'moderate'`, which masks inputs only, so **page text is recorded unmasked**. The settings screen also defaults to moderate (`src/app/(main)/websites/[websiteId]/settings/WebsiteReplaySettings.tsx:33`). |
| FACT-007 | Cloud mode turned on by env vars, requires ClickHouse and Redis | Partly | `scripts/check-env.js:25-26`, `package.json` scripts `build`, `build:docker`, `start:docker` | The requirement depends on `CLOUD_URL`, not `CLOUD_MODE`. `check:env` runs only in `build`, not in `build:docker` or `start:docker`, so a Docker deployment with `CLOUD_MODE` set and no ClickHouse or Redis is not stopped. |
| FACT-008 | ~50k sites, 3-4B events/month, 30-40B in 3 years | Correct | ANS-001 | |
| FACT-009 | Collection cannot go down; dashboard outages under an hour OK | Correct | ANS-002 | |
| FACT-010 | Dashboard under 2 s, a year about 5 s, realtime 10-30 s | Correct | ANS-003 | |
| FACT-011 | Reports change every couple of weeks; the tracker must stay small | Correct | ANS-004 | |
| FACT-012 | ~$20k/month; over 3x needs a good reason | Correct | ANS-005 | |
| FACT-013 | Must stay: one-server self-host on PostgreSQL, script tags, MIT, EU data in EU | Correct | ANS-006 | |
| FACT-014 | Privacy promise: no personal data by default; extras opt-in | Correct | ANS-007 | Correct as the owner's words. FACT-006 hides that the code breaks this promise for replay text (see section 2). |
| FACT-015 | Replay must stay opt-in, text and inputs masked by default | Correct (as owner words) | ANS-007 vs `src/recorder/index.js:53` | The code contradicts it, but no conflict was raised. |
| FACT-016 | US and EU are separate setups; the app does not know regions | Correct | ANS-008; no region code in `src/` | |
| FACT-017 | Closed Cloud gateway drops over-limit traffic; replay checks in the app | Correct | ANS-009, `src/app/api/record/route.ts:173` | |
| FACT-018 | Both Cloud setups use Kafka into ClickHouse | Partly | ANS-010 | The owner said "I'm fairly sure ... my engineer would know for certain". That is a guess filed as a fact. It should be an open question for the engineer. |
| FACT-019 | PostgreSQL only; MySQL dropped in v3 | Correct | ANS-012, `src/lib/prisma.ts:1` | |

### Problems

| ID | Claim (short) | Verdict | Where I checked | Note |
|---|---|---|---|---|
| PROB-001 | Kafka send errors are swallowed; collect reports success | Correct | `src/lib/kafka.ts:138-143`, `saveEvent.ts:270` | Understated. See the missed producer-init bug in section 2, item 4. |
| PROB-002 | Tracker sends once and drops on failure | Correct | `src/tracker/index.ts:511-529` | A non-2xx response is not retried either. |
| PROB-003 | Events over the Kafka limit are dropped "with only a log line" | Partly | `src/lib/kafka.ts:7,104-106`, `src/app/api/send/request-schema.ts`, `src/queries/sql/events/saveEventData.ts:76`, `src/queries/sql/replays/saveRecording.ts` | The drop is real, but `log` is the `debug` logger (`kafka.ts:7`), which is silent unless `DEBUG=umami:kafka` is set. So there is no log line by default. The stated effect ("events with large custom data") is unlikely because event fields are truncated and event data is split into one message per key. The real candidates are replay chunks (`record/route.ts:33` caps the count at 200 events but not the bytes). Confidence "high" is overstated for the stated effect. |
| PROB-004 | Kafka acks=1 | Correct | `src/lib/kafka.ts:10,115,132` | |
| PROB-005 | Collection and dashboard run in the same app | Partly | see FACT-001 | Same code and image: proven. Same servers on Cloud: a guess, never asked. |
| PROB-006 | Every query written twice; self-hosted and Cloud numbers can differ | Correct | `saveEvent.ts:68-69`; `.github/workflows/ci.yml:31-41` | Stronger than stated: CI runs only unit tests. The ClickHouse API tests (`package.json:64`, `docker-compose.test.yml`) are never run in CI. |
| PROB-007 | With a non-PostgreSQL address, queries quietly do nothing | **Wrong** | `scripts/check-db.js:16-23,45-56`, `src/lib/prisma.ts:1`, `package.json` `start:docker` | The Prisma client is built on `PrismaPg` (the PostgreSQL driver). At start-up, `check:db` connects with PrismaPg and runs `current_setting('server_version_num')`. A MySQL address fails there with "Unable to connect to the database" and `process.exit(1)`. Even with `SKIP_DB_CHECK`, `fetchWebsite` goes through Prisma (`src/lib/load.ts:12`) and throws, so collection returns 500. It is not a silent no-op. |
| PROB-008 | Query strings stored by default | Correct | `src/app/api/send/route.ts:148`, `saveEvent.ts:114,234` | `referrer_query` is stored the same way (`route.ts:190`). |
| PROB-009 | Blocking lives in two places | Correct | `send/route.ts:77`, `record/route.ts:173` | |
| PROB-010 | No limit on failed logins | Correct | `src/app/api/auth/login/route.ts:25-29` | True for the route. But in `CLOUD_MODE` the login page renders nothing (`src/app/login/page.tsx:7`) and Cloud signs in through `/sso`, so the exposure is mainly self-hosted. The owner was asked about Cloud's firewall instead. |
| PROB-011 | Tokens never expire without Redis | Correct | `login/route.ts:67`, `src/lib/jwt.ts:16-17` (no `expiresIn`) | |
| PROB-012 | Legacy tokens without `pwd` survive a password change | Correct | `src/lib/auth.ts:105-106` | |
| PROB-013 | Login token in localStorage | Partly | `src/lib/client.ts:8-9` proves it; the cited `src/lib/storage.ts:3` does not | The claim is true. The cited line picks session or local storage and does not show which one is used. |
| PROB-014 | Compose file has a fixed DB password | Correct | `docker-compose.yml:28` | Low is right: the DB port is not published. |

### Parts (today.json)

| Part | Verdict | Checked at | Note |
|---|---|---|---|
| PART-tracker-script | Correct | `rollup.tracker.config.js:7`, `src/tracker/index.ts:511` | |
| PART-recorder-script | Correct | `src/recorder/index.js:132` | |
| PART-collect-api | Correct | `src/app/api/send/route.ts:23,25` | |
| PART-batch-api | Correct | `src/app/api/batch/route.ts:2,7,34` | Up to 500 events per unauthenticated call. Not mentioned. |
| PART-record-api | Correct | `src/app/api/record/route.ts:16,217` | |
| PART-auth-api | Correct | `login/route.ts:16`, `src/lib/auth.ts:77` | The SSO path (`src/app/api/auth/sso/route.ts`, `src/app/sso/SSOPage.tsx`) is missing from today.json. |
| PART-query-layer | Correct | `src/lib/db.ts:26-27` | |
| PART-postgres | Correct | `prisma/schema.prisma:8`, `src/lib/prisma.ts:1` | |
| PART-clickhouse | Correct | `src/lib/clickhouse.ts:1` | |
| PART-kafka | Correct | `src/lib/kafka.ts:3` | The consumer that moves Kafka into ClickHouse is not in the repo, and that is not recorded. |
| PART-redis | Correct | `src/lib/redis.ts:106,109` | |
| PART-maxmind-geo | Partly | `scripts/build-geo.js:26-32`, `src/lib/detect.ts:95-110` | Without `MAXMIND_LICENSE_KEY`, the build downloads the database from a third-party GitHub mirror, not from MaxMind. At run time, location is taken first from CDN headers (`detect.ts:95-110`). |

### Connections (all 16)

| From → To | Verdict | Checked at |
|---|---|---|
| tracker → collect-api | Correct | `rollup.tracker.config.js:16`, `src/tracker/index.ts:325,511` |
| recorder → record-api | Correct | `src/recorder/index.js:132` |
| batch-api → collect-api | Correct | `src/app/api/batch/route.ts:2,34` |
| dashboard → analytics-api | Correct | `src/components/hooks/queries/useWebsiteStatsQuery.ts:31` |
| collect-api → query-layer | Correct | `send/route.ts:126,207` |
| collect-api → maxmind | Correct | `send/route.ts:91`, `detect.ts:117` (headers come first, `detect.ts:95`) |
| record-api → query-layer | Correct | `record/route.ts:217,256` |
| analytics-api → permissions | Correct | `stats/route.ts:20` |
| analytics-api → query-layer | Correct | `stats/route.ts:26` |
| auth-api → postgres | Correct | `login/route.ts:25,37` |
| auth-api → redis | Correct | `login/route.ts:64-65` |
| query-layer → postgres | Correct | `db.ts:37-38`, `saveEvent.ts:141` |
| query-layer → clickhouse | Correct | `saveEvent.ts:272` |
| query-layer → kafka | Correct | `saveEvent.ts:270` |
| mcp-package → api-client | Partly | `packages/mcp/src/server.ts:2` is `import type` only; the runtime use is at `packages/mcp/src/stdio.ts:2,57` |
| db-check-job → postgres | Correct | `scripts/check-db.js:76` |

Connections that exist in the code but are missing: collect-api → Redis/PostgreSQL website lookup that skips the query layer (`src/lib/load.ts:9-12`); Kafka → ClickHouse (outside the repo); the app → `https://i.umami.is/a.png` telemetry (`src/lib/constants.ts:24`); Cloud SSO → the app (`src/app/sso/SSOPage.tsx:16-27`); the Cloud gateway → collect-api.

### Data, dependencies, hosting, key action, open questions

| Item | Verdict | Checked at | Note |
|---|---|---|---|
| data `website_event` | Partly | `prisma/schema.prisma` model WebsiteEvent vs `prisma/migrations/01_init/migration.sql:52` | Fields come from the **first** migration (the today.json `note` says so). It misses `visit_id`, the utm_* and click-id fields, `tag`, `hostname` and the web-vitals fields. An ERD built from this is wrong. |
| data `session` | Partly | `prisma/schema.prisma:55-` | Records `subdivision1/2`; the current schema has `region` and `distinct_id`. |
| dep `postcss-preset-env` used:false | Wrong | `postcss.config.js:3-4` | Used by name in config. |
| dep `@prisma/client` used:false | Wrong | `scripts/build-prisma-client.js:14`, generated client | Needed at run time by the generated client. `rollup`, `npm-run-all`, `tsx`, `@biomejs/biome` and `@netlify/plugin-nextjs` are also used through CLI or config. `@types/node` is listed 3 times. |
| hosting: Docker image to GHCR and Docker Hub | Correct | `Dockerfile:1`, `.github/workflows/cd.yml:39` | |
| hosting: compose with PG 15 | Correct | `docker-compose.yml:4,24` | |
| hosting: Vercel, Netlify, Heroku | Correct | `vercel.json:3`, `netlify.toml:5`, `app.json:7` | The `podman/` folder is missed. |
| hosting: cloud build; CLOUD_MODE needs ClickHouse and Redis | Partly | `.github/workflows/cd-cloud.yml:3-7,25`, `scripts/check-env.js:25` | Misses that Cloud is built from the **`analytics` and `cloud` branches** with random tags. The requirement is tied to CLOUD_URL (see FACT-007). |
| hosting: CI runs lint, OpenAPI, unit tests, build | Partly | `.github/workflows/ci.yml:31-41`, `package.json:70-71` | CI runs `lint:i18n` (eloqnt), not `biome lint`. No API, e2e or ClickHouse tests run in CI. |
| ACT-001 Record a page view | Partly | steps verified at the cited lines | Every step is right, but on the path the owner says is production (Kafka), the trail stops at Kafka and the consumer is outside the repo. reader.md says to record such a break in reader-notes; it was not recorded. The trail also skips the website cache and token bypass (`send/route.ts:66-85`, `load.ts:10`). |
| Q-001 personal data conflict | Correct | `01_init/migration.sql:30`, `21_add_session_link/migration.sql:5` | It missed the biggest item: unmasked replay text. |
| Q-002 regions outside the repo | Correct | | |
| Q-003 where blocking is enforced | Correct | | |
| Q-004 Cloud uses Kafka | Correct | | It was resolved by a hedged answer (see FACT-018). |
| Q-005 login limiting outside the app | Partly | `src/app/login/page.tsx:7` | Asked about Cloud, where the login page is disabled. |
| Q-006 MySQL conflict | Wrong | `src/lib/db.test.ts:30` only tests URL-scheme parsing | Not a real conflict. The "silently runs nothing" side is false (see PROB-007). |

---

## 2. What was missed, ranked by impact on the design phases

1. **Replay records visible page text by default. This breaks the privacy promise, and the skill recorded the opposite.** `src/recorder/index.js:53` sets `maskLevel = 'moderate'`, and moderate masks inputs only (`:324-336`). The owner's requirement (ANS-007: text and inputs masked by default) and the promise ("no personal data by default") are both broken today for every replay customer. Any name, email or account page a visitor sees is stored (`saveRecording.ts`, in PostgreSQL or through Kafka). It should have been a conflict and a high-confidence problem. Instead it was FACT-006, saying the opposite.
2. **No data retention or erasure for analytics data on Cloud.** No TTL in `db/clickhouse/schema.sql` or any ClickHouse migration (grep for `TTL`: 0 hits). In cloud mode, deleting a website only soft-deletes the PostgreSQL row (`src/queries/prisma/website.ts:316-325`). "Reset" is only a date filter (`src/lib/request.ts:139-140`). Nothing in the app deletes ClickHouse rows. At 10x volume this drives storage cost (the owner's cost limit), and it bears on GDPR erasure and the EU promise. Retention was never asked.
3. **Anyone can write forged data into any site's stats, at volume.** `/api/send` and `/api/batch` need no login (`send/route.ts:25`, `batch/route.ts:11`). They accept client-supplied `ip`, `userAgent`, `browser`, `os`, `device` and `timestamp` (`src/app/api/send/request-schema.ts:96-102`, `src/lib/detect.ts:138-146`). The timestamp can be anything back to 1970 (`src/lib/schema.ts:184`). Batch takes 500 events per call (`batch/route.ts:7`), and the app has no rate limit. A supplied IP also gets past `IGNORE_IP` (`send/route.ts:102`). The owner requires "the numbers are right" and says collection cannot go down. The Reader flagged "Collect API has no login and no request limit" (`architecture/data/reader-notes.json`), and the main skill dropped it without a reason.
4. **Lost events are invisible, and one failure mode loses all events until restart.** In `src/lib/kafka.ts:147-152`, `kafka` is assigned before `await getProducer()`. If the first producer connect fails, `kafka` stays set and `producer` stays undefined, so every later `producer.send` throws and is swallowed (`:138-143`). Every event is then silently lost until the process restarts. Nothing would show it: no metrics or tracing packages (`package.json`), a heartbeat that always returns ok and checks no dependency (`src/app/api/heartbeat/route.ts:1-3`), and Kafka and Redis logging through `debug`, which is off by default. This is the owner's worst case ("losing events without anyone knowing", ANS-013), and Phase 1 recorded nothing on monitoring.
5. **What Cloud actually runs is unknown, and that was not recorded as unknown.** The Cloud image is built from the `analytics` and `cloud` branches (`.github/workflows/cd-cloud.yml:3-7`) with random tags (`:17-25`), so the code reviewed may not be the code Cloud runs, and a deployed image cannot be traced to a commit. The Kafka → ClickHouse consumer, the gateway, and the Cloud login (`/sso` receives the token in the URL, `src/app/sso/SSOPage.tsx:16-26`) are all outside this repo. Phase 1 never asked where Cloud runs: instance count, orchestration, regions, who operates it. No deployment diagram is possible, and Phase 3 step 3.10 (infrastructure) has nothing to start from.
6. **The data model is stale and the integrity rules are not recorded.** Fields were taken from first migrations, not `prisma/schema.prisma` (see the data rows above). `relationMode = "prisma"` (`prisma/schema.prisma:9`) means PostgreSQL has no foreign keys; integrity lives only in app code. The PostgreSQL event write, event data write and revenue write are separate awaits with no transaction (`saveEvent.ts:141-173`). Phase 3 ERD and migration rules (R16, R20) would rest on wrong data.
7. **The ClickHouse path, which is what Cloud runs, is untested in CI.** `ci.yml:31-41` runs unit tests only. `test:api:clickhouse` (`package.json:64`) and Playwright never run. ClickHouse migrations are hand-run SQL files with no runner (nothing references `db/clickhouse/migrations`). The Reader's "about 1,090 source files have no test" was also dropped.
8. **One secret does too many jobs, and privacy defaults are unexamined.** `secret()` signs auth, share and cache tokens and also seeds every session and visit id (`src/lib/crypto.ts:57-63`). Rotating `APP_SECRET` logs everyone out and breaks session continuity in analytics. The salt rotates monthly by default (`crypto.ts:92`), so a visitor can be linked within one site for up to a month. Self-hosted instances send telemetry to `i.umami.is` unless opted out (`src/app/api/scripts/telemetry/route.ts:4-8`, `constants.ts:24`). All three bear on "privacy is the whole product".
9. **Blocking can lag by up to a day.** The collect API skips the website lookup when the client sends a cache token (`send/route.ts:66-85`), and the website record is cached in Redis for 86,400 s (`src/lib/load.ts:10`). Deleted or blocked sites can keep collecting until the cache expires. This is directly relevant to WISH-003 (one place for blocking).
10. **Dependency "used" flags are wrong for config and CLI packages** (section 1). R15 enforcement in Phase 4 would raise false alarms or propose removing needed packages.

---

## 3. Process problems

1. **The rendered files do not match the data.** `node skill/scripts/render.js check` fails on `project-overview.md` (ANS-013 missing), `reference-platforms.md` (says "_None._" although the data has Plausible, Linear and Stripe) and `initial-assessment.md` (PROB-001 evidence differs). Cause: ANS-013 (round 5) and the PROB-001 evidence were added after steps 1.6 and 1.8 had passed, and the runner renders only when a step passes (`skill/scripts/runner.js:452-455`). `approve` re-runs the data checks but neither re-renders nor runs `render.js check` (`runner.js:518-522`), so the owner would lock stale files. This breaks D4 and R18.
2. **Data was changed after its step passed, without `reject`.** `architecture/.state/progress.json` shows step 1.11 reached at 23:13:28. ANS-013 and the products list were added later. Reference products, a diagram box of step 1.6, were asked last, after the owner had evidently seen the problems (ANS-013 mentions "The Kafka one").
3. **The proof check proves that a quote exists, not that it supports the claim.** FACT-006, PROB-007, Q-006 and PROB-013 all passed `check_proof.js`. R30's planted mistake ("a claim that cites a line that does not say it") is caught only when the line is missing, not when it means something else. That is the case that happened here.
4. **False code claims were put to the owner as questions.** The ANS-012 question asserts "with a MySQL address the app would quietly save nothing" (false, see PROB-007), and the owner then asked for a fix (WISH-004). The ANS-011 question asks about Cloud's firewall, although the code shows Cloud does not use this login page (`src/app/login/page.tsx:7`). Both ask about what the code can answer, and the first misleads the owner.
5. **Owner statements about today's behaviour were not checked against the code.** "Text and inputs should be masked by default" (ANS-007) was filed as FACT-015 next to a false code fact, with no conflict raised. The reference says code beats belief (`skill/references/phase-1-discover.md`, step 1.7), but nothing forces the comparison.
6. **A guess was recorded as a fact.** FACT-018 keeps "fairly sure" and "my engineer would know for certain" but sits in `facts`. The summary then states it as certain ("each sending events through Kafka into ClickHouse").
7. **Reader findings were dropped silently.** `reader-notes.json` problems "Collect API has no login and no request limit" and "About 1,090 source files have no test" appear nowhere in `problems`, and no reason was recorded.
8. **The three-question limit was met on paper only.** The runner counts answer entries per round. The questions contain 7 question marks in round 1, 5 in round 2 and 6 in round 3.
9. **Vague answers were not turned into numbers.** "A few minutes now and then is okay. An hour is bad" (ANS-002) has no frequency and no maximum. No number was asked for how much data loss is acceptable, although the owner called loss "the real problem". The reference says "A vague answer needs a number".
10. **Design started in Phase 1.** "Is it the one place where blocking should happen?" (ANS-009) asks for a design decision. "Or should the promise read differently?" (ANS-007) nudges the owner to change the requirement to fit the code rather than record a conflict. The owner's reply ("I want to read whatever you propose") shows it was taken as a design offer.
11. **Topics answered from code skip the owner's view.** `main_jobs` is `from_code`: it lists features, but the owner never said which jobs matter most (is replay core? MCP?). `private_data` stayed `from_code` even after the owner redefined it in ANS-007.
12. **The summary is not a complete picture.** Under "Still unknown" it lists only login limiting. It omits the engineer confirmation, Cloud infrastructure, the Kafka consumer, the Cloud branch and retention, none of which was asked. It inherits the FACT-006 and PROB-007 errors by omission. The length (336 words) is fine.
13. **The Reader was shallow for 2,204 files.** The Reader step took about 3 minutes (progress.json 23:04:22 → 23:07:18). It took data fields from first migrations and recorded no trail break at Kafka.

**Would the owner be well served approving as is? No.** A senior architect would want these before design: (a) FACT-006, PROB-007 and Q-006 corrected, with replay text masking raised as a conflict and a high problem; (b) the .md files re-rendered; (c) answers on retention and deletion, Cloud deployment (where, how many, which branch, who runs the consumer), and monitoring today, meaning how they would know events were lost; (d) collection abuse and forged data listed as problems; (e) the data model rebuilt from the current schema; (f) FACT-018 confirmed by the engineer.

---

## 4. Changes to the skill so these gaps cannot recur

Some of these add a field, a check or a file. PLAN section 1 rule 6 means anything that adds or renames a file needs an approved change-log entry first. Those are marked "(plan change)".

| # | File | Change | How to test |
|---|---|---|---|
| 1 | `skill/scripts/runner.js` (`approve`, `runCheck` at 1.10 and 1.11) | Before `confirmByOwner`, call `render.renderPhase1` and then the render `check`, and refuse approval if any file differs. Also run the render check in `summary_ready`. | Edit `phase-1.json` after 1.6 passes (add an answer), go to 1.11, run `approve`: it must refuse and name the file. |
| 2 | `skill/scripts/runner.js` (`saveProgress`/`runCheck`) | On each pass, store a hash of `phase-1.json` and `today.json` per step. On `check` at a later step, if the data changed since an earlier step passed, send the run back to the earliest affected step (1.6 for answers or products, 1.7 for facts, 1.8 for problems). | Replay this run: adding ANS-013 at 1.11 must send the run back to 1.6 and re-render. |
| 3 | `skill/scripts/check_proof.js` + new `skill/agents/verifier.md` (plan change) | Add a support check. For every fact, problem, part and connection, a fresh agent that did not write it gets the claim plus ±15 lines around each cited line and answers supported, partly or not. Save the verdicts to `architecture/data/verification.json`; step 1.9 fails on any "not". Show the context in proof output. | Fixture project: a recorder with a `strict` branch masking text and a `moderate` default. Plant the claim "replay masks all text by default" citing the strict line. Step 1.9 must fail. Re-run on Umami: FACT-006 and PROB-007 must fail. |
| 4 | `skill/references/phase-1-discover.md` step 1.7 + `runner.js` `sorted` | (a) Every owner statement about current behaviour ("we don't store", "is masked", "is the same") must be paired with code evidence or raised as a conflict; add `claims_today: true` on such facts and require code evidence too. (b) Hedge words in an owner quote used as fact evidence ("fairly sure", "I think", "probably", "would know", "not sure") make the check fail: file it as a `guess`. | Fixture answer "I'm fairly sure X" cited by a fact → `sorted` fails. An owner fact "text is masked by default" with no code evidence → fails. |
| 5 | `skill/schemas/phase-1.json` + `runner.js` `problems_listed` | Add `dismissed_reader_items: [{ title, reason }]`. Every `reader-notes.json` `problems_seen` title must match a problem or a dismissed item with a reason. | Delete PROB-010 from this run's data → check must fail and name the Reader item. |
| 6 | `skill/agents/reader.md` ("How to work" and "What you write") | Add required coverage beyond the five scans, each answered with evidence or "none found, searched X": data lifecycle (TTL, retention, deletion per store); public write endpoints (auth, rate limits, which fields the client controls); failure handling for each outside service (connect failure, retry, what the caller sees); observability (metrics, logs at default level, health checks that touch dependencies); build provenance (which branch and tag each environment ships); secrets and what each one keys. Require data fields from the current schema (`schema.prisma` or the final state), not first migrations, and require a `reader-notes` break entry wherever the key action leaves the repo. | Re-run on Umami: today.json/reader-notes must contain the ClickHouse no-TTL finding, client-supplied ip/timestamp, the heartbeat that checks nothing, `cd-cloud.yml` branches, and a Kafka trail break. Add a check in `runner.js` `today_valid` that each coverage key is present. |
| 7 | `skill/references/phase-1-discover.md` step 1.6 + `runner.js` `topics_covered` | Inside existing topics (no new topic): `private_data` must cover how long data is kept and how it is deleted; `if_it_is_down` must have a number for maximum downtime, how often, and acceptable data loss; for existing projects, add a required "where each environment runs and from which branch" question when the code shows more than one deploy target. Count `?` in each question toward the 3-per-round limit. | `topics_covered` fails when `if_it_is_down` has no digit for duration and loss; fails on a round with more than 3 `?`; on Umami, fails until retention is answered. |
| 8 | `skill/references/phase-1-discover.md` steps 1.5 and 1.6 | A question that states what the code does must cite a fact or Reader item that passed the support check (#3), recorded as `based_on` on the answer. Before asking, check that the code cannot answer it (for example, the CLOUD_MODE login page). Ban "should it be", "is it the place where" and "should the promise read differently" wording in Phase 1 questions. | Schema: `owner_answers[].based_on` required when the question names code behaviour. Fixture: a question citing a failed claim → check fails. |
| 9 | `skill/scripts/inspect_project.js` (map) | Mark a package as used if it is named in config files (`postcss.config.*`, `netlify.toml`, `*.config.*`), as a bin in `package.json` scripts, or as a runtime peer of generated code. Merge duplicate names across workspaces. | On Umami: `postcss-preset-env`, `rollup`, `tsx`, `npm-run-all` and `@prisma/client` come out `used: true`; `@types/node` appears once per workspace with its path. |
| 10 | `skill/references/phase-1-discover.md` step 1.10 + `runner.js` `summary_ready` | The summary must name every high-confidence problem ID, every `unknown` question, every fact with hedged evidence, and a "not yet known" line for every coverage key from #6 the Reader marked outside the repo. | Remove PROB-001 from the summary → check fails. On Umami, "Kafka consumer outside repo" and "Cloud branch" must appear. |
| 11 | `skill/scripts/runner.js` `topics_covered` | Step 1.6 does not pass until `reference_platforms` is filled or the owner said none (an owner answer cited). Products are asked in 1.6 as the diagram shows, not after the problems. | A run reaching 1.7 with an empty `reference_platforms` and no "none" answer → fails. |

Test harness note: rather than leave every case to a live Umami run, add the Umami cases above to `evals/existing-project.json` as planted items: the replay default, PROB-007, the dropped Reader item, the stale render and the hedged fact. The Stage 2 "Done when" would then cover them.
