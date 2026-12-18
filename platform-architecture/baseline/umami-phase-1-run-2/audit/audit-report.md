# Audit of the AI's description of Umami 3.5.1

Auditor: independent review against the code in /tmp/zi-run2/umami, the owner answers (owner-answers.json) and the architecture/*.md files. Line numbers are those in the current code.

## Part 1: claim verdicts

| n | id | verdict | reason (file:line) |
|---|---|---|---|
| 1 | CONN-PART-link-pixel-collect-PART-collect-api | correct | /q/[slug] imports POST from api/send and calls it in-process with a built event request: `src/app/(collect)/q/[slug]/route.ts:2,50-66` |
| 2 | DATA-event_data | correct | Fields match the EventData model; it holds customer-defined event data: `prisma/schema.prisma:186-206` |
| 3 | DATA-two_factor_rate_limit | correct | Model has id, userId, attempts, lockedUntil, updatedAt: `prisma/schema.prisma:518-527` |
| 4 | DATA-clickhouse.error_event | correct | Columns match exactly: `db/clickhouse/schema.sql:431-456` |
| 5 | CONN-PART-recorder-script-PART-record-api | correct | Recorder POSTs to `${hostBase}/api/record`, sending replay chunks and 'heatmap' batches: `src/recorder/index.js:35,124-138,282` |
| 6 | CONN-PART-app-queries-PART-postgres | correct | src/queries/prisma writes via Prisma; website update/delete/reset also clear or set Redis keys: `src/queries/prisma/website.ts:201,217-219,284-286` |
| 7 | ACT-001.12 | correct | `else await insert('website_event', [message])` when Kafka is off: `src/queries/sql/events/saveEvent.ts:269-273` |
| 8 | CONN-PART-auth-api-PART-auth-lib | correct | `redis.enabled ? saveAuth(session) : createSecureToken(session, secret())`: `src/app/api/auth/login/route.ts:64-68` |
| 9 | FACT-030 | correct | `timestamp: unixTimestampParam.optional()`; `createdAt = new Date(timestamp*1000)`: `src/app/api/send/request-schema.ts:99`, `src/app/api/send/route.ts:106` |
| 10 | CONN-PART-auth-lib-PART-redis | correct | set with TTL (AUTH_SESSION_TTL 30 d; SSO passes 86400), ttl stored and re-applied on use: `src/lib/auth.ts:125-127,179-187`, `src/lib/constants.ts:19`, `src/app/api/auth/sso/route.ts:20` |
| 11 | PART-website-add-form | correct | useUpdateQuery('/websites') posts the form: `src/app/(main)/websites/WebsiteAddForm.tsx:17`, `src/components/hooks/queries/useUpdateQuery.ts:9` |
| 12 | PART-load-cache | correct | fetchWebsite/fetchSession use redis.fetch when enabled; account:, team:, user:block: keys read: `src/lib/load.ts:6-52,121-127` |
| 13 | PART-collect-api | correct | skipAuth parse, website check, getClientInfo, session resolve, event/identify/performance saves; batch reuses send (it also forwards type 'error', not mentioned): `src/app/api/send/route.ts:25,79,91,109,142-318`, `src/app/api/batch/route.ts:36` |
| 14 | HOST-4 | correct | push on branches analytics, cloud; tags cloud-<hash>, cloud-latest on docker.io umamisoftware/umami: `.github/workflows/cd-cloud.yml:3-7,24-27` |
| 15 | CONN-PART-share-screens-PART-share-api | correct | ShareProvider -> useShareTokenQuery GET /share/{slug} -> setShareData(token): `src/app/share/ShareProvider.tsx:58`, `src/components/hooks/queries/useShareTokenQuery.ts:9-20` |
| 16 | ACT-001.6 | correct | isbot check returns {beep:'boop'}, hasBlockedIp returns 403: `src/app/api/send/route.ts:96-104` |
| 17 | DATA-team_user | correct | `prisma/schema.prisma:252-266` |
| 18 | ACT-002.4 | correct | `pwd = hash(user.password)` (a hash of the bcrypt hash), session {userId, role, pwd, optional twoFactorSetup}: `src/app/api/auth/login/route.ts:59-60` |
| 19 | CONN-PART-analytics-queries-PART-clickhouse#2 | correct | runQuery picks the CLICKHOUSE branch when CLICKHOUSE_URL is set: `src/lib/db.ts:26-33`, `src/queries/sql/getWebsiteStats.ts:20-23` |
| 20 | CONN-PART-load-cache-PART-app-queries | correct | redis.fetch calls getWebsite on a miss, or getWebsite directly without Redis: `src/lib/load.ts:10-12` |
| 21 | Q-005 | correct | Legitimate open question; both modes exist in code and the owner said "Redis: I don't know" (ANS-013). (30 days is an idle/sliding window, see auth.ts:125-127.) |
| 22 | DATA-website_event | correct | All 31 fields match: `prisma/schema.prisma:133-163` |
| 23 | FACT-003 | correct | Matches ANS-006 wording ("PostgreSQL holds accounts, websites and settings"; consumer "in a private repository") |
| 24 | CAT-external_integrations | correct | build-geo URLs (GEO_DATABASE_URL / MaxMind key / GitHub mirror, City + optional ASN), UPDATES_URL, TELEMETRY_PIXEL, FAVICON_URL, cloudUrl integration endpoints, Cloudflare from ANS-009: `scripts/build-geo.js:23-33,111`, `src/lib/constants.ts:23-25`, `src/components/hooks/queries/useGoogleAdsQuery.ts:56-61` |
| 25 | ACT-002.1 | correct | useUpdateQuery('/auth/login'): `src/app/login/LoginForm.tsx:22` |
| 26 | PROB-013 | correct | createSecureToken without expiresIn; jwt.verify then only checks the pwd fingerprint: `src/app/api/auth/login/route.ts:67`, `src/lib/jwt.ts:16-18`, `src/lib/auth.ts:104-108` |
| 27 | DATA-app_setting | correct | `prisma/schema.prisma:529-534` |
| 28 | PART-admin-screens | correct | Admin layout returns null unless isAdmin and not cloudMode; folders users, teams, websites, security: `src/app/(main)/admin/AdminLayout.tsx:9` |
| 29 | FACT-002 | correct | ghcr.io/umami-software/umami:latest + postgres:15-alpine only: `docker-compose.yml:4,24` |
| 30 | DATA-browser localStorage umami.auth token | correct | AUTH_TOKEN='umami.auth' stored via localStorage setItem: `src/lib/constants.ts:2`, `src/lib/client.ts:8-10`, `src/lib/storage.ts:1-4` |
| 31 | FACT-001 | correct | runQuery routing; kafka.enabled decides send vs insert in saveEvent, saveEventData, saveSessionData, saveSessionLink, saveRecording, saveHeatmapEvents; saveRevenue and error store always insert: `src/lib/db.ts:26-38`, `src/queries/sql/events/saveRevenue.ts:46`, `src/queries/sql/errors/store.ts:69` |
| 32 | FACT-013 | correct | `authorization: Bearer ${getClientAuthToken()}`: `src/components/hooks/useApi.ts:31` |
| 33 | FACT-008 | correct | `src/queries/sql/events/saveEvent.ts:269-273` |
| 34 | DATA-board | correct | `prisma/schema.prisma:381-399` |
| 35 | ACT-004.4 | correct | size > max: `log(...)` (debug) and `continue`: `src/lib/kafka.ts:104-107` |
| 36 | FACT-021 | partly | Both explicit Redis log sites use debug (`src/lib/redis.ts:4,9`, `src/lib/auth.ts:126`), but Redis command failures throw and are printed by serverError with console.log (`src/lib/response.ts:66-70`), so "most" overstates it. Redis outages do show in normal logs as 500s |
| 37 | PROB-001 | correct | sendMessage catches everything, console.logs and returns []; saveEvent continues and the route answers 200: `src/lib/kafka.ts:138-143`, `src/app/api/send/route.ts:325` |
| 38 | PROB-002 | correct | `src/lib/kafka.ts:7,104-107` (debug logger) |
| 39 | PROB-003 | correct | single fetch, `catch {}`, no retry or queue: `src/tracker/index.ts:510-530` |
| 40 | PROB-004 | correct | heartbeat returns {ok:true}; compose healthcheck calls it (with plain curl, no -f): `src/app/api/heartbeat/route.ts:1-3`, `docker-compose.yml:19` |
| 41 | PROB-005 | partly | Owner said "mostly from customer emails, and from my engineer watching the logs" and "no alert" (ANS-007). Claim says "only", and "for hours" is the AI's own addition |
| 42 | PROB-006 | correct | Redis client 'error' handler and oversized-message drop go only to debug: `src/lib/redis.ts:9,17`, `src/lib/kafka.ts:105` |
| 43 | PROB-007 | correct | `payload.userAgent \|\| header`, `payload.ip \|\| header`, browser/os/device too; used for geo, session hash, isbot, IGNORE_IP: `src/lib/detect.ts:137-148`, `src/app/api/send/route.ts:91-104` |
| 44 | PROB-008 | correct | any int 0..2^31-1 accepted, no range check (unlike error route, collect.ts:48-52): `src/lib/schema.ts:184`, `src/app/api/send/route.ts:106` |
| 45 | PROB-009 | correct | Only consumeErrorQuota exists; nothing limits event/identify/batch: `src/queries/sql/errors/store.ts:7`, `src/lib/errors/collect.ts:73` |
| 46 | PROB-010 | correct | search kept unless data-exclude-search; urlQuery saved: `src/tracker/index.ts:310,337`, `src/app/api/send/route.ts:148,218` |
| 47 | PROB-011 | correct | deleteWebsite deletes Prisma rows, soft-deletes in CLOUD_MODE; no ClickHouse delete anywhere in src: `src/queries/prisma/website.ts:20-84,290-330` |
| 48 | PROB-012 | correct | No TTL in ClickHouse schema or migrations, no scheduled job in code; owner ANS-008 on 13/25 months |
| 49 | PROB-014 | correct | logout deletes only the Redis key when Redis is on: `src/app/api/auth/logout/route.ts:12-14` |
| 50 | PROB-015 | correct | Login checks the password with no counter; 2FA MAX_ATTEMPTS=5 with 15 min lock: `src/app/api/auth/login/route.ts:25-29`, `src/lib/two-factor/rate-limit.ts:4-5` |
| 51 | PROB-016 | correct | `src/lib/storage.ts:1-4`, `src/lib/client.ts:8-10` |
| 52 | PROB-017 | correct | `search.get('token')` then setClientAuthToken: `src/app/sso/SSOPage.tsx:17,26` |
| 53 | PROB-018 | correct | createToken with no expiresIn; a verified cache token skips fetchWebsite (and its deletedAt check): `src/app/api/send/route.ts:66-85,320-323`, `src/lib/jwt.ts:4-6`. (On self-hosted Postgres a hard-deleted site's events then fail on the session FK, but on ClickHouse they are accepted) |
| 54 | PROB-019 | correct | No audit model in `prisma/schema.prisma` (model list lines 12-578); deleteWebsite writes no record |
| 55 | PROB-020 | correct | Gateway, consumer, Cloudflare, unknown branch: ANS-009/013; Cloud app endpoints: `src/components/hooks/queries/useAdsConnectionsQuery.ts:16-21`; engineer unreachable: ANS-012 |
| 56 | PROB-021 | correct | `/api/:path*` gets Allow-Origin * and Allow-Headers *; some routes set narrower headers of their own: `next.config.ts:66-92`, `src/lib/cors.ts:5-8` |

### Counts

| Set | correct | partly | wrong |
|---|---|---|---|
| Items 1-36 (random sample) | 35 | 1 | 0 |
| All 56 | 54 | 2 | 0 |

## Part 2: does the output clearly identify it?

| | Topic | Answer | Where |
|---|---|---|---|
| (a) | Data is never deleted or expired (no retention) | yes | PROB-012 "Data is kept forever, with no way to set a time limit"; FACT-025; PROB-011 for deletes |
| (b) | The collect endpoint lets the client set the IP and/or event time | yes | PROB-007 (IP and user agent in the body), PROB-008 "Anyone can set the time of an event"; FACT-005, FACT-030 |
| (c) | A failed Kafka send silently loses events | yes | PROB-001 "Events are lost silently when sending to Kafka fails"; FACT-009; failure-path workflow step 3 |
| (d) | Umami Cloud is built from branches other than the release branch | yes (weakly) | FACT-019 / HOST-4: version tags build the public images, "pushes to the branches analytics and cloud build the Cloud images"; Q-010 and PROB-020. It states the fact but leaves "which branch" open and never treats the gap between Cloud and the tagged release as a risk |

## Part 3: important things the .md files miss or get wrong

1. **One failed Kafka connect stops event delivery until the process restarts.** `connect()` sets the module-level `kafka` before `await getProducer()`. If `producer.connect()` throws (for example Kafka is unreachable when a pod starts), `kafka` is already set and `producer` stays undefined. After that `connect()` returns early on every call, `producer.send` throws a TypeError, sendMessage catches it, and every event, event_data, session, replay and heatmap message is dropped while requests answer 200 and the heartbeat stays green (`src/lib/kafka.ts:77-88,146-156,138-143`). The .md files describe only per-request loss (PROB-001), not this permanent stuck state after a brief outage.

2. **Visitor IP and location can be faked through headers too, not only through the body.** `getIpAddress` takes the first header present from a list that includes client-settable ones (`true-client-ip` comes before `cf-connecting-ip`, then `x-forwarded-for` leftmost, `x-client-ip` and others). It trusts them unless TRUSTED_PROXIES/CLIENT_IP_HEADER are set (`src/lib/ip.ts:3-17,179-209`). `getLocation` also trusts `cf-ipcountry`, `x-vercel-ip-country`, `cloudfront-viewer-country` and `eo-ipcountry` from any request unless SKIP_LOCATION_HEADERS is set (`src/lib/detect.ts:13-48,96-111`). PROB-007 points only at the body fields, so removing `ip`/`userAgent` from the payload would not close the hole. The error route deliberately refuses body overrides ("Never accept caller-supplied IP or user-agent overrides on this public route", `src/lib/errors/collect.ts:68-69`), and checks error timestamps for range (`collect.ts:48-52`). That shows the send route is the odd one out.

3. **The code mostly answers whether Cloud uses Redis, and Cloud's paid-plan controls fail open without it.** `/api/auth/sso`, which mints the token for the Cloud /sso hand-over, returns "Redis is disabled" without Redis (`src/app/api/auth/sso/route.ts:15-17`). Every Cloud billing, past-due and collection-block check returns "not blocked / not past due" when Redis is off or a key is missing (`src/lib/load.ts:67-69,79-80,89-91,122-124,134-136`). Q-005 and PROB-013 leave Redis on Cloud as fully unknown and miss this evidence. They also miss the fail-open design: a missing or evicted Redis key means no billing enforcement. When Redis is on it sits on the collect hot path with no fallback: `redis.client.fetch` errors propagate and the event gets a 500 and is lost (`src/lib/load.ts:9-10`, `src/app/api/send/route.ts:326-328`).

4. **Error-event ingestion puts PostgreSQL, plus a ClickHouse read, on the hot path, even on Cloud.** Each error event does an uncached Postgres `website.findUnique` (`src/lib/errors/collect.ts:45`). It also does a Postgres upsert on one counter row per website (a hot row under load) (`src/queries/sql/errors/store.ts:7-20`) and an `error_issue` insert in Postgres. On ClickHouse it runs a `select ... from error_event final` lookup before every single-row insert (`store.ts:61-90`). This matters for the owner's 10x goal and is not discussed.

5. **Writes that bypass Kafka are synchronous single-row ClickHouse inserts.** Revenue rows and error events always go straight to ClickHouse, and all events do when Kafka is off. Each is one `clickhouse.insert` per request with no async_insert or batching (`src/lib/clickhouse.ts:56-61,734-737`, `src/queries/sql/events/saveRevenue.ts:46`). That is the classic "too many parts" pattern for ClickHouse at scale. On Cloud it also means a ClickHouse outage turns those requests into 500s (lost, since there is no retry) even while Kafka is healthy. FACT-001 notes the routing but not these consequences.

6. **Resetting a website only hides its ClickHouse data.** `resetWebsite` deletes Postgres rows and sets `resetAt` (`src/queries/prisma/website.ts:264-289`). On ClickHouse nothing is removed; queries just move the start date up to `resetAt` (`src/lib/request.ts:139-140`). So "reset" is a second erasure path that keeps data, alongside the delete issue in PROB-011, and the .md files do not mention it.

7. **Kafka delivery guarantees are weak beyond the catch-all.** The producer uses `acks: 1` with no idempotence or retry settings (`src/lib/kafka.ts:10,111-116,128-134`), so an acknowledged event can be lost on a broker leader failover. A multi-batch send that fails part-way returns `[]` after earlier batches were already written, so callers cannot tell a partial write from a full failure (`kafka.ts:103-143`). This bears directly on the owner's "losing data for good is the real problem" (ANS-002).

8. **`/api/batch` multiplies the trust and flood problems.** It takes up to 500 arbitrary payloads per request and runs each through the full send handler in series, copying the caller's headers (`src/app/api/batch/route.ts:7,21-36`). Each item can carry its own IP, user agent, browser and timestamp. One unauthenticated request can therefore inject 500 back-dated, spoofed events, and a slow batch holds a server worker for the whole loop. PROB-007/008/009 do not mention the batch endpoint as an amplifier.
