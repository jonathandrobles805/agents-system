<!-- Made by zi-platform render.js from today.json and map.json. Do not edit by hand: change the data and render again. -->

# What exists today

umami. Everything here is proven by the code; each row names the file and line.

The map covers 2204 files and 105 packages.

## Parts

| ID | Name | Kind | Job | Proof |
|---|---|---|---|---|
| PART-tracker-script | Tracker script (script.js) | library | Runs on the customer's web pages; sends page views, custom events, identify calls and performance data to the collect endpoint and keeps the returned cache token. | `src/tracker/index.ts:511`, `rollup.tracker.config.js:16` |
| PART-recorder-script | Session recorder script | library | Runs on the customer's web pages when replay or heatmaps are enabled; sends recorded DOM events and click/scroll events to /api/record. | `src/recorder/index.js:35`, `src/recorder/index.js:132` |
| PART-login-screen | Login and two-factor screens | screen | Takes username and password, calls /api/auth/login, stores the returned token in localStorage, or moves to the 2FA step with a partial token in sessionStorage. | `src/app/login/LoginForm.tsx:22`, `src/app/login/LoginForm.tsx:32`, `src/app/login/LoginForm.tsx:28`, `src/lib/client.ts:9`, `src/lib/storage.ts:3` |
| PART-dashboard-screens | Signed-in dashboard (websites, reports, boards, links, pixels, teams, settings) | screen | React screens for viewing analytics and managing websites, teams, boards, links and pixels; calls made through useApi carry the bearer token, while the Google Ads, Search Console and ads-connection queries call the Cloud URL (or, when it is not set, the page's own origin) without it. | `src/app/(main)/websites/[websiteId]/WebsiteMetricsBar.tsx:28`, `src/components/hooks/useApi.ts:31`, `src/components/hooks/queries/useWebsiteStatsQuery.ts:31`, `src/components/hooks/queries/useGoogleAdsQuery.ts:100`, `src/components/hooks/queries/useGoogleAdsQuery.ts:59`, `src/components/hooks/queries/useAdsConnectionsQuery.ts:19`, `src/components/hooks/queries/useSearchConsoleQuery.ts:29`, `src/components/hooks/queries/useSearchConsoleQuery.ts:57` |
| PART-website-add-form | Add website form | screen | Form that creates a website by posting to /api/websites. | `src/app/(main)/websites/WebsiteAddForm.tsx:17` |
| PART-admin-screens | Admin screens | screen | Lists of users, teams and websites, plus an admin security page, shown only to admins and hidden in Cloud mode. | `src/app/(main)/admin/teams/AdminTeamsTable.tsx:44`, `src/app/(main)/admin/AdminLayout.tsx:9` |
| PART-share-screens | Public share pages | screen | Public dashboards reached by a share slug, reusing the dashboard pages; share tokens are accepted only by the view checks, not by the update checks. | `src/app/share/[slug]/[[...path]]/SharePage.tsx:5`, `src/app/share/ShareProvider.tsx:78`, `src/permissions/website.ts:14`, `src/permissions/website.ts:151` |
| PART-cloud-integration-screens | Google Ads and Search Console screens | screen | Show Google Ads and Search Console data; the data is fetched from the Umami Cloud app, not from this code. | `src/components/hooks/queries/useGoogleAdsQuery.ts:55`, `src/app/(main)/websites/[websiteId]/google-ads/GoogleAdsPage.tsx:39` |
| PART-collect-api | Collect API (/api/send, /api/batch) | api | Public endpoint with no sign-in: validates the payload, checks the website, works out the client info and session, and saves events, identify data and performance data. | `src/app/api/send/route.ts:25`, `src/app/api/send/route.ts:207`, `src/app/api/batch/route.ts:36` |
| PART-record-api | Record API (/api/record) | api | Public endpoint with no sign-in that saves session replay chunks and heatmap events. | `src/app/api/record/route.ts:121`, `src/app/api/record/route.ts:217`, `src/app/api/record/route.ts:256` |
| PART-link-pixel-collect | Short link and pixel endpoints (/q/[slug], /p/[slug]) | api | Public endpoints that look up a link or pixel by slug, record a hit through the collect API, then redirect or return the pixel. | `src/app/(collect)/q/[slug]/route.ts:4`, `src/app/(collect)/q/[slug]/route.ts:66`, `src/app/(collect)/p/[slug]/route.ts:62` |
| PART-auth-api | Auth API (/api/auth/*) | api | Login with username and password, logout, token verify, SSO and subscription lookups. | `src/app/api/auth/login/route.ts:27`, `src/app/api/auth/logout/route.ts:13`, `src/app/api/auth/verify/route.ts:6`, `src/app/api/auth/sso/route.ts:8`, `src/app/api/auth/subscription/route.ts:13` |
| PART-2fa-api | Two-factor API (/api/2fa/*, /api/admin/*/2fa) | api | The /api/2fa/* routes report the status of, set up (initiate, confirm, cancel), verify and disable TOTP two-factor sign-in, and verify swaps the partial token for a session token. The /api/admin/*/2fa routes turn the two-factor requirement on or off, and for one user also read the two-factor status and reset the enrollment. In CLOUD_MODE the two-factor routes answer not found, except /api/2fa/status, which reports two-factor as off. | `src/app/api/2fa/verify/route.ts:38`, `src/app/api/2fa/verify/route.ts:39`, `src/app/api/2fa/verify/route.ts:141`, `src/app/api/2fa/verify/route.ts:143`, `src/app/api/admin/2fa/global/route.ts:33`, `src/app/api/admin/users/[userId]/2fa/route.ts:9`, `src/app/api/admin/users/[userId]/2fa/route.ts:60`, `src/app/api/2fa/status/route.ts:7`, `src/app/api/2fa/setup/initiate/route.ts:16`, `src/app/api/2fa/setup/confirm/route.ts:15`, `src/app/api/2fa/setup/cancel/route.ts:5`, `src/app/api/2fa/disable/route.ts:16`, `src/app/api/2fa/verify/route.ts:24`, `src/app/api/2fa/status/route.ts:14`, `src/app/api/2fa/status/route.ts:16` |
| PART-websites-api | Websites API (/api/websites, /api/websites/[websiteId]) | api | Lists the signed-in user's websites (and team websites when includeTeams is set), creates, updates, resets, transfers and deletes websites. | `src/app/api/websites/route.ts:80`, `src/app/api/websites/[websiteId]/route.ts:125`, `src/app/api/websites/route.ts:24`, `src/app/api/websites/[websiteId]/reset/route.ts:6`, `src/app/api/websites/[websiteId]/transfer/route.ts:7`, `src/app/api/websites/[websiteId]/route.ts:39`, `src/app/api/websites/[websiteId]/route.ts:52` |
| PART-analytics-api | Analytics read APIs (/api/websites/[websiteId]/...) | api | Reads of stats and other analytics for one website under /api/websites/[websiteId]/. Signed-in users with access can read them; most reads also accept a share token that includes the website and allows the section, but some (such as export, heatmaps and replays) accept only a signed-in user. | `src/app/api/websites/[websiteId]/stats/route.ts:20`, `src/app/api/websites/[websiteId]/stats/route.ts:26`, `src/permissions/share.ts:61`, `src/permissions/share.ts:127`, `src/app/api/websites/[websiteId]/export/route.ts:25` |
| PART-account-api | Users, teams, me, admin, boards, links, pixels, reports and API key APIs | api | Signed-in management of users, teams and memberships, boards, short links, pixels and personal API keys, and saved reports through the older compat report routes and the newer funnel and goal routes. | `src/app/api/teams/route.ts:32`, `src/app/api/users/route.ts:11`, `src/app/(compat)/compat/api/reports/route.ts:12`, `src/app/api/me/api-keys/route.ts:22`, `next.config.ts:242`, `src/app/api/boards/route.ts:35`, `src/app/api/links/route.ts:33`, `src/app/api/pixels/route.ts:30`, `src/app/api/websites/[websiteId]/funnels/route.ts:30`, `src/app/api/websites/[websiteId]/goals/route.ts:30` |
| PART-share-api | Share API (/api/share/*) | api | Resolves a public share slug and mints a share token for the share pages; signed-in users also create, update and delete shares. | `src/app/api/share/[slug]/route.ts:119`, `src/app/api/share/[slug]/route.ts:167`, `src/app/api/share/route.ts:10`, `src/app/api/share/id/[shareId]/route.ts:73`, `src/app/api/share/id/[shareId]/route.ts:30`, `src/app/api/share/id/[shareId]/route.ts:52` |
| PART-mcp-api | Remote MCP endpoint (/mcp) | api | When MCP_ENABLED=1, lets MCP clients that present a valid API key (API keys are off in Cloud mode) call an allowlist of mostly read-only API routes in-process through @umami/mcp and @umami/api-client. | `src/app/mcp/route.ts:44`, `src/app/mcp/route.ts:48`, `src/lib/mcp/auth.ts:22`, `src/lib/mcp/dispatch.ts:18`, `src/lib/mcp/dispatch.ts:276`, `src/lib/api-key.ts:91` |
| PART-heartbeat-api | Heartbeat (/api/heartbeat) | api | Returns ok without checking any store; used by the compose health check. | `src/app/api/heartbeat/route.ts:2`, `docker-compose.yml:19` |
| PART-telemetry-script-api | Telemetry script (/api/scripts/telemetry) | api | In production, unless telemetry is disabled or PRIVATE_MODE is set, serves a script that loads a tracking pixel from i.umami.is with the version. | `src/app/api/scripts/telemetry/route.ts:18`, `src/lib/constants.ts:24`, `src/app/api/scripts/telemetry/route.ts:7` |
| PART-auth-lib | Auth library (tokens, passwords, API keys, share tokens) | service | Reads the bearer token (session token, Redis auth key or API key) and the share token, loads the user and rejects stale or partial tokens. | `src/lib/auth.ts:77`, `src/lib/auth.ts:84`, `src/lib/jwt.ts:17`, `src/lib/password.ts:12`, `src/lib/auth.ts:106`, `src/lib/auth.ts:117`, `src/lib/auth.ts:89` |
| PART-request-parser | Request parser | service | Validates the request with zod when the route passes a schema and, unless skipAuth is set, runs checkAuth and enforces 2FA setup. Some routes do not use it. | `src/lib/request.ts:57`, `src/lib/request.ts:58`, `src/lib/request.ts:33` |
| PART-permissions | Permission checks | service | Decides who can view, update or delete websites, teams, users, boards, links, pixels, reports and other entities, who can create websites, teams, team websites and users, who can transfer websites and enforce two-factor; share checks are view-only. Decisions use the role and ownership and, in CLOUD_MODE with Redis, the billing past-due status of the account or team that owns the resource. | `src/permissions/website.ts:136`, `src/permissions/website.ts:147`, `src/permissions/website.ts:146`, `src/permissions/website.ts:172`, `src/permissions/team.ts:8`, `src/permissions/board.ts:12`, `src/permissions/report.ts:16`, `src/lib/load.ts:89`, `src/permissions/report.ts:10`, `src/permissions/website.ts:188`, `src/permissions/website.ts:225`, `src/permissions/website.ts:258`, `src/permissions/team.ts:31`, `src/permissions/team.ts:46`, `src/permissions/team.ts:69`, `src/permissions/team.ts:119`, `src/permissions/user.ts:3`, `src/permissions/user.ts:7`, `src/permissions/user.ts:35`, `src/permissions/user.ts:39`, `src/permissions/board.ts:228`, `src/permissions/link.ts:84`, `src/permissions/pixel.ts:84`, `src/permissions/report.ts:77`, `src/permissions/entity.ts:12`, `src/permissions/share.ts:50`, `src/permissions/share.ts:127` |
| PART-collection-session | Session and visit resolver | service | Derives the session id from website, IP, user agent, a rotating salt and distinct id, and the visit id from the hour; no cookie. | `src/lib/collection-session.ts:111`, `src/lib/collection-session.ts:113` |
| PART-client-detect | Client info and geo lookup | service | Works out IP, browser, OS, device and location (from CDN headers or the local MaxMind file) and applies the IP/ASN block lists. | `src/lib/detect.ts:139`, `src/lib/detect.ts:117`, `src/lib/detect.ts:156` |
| PART-load-cache | Cached loaders | service | Loads websites and sessions through Redis when it is set, and reads Cloud account, team and block keys from Redis. | `src/lib/load.ts:10`, `src/lib/load.ts:126` |
| PART-analytics-queries | Analytics queries (src/queries/sql) | service | Most queries have a PostgreSQL and a ClickHouse version (a few, such as event usage, are ClickHouse-only, and a few are Prisma-only); runQuery picks ClickHouse when CLICKHOUSE_URL is set, else PostgreSQL. The error-tracking queries branch on ClickHouse themselves. On the ClickHouse path, event, session, replay and heatmap writes go to Kafka when Kafka is set; revenue and error events are inserted directly. | `src/lib/db.ts:26`, `src/lib/db.ts:27`, `src/queries/sql/events/saveEvent.ts:269`, `src/queries/sql/events/getEventDataUsage.ts:9`, `src/queries/sql/errors/query.ts:13`, `src/queries/sql/errors/store.ts:69`, `src/queries/sql/events/saveRevenue.ts:46` |
| PART-app-queries | App data queries (src/queries/prisma) | service | Prisma reads and writes for users, teams, websites, reports, boards, links, pixels, shares, API keys and session replays (recorded chunks and replays saved by users). | `src/queries/prisma/website.ts:201`, `src/queries/prisma/website.ts:292`, `src/queries/prisma/sessionReplay.ts:37` |
| PART-mcp-package | @umami/mcp package | library | MCP server (HTTP and stdio) that exposes Umami tools by calling the Umami API through @umami/api-client. | `packages/mcp/src/index.ts:2`, `src/app/mcp/route.ts:3` |
| PART-api-client-package | @umami/api-client package | library | Generated typed HTTP client for the Umami API. | `packages/api-client/src/client.ts:49`, `src/app/mcp/route.ts:1` |
| PART-postgres | PostgreSQL (via Prisma) | database | Required main database: users, teams, websites and app settings; also the analytics queries when ClickHouse is not set (a few usage queries are not implemented for it). Optional read replica. | `prisma/schema.prisma:8`, `src/lib/prisma.ts:891`, `src/lib/prisma.ts:753`, `src/lib/db.ts:37`, `src/lib/db.ts:38` |
| PART-clickhouse | ClickHouse (optional) | database | Optional analytics store used when CLICKHOUSE_URL is set: events, event and session data, revenue, replays, heatmaps, errors. | `src/lib/clickhouse.ts:38`, `src/lib/clickhouse.ts:737`, `db/clickhouse/schema.sql:2` |
| PART-redis | Redis (optional) | database | Optional cache and session store used when REDIS_URL is set: login sessions, website/session/link cache, Cloud account keys. | `src/lib/redis.ts:106`, `src/lib/redis.ts:51`, `src/lib/auth.ts:186`, `src/lib/load.ts:10`, `src/lib/load.ts:27`, `src/app/(collect)/q/[slug]/route.ts:17`, `src/lib/load.ts:43` |
| PART-kafka | Kafka (optional, outside service) | external | When ClickHouse is on and KAFKA_URL and KAFKA_BROKER are set, event, event data, session data, session link, replay and heatmap rows are sent to Kafka topics instead of being inserted into ClickHouse; revenue and error events are still inserted directly. The consumer is not in this repository. | `src/lib/kafka.ts:15`, `src/lib/kafka.ts:128`, `src/lib/db.ts:27`, `src/queries/sql/events/saveRevenue.ts:46`, `src/queries/sql/errors/store.ts:69`, `src/queries/sql/events/saveEvent.ts:269`, `src/queries/sql/events/saveEventData.ts:75`, `src/queries/sql/sessions/saveSessionData.ts:145`, `src/queries/sql/sessions/saveSessionLink.ts:74`, `src/queries/sql/replays/saveRecording.ts:78`, `src/queries/sql/heatmap/saveHeatmapEvents.ts:105` |
| PART-maxmind | MaxMind GeoLite2 databases | external | Unless SKIP_BUILD_GEO is set (or on Vercel without BUILD_GEO), the City database is downloaded at build time from GEO_DATABASE_URL, MaxMind with a licence key, or a GitHub mirror; the optional ASN database comes from MaxMind or the mirror. The City file locates visitors when no CDN location headers are present; the ASN file is only used to ignore ASNs when IGNORE_ASN is set. | `scripts/build-geo.js:29`, `scripts/build-geo.js:32`, `scripts/build-geo.js:23`, `scripts/build-geo.js:15`, `scripts/build-geo.js:111`, `src/lib/detect.ts:118`, `src/lib/detect.ts:156`, `scripts/build-geo.js:10`, `scripts/build-geo.js:112`, `src/lib/detect.ts:96`, `src/lib/detect.ts:177` |
| PART-umami-services | Umami update check and telemetry (api.umami.is, i.umami.is) | external | The dashboard asks api.umami.is for new versions; the telemetry script and build script report the version to Umami. | `src/lib/constants.ts:23`, `src/store/version.ts:20`, `scripts/telemetry.js:9` |
| PART-umami-cloud | Umami Cloud app (outside this repository) | external | In CLOUD_MODE the dashboard reads Google Ads and Search Console data from the Cloud URL (no such routes are in this repository), and the app reads account: and user:block: keys from Redis that nothing in this repository writes. The collect route says account blocks are enforced by the cloud gateway. | `src/components/hooks/queries/useGoogleAdsQuery.ts:59`, `src/lib/load.ts:43`, `src/app/api/send/route.ts:77`, `src/components/hooks/queries/useSearchConsoleQuery.ts:29`, `src/lib/load.ts:126` |
| PART-startup-migrate | Container start: database check and migration | job | On each container start, runs the database check and then prisma migrate deploy (SKIP_DB_MIGRATION skips only the migration; SKIP_DB_CHECK skips both), rewrites the collect endpoint in the tracker script when COLLECT_API_ENDPOINT is set, then starts the server. | `scripts/start-docker.sh:14`, `scripts/check-db.js:76`, `scripts/start-docker.sh:21`, `scripts/check-db.js:11`, `scripts/check-db.js:73`, `scripts/update-tracker.js:13`, `scripts/check-db.js:13`, `scripts/update-tracker.js:8` |
| PART-env-config | Environment configuration | config | About 70 environment variables switch stores (DATABASE_URL, CLICKHOUSE_URL, REDIS_URL, KAFKA_*), features and the collect endpoint; APP_SECRET is required at start. | `src/lib/app-secret.ts:2`, `next.config.ts:18`, `next.config.ts:127`, `src/instrumentation.ts:7` |
| PART-docker-proxy | Request middleware (Docker image only) | service | Copied into src only by the Docker build: rewrites a custom collect path, a custom tracker script name and a TRACKER_SCRIPT_URL, blocks /login when DISABLE_LOGIN is set, adds CORS * on those rewrites and sets the CSP header on every response. | `Dockerfile:34`, `docker/proxy.ts:38`, `docker/proxy.ts:81`, `docker/proxy.ts:16`, `docker/proxy.ts:59`, `docker/proxy.ts:6`, `docker/proxy.ts:102` |

## Connections

| From | To | How | What | Proof |
|---|---|---|---|---|
| Tracker script (script.js) | Collect API (/api/send, /api/batch) | sends | POST {type,payload} with the x-umami-cache token | `src/tracker/index.ts:511`, `src/tracker/index.ts:519` |
| Session recorder script | Record API (/api/record) | sends | POST replay and heatmap events | `src/recorder/index.js:132` |
| Short link and pixel endpoints (/q/[slug], /p/[slug]) | Collect API (/api/send, /api/batch) | calls | Builds an event request and calls the send handler in-process | `src/app/(collect)/q/[slug]/route.ts:66` |
| Short link and pixel endpoints (/q/[slug], /p/[slug]) | Redis (optional) | reads | Caches link lookups by slug | `src/app/(collect)/q/[slug]/route.ts:17` |
| Collect API (/api/send, /api/batch) | Request parser | calls | Validates the body, skipping auth | `src/app/api/send/route.ts:25` |
| Collect API (/api/send, /api/batch) | Cached loaders | calls | Checks the website exists | `src/app/api/send/route.ts:79` |
| Collect API (/api/send, /api/batch) | Client info and geo lookup | calls | Gets IP, device, location; checks IP block | `src/app/api/send/route.ts:91`, `src/app/api/send/route.ts:102` |
| Collect API (/api/send, /api/batch) | Session and visit resolver | calls | Resolves session and visit ids | `src/app/api/send/route.ts:109` |
| Collect API (/api/send, /api/batch) | Analytics queries (src/queries/sql) | calls | createSession, saveEvent, saveSessionLink, updateSession, saveSessionData | `src/app/api/send/route.ts:126`, `src/app/api/send/route.ts:207`, `src/app/api/send/route.ts:262`, `src/app/api/send/route.ts:268`, `src/app/api/send/route.ts:283` |
| Record API (/api/record) | Analytics queries (src/queries/sql) | calls | saveRecording and saveHeatmapEvents | `src/app/api/record/route.ts:217`, `src/app/api/record/route.ts:256` |
| Record API (/api/record) | Client info and geo lookup | calls | Client info and IP block | `src/app/api/record/route.ts:7` |
| Analytics queries (src/queries/sql) | PostgreSQL (via Prisma) | writes | Relational path when CLICKHOUSE_URL is not set: Prisma writes and raw SQL inserts | `src/queries/sql/events/saveEvent.ts:141`, `src/queries/sql/sessions/createSession.ts:25`, `src/lib/db.ts:37` |
| Analytics queries (src/queries/sql) | PostgreSQL (via Prisma) | reads | Reports and stats on the relational path when CLICKHOUSE_URL is not set | `src/queries/sql/getWebsiteStats.ts:21`, `src/lib/db.ts:38` |
| Analytics queries (src/queries/sql) | ClickHouse (optional) | writes | Inserts when CLICKHOUSE_URL is set and Kafka is off | `src/queries/sql/events/saveEvent.ts:272`, `src/lib/db.ts:27` |
| Analytics queries (src/queries/sql) | ClickHouse (optional) | reads | Reports and stats when CLICKHOUSE_URL is set | `src/queries/sql/getWebsiteStats.ts:22`, `src/lib/db.ts:27` |
| Analytics queries (src/queries/sql) | Kafka (optional, outside service) | sends | Topics event, event_data, session_data, session_link, session_replay, heatmap_event | `src/queries/sql/events/saveEvent.ts:270`, `src/queries/sql/events/saveEventData.ts:76`, `src/queries/sql/sessions/saveSessionData.ts:146`, `src/queries/sql/sessions/saveSessionLink.ts:75`, `src/queries/sql/replays/saveRecording.ts:79`, `src/queries/sql/heatmap/saveHeatmapEvents.ts:106` |
| Cached loaders | Redis (optional) | reads | website:, session:, account:, team: and (in Cloud mode) user:block: keys | `src/lib/load.ts:10`, `src/lib/load.ts:49`, `src/lib/load.ts:27`, `src/lib/load.ts:43`, `src/lib/load.ts:126` |
| Cached loaders | App data queries (src/queries/prisma) | calls | Falls back to the database | `src/lib/load.ts:12` |
| Client info and geo lookup | MaxMind GeoLite2 databases | reads | Opens the GeoLite2 City file, and the ASN file only for the IGNORE_ASN check | `src/lib/detect.ts:118`, `src/lib/detect.ts:165` |
| Login and two-factor screens | Auth API (/api/auth/*) | calls | Posts username and password | `src/app/login/LoginForm.tsx:22`, `src/components/hooks/queries/useUpdateQuery.ts:9`, `src/app/login/LoginForm.tsx:48` |
| Login and two-factor screens | Two-factor API (/api/2fa/*, /api/admin/*/2fa) | calls | Posts the partial token and code to /api/2fa/verify and stores the returned token | `src/components/hooks/queries/useTwoFactorVerifyMutation.ts:17`, `src/app/login/two-factor/LoginTwoFactorPage.tsx:65`, `src/app/login/two-factor/LoginTwoFactorPage.tsx:66` |
| Auth API (/api/auth/*) | App data queries (src/queries/prisma) | reads | Loads the user with the password hash | `src/app/api/auth/login/route.ts:25` |
| Auth API (/api/auth/*) | PostgreSQL (via Prisma) | reads | Reads the user's 2FA row | `src/app/api/auth/login/route.ts:37` |
| Auth API (/api/auth/*) | Auth library (tokens, passwords, API keys, share tokens) | calls | With Redis, saves the session through saveAuth in src/lib/auth.ts; without Redis, the login route signs the token itself with createSecureToken from src/lib/jwt.ts | `src/app/api/auth/login/route.ts:65`, `src/app/api/auth/login/route.ts:67`, `src/app/api/auth/login/route.ts:4` |
| Auth library (tokens, passwords, API keys, share tokens) | Redis (optional) | writes | Stores auth:{key} sessions with a TTL (30 days by default, 1 day for SSO sessions) and refreshes it on use when a ttl is stored | `src/lib/auth.ts:186`, `src/lib/auth.ts:126`, `src/lib/constants.ts:19`, `src/app/api/auth/sso/route.ts:20` |
| Auth library (tokens, passwords, API keys, share tokens) | App data queries (src/queries/prisma) | reads | Loads the user, API key and share for each request | `src/lib/auth.ts:101`, `src/lib/auth.ts:46`, `src/lib/auth.ts:305` |
| Request parser | Auth library (tokens, passwords, API keys, share tokens) | calls | checkAuth on every non-public route | `src/lib/request.ts:58` |
| Signed-in dashboard (websites, reports, boards, links, pixels, teams, settings) | Analytics read APIs (/api/websites/[websiteId]/...) | calls | Bearer-token calls for stats and reports (GETs, and POSTs to save report definitions such as funnels) | `src/components/hooks/queries/useWebsiteStatsQuery.ts:31`, `src/components/hooks/useApi.ts:31`, `src/app/api/websites/[websiteId]/funnels/route.ts:21`, `src/app/(main)/websites/[websiteId]/(reports)/funnels/FunnelEditForm.tsx:171`, `src/components/hooks/queries/useUpdateQuery.ts:9` |
| Signed-in dashboard (websites, reports, boards, links, pixels, teams, settings) | Users, teams, me, admin, boards, links, pixels, reports and API key APIs | calls | Bearer-token calls for teams, users, boards, links, pixels | `src/components/hooks/useApi.ts:31`, `src/components/hooks/queries/useTeamMembersQuery.ts:12`, `src/components/hooks/queries/useUserQuery.ts:12`, `src/components/hooks/queries/useBoardQuery.ts:12`, `src/components/hooks/queries/useLinkQuery.ts:11`, `src/components/hooks/queries/usePixelQuery.ts:11` |
| Signed-in dashboard (websites, reports, boards, links, pixels, teams, settings) | Umami update check and telemetry (api.umami.is, i.umami.is) | calls | Version check | `src/store/version.ts:20` |
| Add website form | Websites API (/api/websites, /api/websites/[websiteId]) | calls | POST /api/websites | `src/app/(main)/websites/WebsiteAddForm.tsx:17` |
| Admin screens | Users, teams, me, admin, boards, links, pixels, reports and API key APIs | calls | Admin lists of teams, users and websites | `src/app/(main)/admin/teams/AdminTeamsDataTable.tsx:12`, `src/components/hooks/queries/useTeamsQuery.ts:13`, `src/components/hooks/queries/useUsersQuery.ts:12`, `src/components/hooks/queries/useWebsitesQuery.ts:13` |
| Public share pages | Share API (/api/share/*) | calls | Resolves the share slug to a share token | `src/app/share/ShareProvider.tsx:58`, `src/components/hooks/queries/useShareTokenQuery.ts:11`, `src/app/api/share/[slug]/route.ts:167` |
| Google Ads and Search Console screens | Umami Cloud app (outside this repository) | calls | Reads Google Ads/Search Console data from the Cloud origin | `src/components/hooks/queries/useGoogleAdsQuery.ts:59`, `src/components/hooks/queries/useSearchConsoleQuery.ts:29` |
| Websites API (/api/websites, /api/websites/[websiteId]) | Permission checks | calls | canCreateWebsite / canDeleteWebsite | `src/app/api/websites/route.ts:57`, `src/app/api/websites/[websiteId]/route.ts:121` |
| Websites API (/api/websites, /api/websites/[websiteId]) | App data queries (src/queries/prisma) | writes | createWebsite, updateWebsite, resetWebsite, transferWebsite, deleteWebsite and createShare | `src/app/api/websites/route.ts:80`, `src/app/api/websites/[websiteId]/route.ts:125`, `src/app/api/websites/[websiteId]/route.ts:72`, `src/app/api/websites/[websiteId]/reset/route.ts:22`, `src/app/api/websites/[websiteId]/transfer/route.ts:30`, `src/app/api/websites/route.ts:83` |
| Analytics read APIs (/api/websites/[websiteId]/...) | Permission checks | calls | canViewWebsiteSection | `src/app/api/websites/[websiteId]/stats/route.ts:20` |
| Analytics read APIs (/api/websites/[websiteId]/...) | Analytics queries (src/queries/sql) | calls | getWebsiteStats and the other report queries | `src/app/api/websites/[websiteId]/stats/route.ts:26` |
| Analytics read APIs (/api/websites/[websiteId]/...) | Request parser | calls | Validation and auth | `src/app/api/websites/[websiteId]/stats/route.ts:12` |
| App data queries (src/queries/prisma) | PostgreSQL (via Prisma) | writes | All app entities through Prisma on the PostgreSQL datasource (some modules also update Redis caches) | `src/queries/prisma/website.ts:201`, `prisma/schema.prisma:8`, `src/queries/prisma/website.ts:285` |
| App data queries (src/queries/prisma) | Redis (optional) | writes | Refreshes or deletes the website cache | `src/queries/prisma/website.ts:285`, `src/queries/prisma/website.ts:334` |
| Remote MCP endpoint (/mcp) | @umami/mcp package | imports | Builds the MCP HTTP handler | `src/app/mcp/route.ts:3` |
| Remote MCP endpoint (/mcp) | @umami/api-client package | imports | API client with in-process fetch | `src/app/mcp/route.ts:1`, `src/app/mcp/route.ts:38` |
| Telemetry script (/api/scripts/telemetry) | Umami update check and telemetry (api.umami.is, i.umami.is) | sends | Browser loads the telemetry pixel | `src/app/api/scripts/telemetry/route.ts:18` |
| Container start: database check and migration | PostgreSQL (via Prisma) | writes | prisma migrate deploy | `scripts/check-db.js:76` |
| Umami Cloud app (outside this repository) | Redis (optional) | writes | account: and user:block: keys that this code only reads (the writer is not in this repository); team: keys are also written by this code in Cloud mode | `src/lib/load.ts:126`, `src/lib/load.ts:43`, `src/app/api/teams/route.ts:79` |
| Environment configuration | Collect API (/api/send, /api/batch) | calls | Optional custom collect path rewritten to /api/send | `next.config.ts:127` |
| Request middleware (Docker image only) | Collect API (/api/send, /api/batch) | calls | Rewrites COLLECT_API_ENDPOINT to /api/send | `docker/proxy.ts:39` |

## Data

| Name | Kind | Kept in | Fields | Private | Proof |
|---|---|---|---|---|---|
| user | table | PostgreSQL (via Prisma) | id, username, password, role, logoUrl, displayName, twoFactorRequired, createdAt, updatedAt, deletedAt | yes | `prisma/schema.prisma:12`, `prisma/schema.prisma:37` |
| api_key | table | PostgreSQL (via Prisma) | id, userId, name, keyHash, keyPrefix, lastUsedAt, createdAt | yes | `prisma/schema.prisma:40`, `prisma/schema.prisma:52` |
| session | table | PostgreSQL (via Prisma) | id, websiteId, browser, os, device, screen, language, country, region, city, distinctId, createdAt | yes | `prisma/schema.prisma:55`, `prisma/schema.prisma:84` |
| session_link | table | PostgreSQL (via Prisma) | websiteId, sessionId, distinctId, createdAt | yes | `prisma/schema.prisma:87`, `prisma/schema.prisma:95` |
| website | table | PostgreSQL (via Prisma) | id, name, domain, resetAt, userId, teamId, createdBy, createdAt, updatedAt, deletedAt, recorderEnabled, replayConfig |  | `prisma/schema.prisma:98`, `prisma/schema.prisma:130` |
| website_event | table | PostgreSQL (via Prisma) | id, websiteId, sessionId, visitId, createdAt, urlPath, urlQuery, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, referrerPath, referrerQuery, referrerDomain, pageTitle, gclid, fbclid, msclkid, ttclid, lifatid, twclid, eventType, eventName, tag, hostname, lcp, inp, cls, fcp, ttfb | yes | `prisma/schema.prisma:133`, `prisma/schema.prisma:183` |
| event_data | table | PostgreSQL (via Prisma) | id, websiteId, websiteEventId, dataKey, stringValue, numberValue, dateValue, dataType, createdAt | yes | `prisma/schema.prisma:186`, `prisma/schema.prisma:205` |
| session_data | table | PostgreSQL (via Prisma) | id, websiteId, sessionId, dataKey, stringValue, numberValue, dateValue, dataType, distinctId, createdAt | yes | `prisma/schema.prisma:208`, `prisma/schema.prisma:229` |
| team | table | PostgreSQL (via Prisma) | id, name, accessCode, logoUrl, twoFactorRequired, createdAt, updatedAt, deletedAt |  | `prisma/schema.prisma:232`, `prisma/schema.prisma:249` |
| team_user | table | PostgreSQL (via Prisma) | id, teamId, userId, role, createdAt, updatedAt |  | `prisma/schema.prisma:252`, `prisma/schema.prisma:265` |
| report | table | PostgreSQL (via Prisma) | id, userId, websiteId, type, name, description, parameters, createdAt, updatedAt |  | `prisma/schema.prisma:268`, `prisma/schema.prisma:286` |
| annotation | table | PostgreSQL (via Prisma) | id, websiteId, userId, date, allDay, note, createdAt, updatedAt |  | `prisma/schema.prisma:289`, `prisma/schema.prisma:302` |
| segment | table | PostgreSQL (via Prisma) | id, websiteId, type, name, parameters, createdAt, updatedAt |  | `prisma/schema.prisma:305`, `prisma/schema.prisma:317` |
| revenue | table | PostgreSQL (via Prisma) | id, websiteId, sessionId, eventId, eventName, currency, revenue, createdAt | yes | `prisma/schema.prisma:320`, `prisma/schema.prisma:337` |
| link | table | PostgreSQL (via Prisma) | id, name, url, slug, userId, teamId, createdAt, updatedAt, deletedAt |  | `prisma/schema.prisma:340`, `prisma/schema.prisma:358` |
| pixel | table | PostgreSQL (via Prisma) | id, name, slug, userId, teamId, createdAt, updatedAt, deletedAt |  | `prisma/schema.prisma:361`, `prisma/schema.prisma:378` |
| board | table | PostgreSQL (via Prisma) | id, type, name, description, parameters, userId, teamId, createdAt, updatedAt |  | `prisma/schema.prisma:381`, `prisma/schema.prisma:398` |
| share | table | PostgreSQL (via Prisma) | id, entityId, name, shareType, slug, parameters, createdAt, updatedAt |  | `prisma/schema.prisma:401`, `prisma/schema.prisma:412` |
| session_replay | table | PostgreSQL (via Prisma) | id, websiteId, sessionId, visitId, chunkIndex, events, eventCount, startedAt, endedAt, createdAt | yes | `prisma/schema.prisma:415`, `prisma/schema.prisma:436` |
| session_replay_saved | table | PostgreSQL (via Prisma) | id, name, websiteId, visitId, createdAt, updatedAt |  | `prisma/schema.prisma:439`, `prisma/schema.prisma:453` |
| heatmap_event | table | PostgreSQL (via Prisma) | id, websiteId, sessionId, visitId, urlPath, eventType, x, y, pageX, pageY, pageW, viewportW, viewportH, pageH, scrollPct, createdAt | yes | `prisma/schema.prisma:456`, `prisma/schema.prisma:480` |
| two_factor_auth | table | PostgreSQL (via Prisma) | id, userId, secret, isEnabled, createdAt, updatedAt | yes | `prisma/schema.prisma:483`, `prisma/schema.prisma:492` |
| two_factor_backup_code | table | PostgreSQL (via Prisma) | id, userId, codeHash, used, createdAt | yes | `prisma/schema.prisma:495`, `prisma/schema.prisma:504` |
| two_factor_otp_used | table | PostgreSQL (via Prisma) | id, userId, otp, expiresAt | yes | `prisma/schema.prisma:507`, `prisma/schema.prisma:515` |
| two_factor_rate_limit | table | PostgreSQL (via Prisma) | id, userId, attempts, lockedUntil, updatedAt |  | `prisma/schema.prisma:518`, `prisma/schema.prisma:526` |
| app_setting | table | PostgreSQL (via Prisma) | key, value |  | `prisma/schema.prisma:529`, `prisma/schema.prisma:533` |
| error_issue | table | PostgreSQL (via Prisma) | id, websiteId, fingerprint, groupingVersion, title, status, resolvedAt, createdAt |  | `prisma/schema.prisma:536`, `prisma/schema.prisma:548` |
| error_event | table | PostgreSQL (via Prisma) | websiteId, id, issueId, sessionId, visitId, createdAt, receivedAt, name, message, stack, frames, tags, handled, urlPath, release, environment, browser, os, device | yes | `prisma/schema.prisma:551`, `prisma/schema.prisma:575` |
| error_rate_limit | table | PostgreSQL (via Prisma) | websiteId, bucket, count |  | `prisma/schema.prisma:578`, `prisma/schema.prisma:583` |
| clickhouse.website_event | table | ClickHouse (optional) | website_id, session_id, visit_id, event_id, hostname, browser, os, device, screen, language, country, region, city, url_path, url_query, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer_path, referrer_query, referrer_domain, page_title, gclid, fbclid, msclkid, ttclid, li_fat_id, twclid, lcp, inp, cls, fcp, ttfb, event_type, event_name, tag, distinct_id, created_at, job_id | yes | `db/clickhouse/schema.sql:2` |
| clickhouse.event_data | table | ClickHouse (optional) | website_id, session_id, event_id, url_path, event_name, data_key, string_value, number_value, date_value, data_type, created_at, job_id | yes | `db/clickhouse/schema.sql:57` |
| clickhouse.session_data | table | ClickHouse (optional) | website_id, session_id, data_key, string_value, number_value, date_value, data_type, distinct_id, created_at, job_id | yes | `db/clickhouse/schema.sql:76` |
| clickhouse.website_event_stats_hourly | table | ClickHouse (optional) | website_id, session_id, visit_id, hostname, browser, os, device, screen, language, country, region, city, entry_url, exit_url, url_path, url_query, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer_domain, page_title, gclid, fbclid, msclkid, ttclid, li_fat_id, twclid, event_type, event_name, views, min_time, max_time, tag, distinct_id, created_at | yes | `db/clickhouse/schema.sql:113` |
| clickhouse.website_revenue | table | ClickHouse (optional) | website_id, session_id, event_id, event_name, currency, revenue, created_at | yes | `db/clickhouse/schema.sql:276` |
| clickhouse.session_replay | table | ClickHouse (optional) | replay_id, website_id, session_id, visit_id, chunk_index, events, event_count, started_at, ended_at, created_at | yes | `db/clickhouse/schema.sql:292` |
| clickhouse.event_data_pivot | table | ClickHouse (optional) | website_id, session_id, event_id, event_name, url_path, created_at, property_keys, property_values, property_types | yes | `db/clickhouse/schema.sql:320` |
| clickhouse.session_data_pivot | table | ClickHouse (optional) | website_id, session_id, distinct_id, created_year_month, created_at, property_keys, property_values, property_types | yes | `db/clickhouse/schema.sql:358` |
| clickhouse.heatmap_event | table | ClickHouse (optional) | heatmap_event_id, website_id, session_id, visit_id, url_path, event_type, x, y, page_x, page_y, page_w, viewport_w, viewport_h, page_h, scroll_pct, created_at | yes | `db/clickhouse/schema.sql:394` |
| clickhouse.session_link | table | ClickHouse (optional) | website_id, session_id, distinct_id, created_at | yes | `db/clickhouse/schema.sql:419` |
| clickhouse.error_event | table | ClickHouse (optional) | website_id, event_id, issue_id, session_id, visit_id, created_at, received_at, name, message, stack, frames, tags, handled, url_path, release, environment, browser, os, device | yes | `db/clickhouse/schema.sql:431` |
| redis auth:{key} login sessions | cache | Redis (optional) | userId, role, pwd, twoFactorSetup (login only), ttl | yes | `src/lib/auth.ts:180`, `src/lib/auth.ts:186`, `src/lib/auth.ts:194`, `src/app/api/auth/login/route.ts:60` |
| redis website:, session:, link: caches | cache | Redis (optional) | website row, session row, link row | yes | `src/lib/load.ts:10`, `src/lib/load.ts:27`, `src/app/(collect)/q/[slug]/route.ts:18` |
| redis account:, team:, user:block: keys (Cloud) | cache | Redis (optional) | teamOwnerId, isPro, isBusiness, isNoBilling, hasSubscription, unlimitedWebsites, billingStatus, block entry |  | `src/lib/load.ts:43`, `src/lib/load.ts:126`, `src/lib/load.ts:49`, `src/app/api/teams/route.ts:83`, `src/app/api/teams/route.ts:87`, `src/lib/subscription.ts:7` |
| kafka topics event, event_data, session_data, session_link, session_replay, heatmap_event | queue | Kafka (optional, outside service) | same columns as the ClickHouse tables | yes | `src/queries/sql/events/saveEvent.ts:270`, `src/queries/sql/sessions/saveSessionLink.ts:75`, `src/queries/sql/replays/saveRecording.ts:79`, `src/queries/sql/heatmap/saveHeatmapEvents.ts:106`, `src/queries/sql/events/saveEventData.ts:76`, `src/queries/sql/sessions/saveSessionData.ts:146` |
| browser localStorage umami.auth token | file | Login and two-factor screens | auth token | yes | `src/lib/constants.ts:2`, `src/lib/storage.ts:3`, `src/lib/client.ts:9` |

## Dependencies

| Package | Version | Imported | Proof |
|---|---|---|---|
| @clickhouse/client | ^1.25.0 | yes | `src/lib/clickhouse.ts:1`, `package.json:79` |
| @dicebear/core | ^10.7.0 | yes | `src/components/common/Avatar.tsx:1`, `package.json:80` |
| @dicebear/styles | ^10.6.0 | yes | `src/components/common/Avatar.tsx:2`, `package.json:81` |
| @playwright/test | ^1.65.1 | yes | `playwright.api.config.ts:2`, `package.json:82` |
| @prisma/adapter-pg | ^7.10.1 | yes | `scripts/check-db.js:4`, `package.json:83` |
| @prisma/client | ^7.10.1 | not found in imports | `package.json:84` |
| @prisma/extension-read-replicas | ^0.5.0 | yes | `src/lib/prisma.ts:2`, `package.json:85` |
| @svgr/cli | ^8.1.0 | not found in imports | `package.json:86` |
| @tanstack/react-query | ^5.108.0 | yes | `src/app/(main)/admin/security/AdminSecurityPage.tsx:6`, `package.json:87` |
| @umami/api-client | workspace:* | yes | `packages/mcp/src/http.ts:7`, `package.json:88` |
| @umami/mcp | workspace:* | yes | `src/app/mcp/route.ts:2`, `package.json:89` |
| @umami/react-zen | ^0.255.0 | yes | `src/app/(main)/App.tsx:2`, `package.json:90` |
| bcryptjs | ^3.0.2 | yes | `src/lib/password.ts:1`, `package.json:91` |
| chalk | ^6.0.1 | yes | `scripts/check-db.js:5`, `package.json:92` |
| chart.js | ^4.6.1 | yes | `src/components/charts/Chart.tsx:2`, `package.json:93` |
| chartjs-adapter-date-fns | ^3.0.0 | yes | `src/app/Providers.tsx:10`, `package.json:94` |
| colord | ^2.14.0 | yes | `src/app/(main)/websites/[websiteId]/(reports)/funnels/FunnelChart.tsx:1`, `package.json:95` |
| date-fns | ^4.4.0 | yes | `src/app/(main)/websites/[websiteId]/(reports)/funnels/EventDataFilterRow.tsx:12`, `package.json:96` |
| date-fns-tz | ^3.2.0 | yes | `src/app/(main)/websites/[websiteId]/compare/CompareTables.test.tsx:1`, `package.json:97` |
| debug | ^4.4.3 | yes | `src/app/mcp/route.ts:4`, `package.json:98` |
| detect-browser | ^5.2.0 | yes | `src/lib/detect.ts:2`, `package.json:99` |
| dotenv | ^18.0.10 | yes | `next.config.ts:1`, `package.json:100` |
| esbuild | ^0.28.2 | yes | `scripts/build-prisma-client.js:1`, `package.json:101` |
| flags | ^4.4.0 | yes | `src/app/.well-known/vercel/flags/route.ts:1`, `package.json:102` |
| immer | ^11.2.10 | yes | `src/app/(main)/boards/[boardId]/BoardEditBody.tsx:2`, `package.json:103` |
| ipaddr.js | ^2.5.0 | yes | `src/lib/detect.ts:3`, `package.json:104` |
| is-ci | ^4.1.0 | yes | `scripts/telemetry.js:3`, `package.json:105` |
| is-docker | ^4.0.0 | yes | `scripts/telemetry.js:12`, `package.json:106` |
| is-localhost-ip | ^3.0.1 | yes | `src/lib/detect.test.ts:7`, `package.json:107` |
| isbot | ^5.2.3 | yes | `src/app/api/record/route.ts:1`, `package.json:108` |
| jsonwebtoken | ^9.0.3 | yes | `src/lib/jwt.ts:1`, `package.json:109` |
| jszip | ^3.10.2 | yes | `src/app/api/websites/[websiteId]/export/route.ts:1`, `package.json:110` |
| kafkajs | ^2.1.0 | yes | `src/lib/kafka.ts:3`, `package.json:111` |
| lucide-react | ^1.74.0 | yes | `src/app/(main)/websites/[websiteId]/(reports)/heatmaps/Heatmap.tsx:16`, `package.json:112` |
| maxmind | ^5.1.0 | yes | `src/lib/detect.test.ts:13`, `package.json:113` |
| motion | ^14.14.0 | yes | `src/components/common/AnimatedDiv.tsx:1`, `package.json:114` |
| next | 16.4.6 | yes | `docker/proxy.ts:1`, `package.json:115` |
| next-intl | 4.14.9 | yes | `next.config.ts:2`, `package.json:116` |
| node-fetch | ^3.2.8 | yes | `scripts/telemetry.js:13`, `package.json:117` |
| npm-run-all | ^4.1.5 | not found in imports | `package.json:118` |
| otplib | ^13.6.0 | yes | `src/lib/two-factor/totp.test.ts:1`, `package.json:119` |
| papaparse | ^5.7.1 | yes | `src/app/api/websites/[websiteId]/export/route.ts:2`, `package.json:120` |
| prisma | ^7.10.1 | yes | `prisma.config.ts:2`, `package.json:121` |
| prop-types | ^15.8.1 | not found in imports | `package.json:122` |
| punycode | ^2.3.1 | not found in imports | `package.json:123` |
| qrcode | ^1.5.4 | yes | `src/lib/two-factor/totp.ts:2`, `package.json:124` |
| react | ^19.3.1 | yes | `src/app/(main)/App.tsx:4`, `package.json:125` |
| react-dom | ^19.3.1 | yes | `src/components/hooks/useReducedMotion.test.tsx:2`, `package.json:126` |
| react-error-boundary | ^6.1.6 | yes | `src/components/common/ErrorBoundary.tsx:3`, `package.json:127` |
| react-resizable-panels | ^4.24.0 | yes | `src/app/(main)/boards/[boardId]/BoardEditBody.tsx:4`, `package.json:128` |
| react-simple-maps | ^5.0.5 | yes | `src/components/metrics/WorldMap.tsx:4`, `package.json:129` |
| react-window | ^2.5.3 | yes | `src/app/(main)/websites/[websiteId]/realtime/RealtimeLog.tsx:3`, `package.json:130` |
| redis | ^6.3.1 | yes | `src/lib/redis.ts:2`, `package.json:131` |
| rrweb | ^2.2.2 | yes | `src/recorder/index.js:1`, `package.json:132` |
| rrweb-player | 2.1.7 | yes | `src/app/(main)/websites/[websiteId]/replays/[replayId]/ReplayPlayer.tsx:7`, `package.json:133` |
| semver | ^7.8.6 | yes | `src/store/version.ts:2`, `package.json:134` |
| serialize-error | ^13.1.0 | yes | `src/app/api/record/route.ts:2`, `package.json:135` |
| thenby | ^1.4.1 | yes | `src/app/(main)/websites/[websiteId]/(reports)/journeys/Journey.tsx:3`, `package.json:136` |
| ua-parser-js | ^2.0.10 | yes | `src/lib/detect.ts:6`, `package.json:137` |
| uuid | ^14.0.3 | yes | `scripts/seed/utils.ts:1`, `package.json:138` |
| zod | ^4.6.6 | yes | `packages/mcp/src/lib/dates.ts:1`, `package.json:139` |
| zustand | ^5.1.0 | yes | `src/components/hooks/useGlobalState.ts:1`, `package.json:140` |
| @biomejs/biome | ^2.6.8 | not found in imports | `package.json:143` |
| @eloqnt/cli | ^0.6.33 | yes | `.eloqnt/config.ts:1`, `package.json:144` |
| @netlify/plugin-nextjs | ^5.16.8 | not found in imports | `package.json:145` |
| @rollup/plugin-commonjs | ^29.0.3 | yes | `rollup.recorder.config.js:2`, `package.json:146` |
| @rollup/plugin-node-resolve | ^16.0.3 | yes | `rollup.recorder.config.js:3`, `package.json:147` |
| @rollup/plugin-replace | ^6.0.3 | yes | `rollup.recorder.config.js:4`, `package.json:148` |
| @rollup/plugin-terser | ^1.0.2 | yes | `rollup.recorder.config.js:5`, `package.json:149` |
| @rollup/plugin-typescript | ^12.3.1 | yes | `rollup.tracker.config.js:4`, `package.json:150` |
| @testing-library/jest-dom | ^7.0.1 | yes | `src/test/setup.ts:1`, `package.json:151` |
| @testing-library/react | ^16.3.3 | yes | `src/app/(main)/websites/[websiteId]/(reports)/funnels/FunnelExpandedView.test.tsx:1`, `package.json:152` |
| @testing-library/user-event | ^14.6.12 | yes | `src/test/render.tsx:9`, `package.json:153` |
| @types/jest | ^30.0.0 | not found in imports | `package.json:154` |
| @types/node | ^26.6.6 | not found in imports | `package.json:155` |
| @types/qrcode | ^1.5.6 | not found in imports | `package.json:156` |
| @types/react | ^19.3.0 | not found in imports | `package.json:157` |
| @types/react-dom | ^19.3.0 | not found in imports | `package.json:158` |
| babel-plugin-react-compiler | 19.1.0-rc.2 | not found in imports | `package.json:159` |
| jsdom | ^30.1.3 | not found in imports | `package.json:160` |
| msw | ^3.0.6 | yes | `src/test/msw/handlers.ts:1`, `package.json:161` |
| openapi-typescript | ^7.13.0 | yes | `scripts/generate-api-client.ts:14`, `package.json:162` |
| postcss | ^8.5.33 | not found in imports | `package.json:163` |
| postcss-flexbugs-fixes | ^5.0.2 | not found in imports | `package.json:164` |
| postcss-preset-env | 11.6.1 | not found in imports | `package.json:165` |
| rollup | ^4.68.5 | not found in imports | `package.json:166` |
| tar | 8.0.5 | yes | `scripts/build-geo.js:8`, `package.json:167` |
| tsup | ^8.5.0 | yes | `packages/api-client/tsup.config.ts:1`, `package.json:168` |
| tsx | ^4.23.15 | not found in imports | `package.json:169` |
| typescript | ^6.0.3 | yes | `src/openapi/discover.ts:3`, `package.json:170` |
| vite | ^8.3.8 | not found in imports | `package.json:171` |
| vitest | ^5.1.0 | yes | `packages/api-client/src/client.test.ts:1`, `package.json:172` |
| zod-openapi | ^6.0.2 | yes | `src/app/api/2fa/disable/contract.generated.ts:3`, `package.json:173` |
| @types/node | ^26.4.0 | not found in imports | `packages/api-client/package.json:27` |
| tsup | ^8.5.0 | yes | `packages/api-client/tsup.config.ts:1`, `packages/api-client/package.json:28` |
| typescript | ^6.0.3 | yes | `src/openapi/discover.ts:3`, `packages/api-client/package.json:29` |
| vitest | ^5.0.3 | yes | `packages/api-client/src/client.test.ts:1`, `packages/api-client/package.json:30` |
| @modelcontextprotocol/server | ^2.3.1 | yes | `packages/mcp/src/http.ts:1`, `packages/mcp/package.json:35` |
| @umami/api-client | ^0.81.0 | yes | `packages/mcp/src/http.ts:7`, `packages/mcp/package.json:36` |
| zod | ^4.6.6 | yes | `packages/mcp/src/lib/dates.ts:1`, `packages/mcp/package.json:37` |
| @modelcontextprotocol/client | ^2.3.1 | yes | `packages/mcp/src/server.test.ts:1`, `packages/mcp/package.json:40` |
| @types/node | ^26.4.0 | not found in imports | `packages/mcp/package.json:41` |
| tsup | ^8.5.0 | yes | `packages/api-client/tsup.config.ts:1`, `packages/mcp/package.json:42` |
| typescript | ^6.0.3 | yes | `src/openapi/discover.ts:3`, `packages/mcp/package.json:43` |
| vitest | ^5.0.3 | yes | `packages/api-client/src/client.test.ts:1`, `packages/mcp/package.json:44` |

## Hosting

| What | Proof |
|---|---|
| Docker image: three-stage node alpine build (pnpm build:docker), runs as user nextjs on port 3000; the start script runs the database check and migrations (unless skipped by SKIP_DB_CHECK or SKIP_DB_MIGRATION), rewrites the tracker's collect endpoint when COLLECT_API_ENDPOINT is set, then runs node server.js | `Dockerfile:7`, `Dockerfile:45`, `Dockerfile:101`, `Dockerfile:108`, `scripts/start-docker.sh:14`, `scripts/check-db.js:76`, `scripts/start-docker.sh:15`, `scripts/start-docker.sh:21`, `Dockerfile:25`, `Dockerfile:48`, `scripts/check-db.js:11`, `scripts/update-tracker.js:8` |
| docker-compose: the published ghcr.io image plus postgres:15-alpine with a named volume; health check calls /api/heartbeat | `docker-compose.yml:4`, `docker-compose.yml:24`, `docker-compose.yml:19` |
| CD: tags v*.*.* (or manual run) build and push images to GHCR and Docker Hub | `.github/workflows/cd.yml:6`, `.github/workflows/cd.yml:39` |
| CD cloud: pushes to branches analytics and cloud build umamisoftware/umami cloud-* images on Docker Hub; where they run is outside the repo | `.github/workflows/cd-cloud.yml:6`, `.github/workflows/cd-cloud.yml:24` |
| CI: in the umami-software/umami repository, every push and pull request runs the i18n lint, OpenAPI checks, unit tests and a full build | `.github/workflows/ci.yml:3`, `.github/workflows/ci.yml:37`, `.github/workflows/ci.yml:39`, `.github/workflows/ci.yml:15`, `.github/workflows/ci.yml:32` |
| One-click configs for Vercel, Netlify (Next.js plugin) and Heroku (app.json with heroku-postgresql), and Podman files | `vercel.json:3`, `netlify.toml:5`, `app.json:7`, `podman/podman-compose.yml:3` |

## Workflow (main action): Record a page view or event from a customer's website

Collecting visitor data is what the product exists for, and it stores personal data (IP-derived session, location, device, URLs).

1. **Tracker script (script.js)**: Posts {type, payload} with the website id and the cache token to the collect endpoint (`src/tracker/index.ts:511`, `src/tracker/index.ts:514`; verified: yes)
2. **Collect API (/api/send, /api/batch)**: Validates the body with no sign-in (`src/app/api/send/route.ts:25`; verified: yes)
3. **Collect API (/api/send, /api/batch)**: Trusts the cache token if it verifies, else checks the website exists (`src/app/api/send/route.ts:70`, `src/app/api/send/route.ts:79`; verified: yes)
4. **Cached loaders**: Reads the website from Redis (24 h) or the database (`src/lib/load.ts:10`; verified: yes)
5. **Client info and geo lookup**: Takes IP and user agent from the payload if given, else from headers; finds device and location (`src/lib/detect.ts:138`, `src/lib/detect.ts:139`; verified: yes)
6. **Collect API (/api/send, /api/batch)**: Drops bots and blocked IPs (`src/app/api/send/route.ts:97`, `src/app/api/send/route.ts:102`; verified: yes)
7. **Session and visit resolver**: Hashes the source id (website, pixel or link), IP, user agent, salt and distinct id into the session id (an identified visitor may keep the earlier anonymous session); a new visit id is made when there is no cached visit (from the hour), when the session changes, or, for live events, 30 minutes after the cached visit started (`src/lib/collection-session.ts:111`, `src/lib/collection-session.ts:115`, `src/lib/collection-session.ts:110`, `src/app/api/send/route.ts:321`, `src/lib/collection-session.ts:115`, `src/lib/collection-session.ts:52`, `src/lib/collection-session.ts:56`, `src/lib/collection-session.ts:62`; verified: yes)
8. **Analytics queries (src/queries/sql)**: On PostgreSQL, inserts the session row if new (`src/app/api/send/route.ts:125`, `src/queries/sql/sessions/createSession.ts:53`; verified: yes)
9. **Analytics queries (src/queries/sql)**: saveEvent picks the store through runQuery (`src/queries/sql/events/saveEvent.ts:67`, `src/lib/db.ts:27`; verified: yes)
10. **PostgreSQL (via Prisma)**: Relational path: website_event row, then event_data and revenue rows (`src/queries/sql/events/saveEvent.ts:141`, `src/queries/sql/events/saveEvent.ts:164`; verified: yes)
11. **Kafka (optional, outside service)**: ClickHouse path with Kafka on: the row goes to topic 'event' (consumer outside this repo) (`src/queries/sql/events/saveEvent.ts:270`; verified: yes)
12. **ClickHouse (optional)**: ClickHouse path with Kafka off: direct insert into website_event (`src/queries/sql/events/saveEvent.ts:272`; verified: yes)
13. **Collect API (/api/send, /api/batch)**: Returns a new signed cache token with session and visit ids (`src/app/api/send/route.ts:320`, `src/app/api/send/route.ts:325`; verified: yes)

## Workflow (sign in): Sign in with username and password (and 2FA)

It decides who can see all analytics data and manage websites.

1. **Login and two-factor screens**: Posts username and password to /api/auth/login (`src/app/login/LoginForm.tsx:22`; verified: yes)
2. **Auth API (/api/auth/*)**: Loads the user and compares the bcrypt hash (`src/app/api/auth/login/route.ts:25`, `src/lib/password.ts:12`; verified: yes)
3. **Auth API (/api/auth/*)**: If 2FA is on, returns a 5-minute partial token instead of a session (`src/app/api/auth/login/route.ts:45`, `src/app/api/auth/login/route.ts:49`; verified: yes)
4. **Auth API (/api/auth/*)**: Builds the session {userId, role, hash of password hash} (`src/app/api/auth/login/route.ts:59`, `src/app/api/auth/login/route.ts:60`; verified: yes)
5. **Redis (optional)**: With Redis: stores the session under auth:{random key} for 30 days and returns an encrypted token holding only the key (`src/lib/auth.ts:186`, `src/lib/constants.ts:19`; verified: yes)
6. **Auth library (tokens, passwords, API keys, share tokens)**: Without Redis: returns an encrypted signed token with the session and no expiry option (`src/app/api/auth/login/route.ts:67`, `src/lib/jwt.ts:17`; verified: yes)
7. **Login and two-factor screens**: Saves the token in localStorage (`src/app/login/LoginForm.tsx:32`, `src/lib/storage.ts:3`; verified: yes)
8. **Signed-in dashboard (websites, reports, boards, links, pixels, teams, settings)**: Sends the token as a Bearer header on API calls made through useApi (the Google Ads, Search Console and ads-connection queries call the Cloud URL without it) (`src/components/hooks/useApi.ts:31`, `src/components/hooks/queries/useAdsConnectionsQuery.ts:29`, `src/components/hooks/queries/useSearchConsoleQuery.ts:57`; verified: yes)
9. **Auth library (tokens, passwords, API keys, share tokens)**: checkAuth decrypts it, rejects partial tokens and tokens whose password fingerprint no longer matches (older tokens without a fingerprint are still accepted), loads the user and sets isAdmin from role (`src/lib/auth.ts:89`, `src/lib/auth.ts:106`, `src/lib/auth.ts:165`, `src/lib/auth.ts:84`, `src/lib/auth.ts:105`; verified: yes)
10. **Permission checks**: Routes then check role permissions and ownership (`src/lib/auth.ts:200`, `src/permissions/website.ts:172`; verified: yes)

## Workflow (write path): Create a website

The website row is what every collected event is attached to.

1. **Add website form**: Posts name and domain (and optional team) to /api/websites (`src/app/(main)/websites/WebsiteAddForm.tsx:17`; verified: yes)
2. **Request parser**: Validates the body against the schema and checks the existing session token (`src/app/api/websites/route.ts:32`, `src/lib/request.ts:58`; verified: yes)
3. **Websites API (/api/websites, /api/websites/[websiteId])**: In CLOUD_MODE, enforces the plan's website limit (`src/app/api/websites/route.ts:42`; verified: yes)
4. **Permission checks**: Checks website-create permission: admins always may; for a personal website, role permission and not past due; for a team website, the user's global role permission, team membership, team role permission and team billing access (`src/permissions/website.ts:146`, `src/permissions/team.ts:119`, `src/permissions/team.ts:138`, `src/permissions/team.ts:124`, `src/permissions/team.ts:130`; verified: yes)
5. **Websites API (/api/websites, /api/websites/[websiteId])**: Rejects a client-chosen id already in use, else builds the row (`src/app/api/websites/route.ts:64`, `src/app/api/websites/route.ts:69`; verified: yes)
6. **App data queries (src/queries/prisma)**: Prisma creates the website (`src/queries/prisma/website.ts:201`; verified: yes)
7. **PostgreSQL (via Prisma)**: Row lands in table website (`prisma/schema.prisma:130`; verified: yes)
8. **Websites API (/api/websites, /api/websites/[websiteId])**: Optionally creates a public share for it and returns the website (`src/app/api/websites/route.ts:83`; verified: yes)

## Workflow (failure path): A store fails while recording an event

Shows what happens to visitor data when the database, ClickHouse, Redis or Kafka is down during the main action.

1. **Collect API (/api/send, /api/batch)**: An error that reaches the outer catch (database, ClickHouse or Redis) is logged with console.log and answered with HTTP 500; some writes, such as the session-link write, catch their own errors and the request still succeeds (`src/app/api/send/route.ts:326`, `src/app/api/send/route.ts:327`, `src/lib/response.ts:69`, `src/app/api/send/route.ts:277`; verified: yes)
2. **Tracker script (script.js)**: The tracker does not retry: a network error is swallowed, and an error response only clears the cache token, so the event is not sent again (`src/tracker/index.ts:529`, `src/tracker/index.ts:527`; verified: yes)
3. **Kafka (optional, outside service)**: Kafka errors are swallowed: logged and an empty result returned, so the request still answers 200 and the event is lost (`src/lib/kafka.ts:140`, `src/lib/kafka.ts:142`; verified: yes)
4. **Kafka (optional, outside service)**: Messages over the size limit are dropped and only logged at debug level (`src/lib/kafka.ts:105`; verified: yes)
5. **Collect API (/api/send, /api/batch)**: Identify: a failed session-link write is logged and skipped (`src/app/api/send/route.ts:277`; verified: yes)
6. **Heartbeat (/api/heartbeat)**: The health check does not test any store, so it stays green during these failures (`src/app/api/heartbeat/route.ts:2`; verified: yes)

## Workflows this project does not have

| Kind | Why | Proof | Verified |
|---|---|---|---|
| background job | No queue consumer, scheduler or worker runs in this code. The app only produces to Kafka (the consumer that would fill ClickHouse is not in the repository); the only cron is a GitHub workflow that marks stale issues; container start runs a one-off migration, not recurring work. | `src/lib/kafka.ts:78`, `.github/workflows/stale-issues.yml:4`, `scripts/start-docker.sh:21`, scan of messaging_async | yes |
