<!-- Made by zi-platform render.js from today.json and map.json. Do not edit by hand: change the data and render again. -->

# What exists today

Umami. Everything here is proven by the code; each row names the file and line.

The map covers 2197 files and 105 packages.

## Parts

| ID | Name | Kind | Job | Proof |
|---|---|---|---|---|
| PART-tracker-script | Tracker script | library | Runs on customers' websites, builds the page view and event payload and posts it to the collect API. Built to public/script.js. | `rollup.tracker.config.js:7`, `src/tracker/index.ts:511` |
| PART-recorder-script | Recorder script (session replay and heatmaps) | library | Runs on customers' websites, records page interactions and posts them to the record API. | `src/recorder/index.js:132` |
| PART-dashboard-screens | Dashboard screens | screen | The signed-in web app: websites, reports, boards, links, pixels, teams, settings and admin. | `src/app/(main)/App.tsx:22`, `src/components/hooks/useApi.ts:31` |
| PART-login-screen | Login screens | screen | Username and password login, with a two-factor step. | `src/app/login/page.tsx:6` |
| PART-share-screen | Public share pages | screen | Read-only dashboards opened with a share link, without an account. | `src/app/share/[slug]/[[...path]]/page.tsx:3` |
| PART-collect-api | Collect API (/api/send) | api | Receives page views, custom events, identify calls and errors from the tracker without login, works out the visitor session and saves the event. | `src/app/api/send/route.ts:23`, `src/app/api/send/route.ts:25` |
| PART-batch-api | Batch collect API (/api/batch) | api | Accepts many collect payloads in one request and passes each to the collect API code. | `src/app/api/batch/route.ts:2` |
| PART-record-api | Record API (/api/record) | api | Receives session recordings and heatmap events from the recorder script and saves them. | `src/app/api/record/route.ts:16`, `src/app/api/record/route.ts:217` |
| PART-link-pixel-collect | Link and pixel endpoints (/q/[slug], /p/[slug]) | api | Short links that redirect and tracking pixels that count opens. | `src/app/(collect)/q/[slug]/route.ts:11`, `src/app/(collect)/p/[slug]/route.ts:12` |
| PART-auth-api | Auth API | api | Login, logout, token check and SSO; issues the bearer token the dashboard sends. | `src/app/api/auth/login/route.ts:16`, `src/lib/auth.ts:77` |
| PART-two-factor-api | Two-factor API | api | Sets up, verifies and disables TOTP two-factor login, with backup codes. | `src/app/api/2fa/verify/route.ts:23`, `src/lib/two-factor/crypto.ts:3` |
| PART-analytics-api | Website analytics API | api | Stats, metrics, reports, sessions, replays, errors, segments and exports for one website, behind a permission check. | `src/app/api/websites/[websiteId]/stats/route.ts:20`, `src/app/api/websites/[websiteId]/stats/route.ts:26` |
| PART-account-api | Users, teams, admin and sharing API | api | Manages users, teams, API keys, boards, links, pixels and share links. | `src/app/api/users/route.ts:11`, `src/app/api/teams/route.ts:32`, `src/app/api/admin/users/route.ts:8` |
| PART-compat-api | Old reports API (compat) | api | Keeps the older reports endpoints working. | `src/app/(compat)/compat/api/reports/route.ts:14` |
| PART-mcp-endpoint | MCP endpoint (/mcp) | api | Lets AI assistants query analytics; off unless MCP_ENABLED is 1. | `src/app/mcp/route.ts:44` |
| PART-telemetry-script | Telemetry script | api | Serves a script that loads a pixel reporting the installed version, unless telemetry is disabled. | `src/app/api/scripts/telemetry/route.ts:18` |
| PART-permissions | Permission checks | service | Decides who can view or change each website, team, board, link, pixel and report. | `src/permissions/website.ts:14` |
| PART-query-layer | Query layer | service | All reads and writes. Each analytics query has a PostgreSQL version and a ClickHouse version; runQuery picks one from the environment. | `src/lib/db.ts:26`, `src/lib/db.ts:27`, `src/queries/sql/events/saveEvent.ts:67` |
| PART-postgres | PostgreSQL database | database | Main database through Prisma: users, websites, teams and, when ClickHouse is not set, all analytics data. Optional read replica. | `prisma/schema.prisma:8`, `src/lib/prisma.ts:1`, `src/lib/prisma.ts:753` |
| PART-clickhouse | ClickHouse database (optional) | database | Stores analytics events when CLICKHOUSE_URL is set. | `src/lib/clickhouse.ts:1`, `src/lib/db.ts:23`, `db/clickhouse/schema.sql:2` |
| PART-redis | Redis (optional) | database | Caches lookups and stores login sessions when REDIS_URL is set. | `src/lib/redis.ts:109`, `src/app/api/auth/login/route.ts:64` |
| PART-kafka | Kafka (optional) | external | When enabled with ClickHouse, events are sent to Kafka instead of inserted directly. | `src/lib/kafka.ts:3`, `src/queries/sql/events/saveEvent.ts:270` |
| PART-maxmind-geo | MaxMind GeoLite location database | external | Downloaded at build time; turns visitor IP addresses into country, region and city. | `scripts/build-geo.js:29`, `src/lib/detect.ts:117` |
| PART-api-client-package | @umami/api-client package | library | Typed client for the Umami API, generated from the OpenAPI spec. | `packages/api-client/src/client.ts:49` |
| PART-mcp-package | @umami/mcp package | library | Stand-alone MCP server that answers analytics questions through the API client. | `packages/mcp/src/server.ts:7` |
| PART-db-check-job | Start-up database check and migration | job | Checks the environment and runs Prisma migrations before the app starts. | `scripts/check-db.js:76`, `scripts/check-env.js:22` |
| PART-config | Configuration from environment variables | config | About 90 environment variables switch modes (CLOUD_MODE, PRIVATE_MODE, DISABLE_LOGIN, CLICKHOUSE_URL and more). | `next.config.ts:16`, `src/lib/config.ts:25` |

## Connections

| From | To | How | What | Proof |
|---|---|---|---|---|
| Tracker script | Collect API (/api/send) | sends | Posts page views and events to /api/send (the default endpoint). | `rollup.tracker.config.js:16`, `src/tracker/index.ts:511` |
| Recorder script (session replay and heatmaps) | Record API (/api/record) | sends | Posts recording chunks and heatmap events. | `src/recorder/index.js:132` |
| Batch collect API (/api/batch) | Collect API (/api/send) | imports | Reuses the collect route code for each item. | `src/app/api/batch/route.ts:2` |
| Dashboard screens | Website analytics API | calls | Fetches website stats with the bearer token. | `src/components/hooks/queries/useWebsiteStatsQuery.ts:31`, `src/components/hooks/useApi.ts:31` |
| Collect API (/api/send) | Query layer | writes | Creates sessions and saves events. | `src/app/api/send/route.ts:126`, `src/app/api/send/route.ts:207` |
| Collect API (/api/send) | MaxMind GeoLite location database | reads | Looks up the visitor location from the IP address. | `src/app/api/send/route.ts:91`, `src/lib/detect.ts:117` |
| Record API (/api/record) | Query layer | writes | Saves recordings and heatmap events. | `src/app/api/record/route.ts:217`, `src/app/api/record/route.ts:256` |
| Website analytics API | Permission checks | calls | Checks the user may view the website. | `src/app/api/websites/[websiteId]/stats/route.ts:20` |
| Website analytics API | Query layer | reads | Runs the analytics queries. | `src/app/api/websites/[websiteId]/stats/route.ts:26` |
| Auth API | PostgreSQL database | reads | Reads the user and two-factor record at login. | `src/app/api/auth/login/route.ts:25`, `src/app/api/auth/login/route.ts:37` |
| Auth API | Redis (optional) | writes | Stores the login session when Redis is enabled. | `src/app/api/auth/login/route.ts:65` |
| Query layer | PostgreSQL database | writes | Prisma query when only PostgreSQL is set. | `src/lib/db.ts:38`, `src/queries/sql/events/saveEvent.ts:141` |
| Query layer | ClickHouse database (optional) | writes | Direct insert when ClickHouse is set and Kafka is not. | `src/queries/sql/events/saveEvent.ts:272` |
| Query layer | Kafka (optional) | sends | Event message when Kafka is enabled. | `src/queries/sql/events/saveEvent.ts:270` |
| @umami/mcp package | @umami/api-client package | imports | The MCP server calls Umami through the API client. | `packages/mcp/src/server.ts:2` |
| Start-up database check and migration | PostgreSQL database | writes | Runs prisma migrate deploy. | `scripts/check-db.js:76` |

## Data

| Name | Kind | Kept in | Fields | Private | Proof |
|---|---|---|---|---|---|
| user | table | PostgreSQL database | user_id, username, password, role, created_at, updated_at, deleted_at | yes | `prisma/migrations/01_init/migration.sql:5` |
| session | table | PostgreSQL database | session_id, website_id, hostname, browser, os, device, screen, language, country, subdivision1, subdivision2, city, created_at | yes | `prisma/migrations/01_init/migration.sql:18` |
| website | table | PostgreSQL database | website_id, name, domain, share_id, reset_at, user_id, created_at, updated_at, deleted_at |  | `prisma/migrations/01_init/migration.sql:37` |
| website_event | table | PostgreSQL database | event_id, website_id, session_id, created_at, url_path, url_query, referrer_path, referrer_query, referrer_domain, page_title, event_type, event_name | yes | `prisma/migrations/01_init/migration.sql:52` |
| event_data | table | PostgreSQL database | event_id, website_id, website_event_id, event_key, event_string_value, event_numeric_value, event_date_value, event_data_type, created_at | yes | `prisma/migrations/01_init/migration.sql:70` |
| team | table | PostgreSQL database | team_id, name, access_code, created_at, updated_at | yes | `prisma/migrations/01_init/migration.sql:85` |
| team_user | table | PostgreSQL database | team_user_id, team_id, user_id, role, created_at, updated_at |  | `prisma/migrations/01_init/migration.sql:96` |
| team_website | table | PostgreSQL database | team_website_id, team_id, website_id, created_at |  | `prisma/migrations/01_init/migration.sql:108` |
| session_data | table | PostgreSQL database | session_data_id, website_id, session_id, session_key, string_value, number_value, date_value, data_type, created_at, deleted_at | yes | `prisma/migrations/02_report_schema_session_data/migration.sql:9` |
| report | table | PostgreSQL database | report_id, user_id, website_id, type, name, description, parameters, created_at, updated_at |  | `prisma/migrations/02_report_schema_session_data/migration.sql:25` |
| segment | table | PostgreSQL database | segment_id, website_id, type, name, parameters, created_at, updated_at |  | `prisma/migrations/11_add_segment/migration.sql:2` |
| revenue | table | PostgreSQL database | revenue_id, website_id, session_id, event_id, event_name, currency, revenue, created_at | yes | `prisma/migrations/13_add_revenue/migration.sql:2` |
| link | table | PostgreSQL database | link_id, name, url, slug, user_id, team_id, created_at, updated_at, deleted_at |  | `prisma/migrations/14_add_link_and_pixel/migration.sql:11` |
| pixel | table | PostgreSQL database | pixel_id, name, slug, user_id, team_id, created_at, updated_at, deleted_at |  | `prisma/migrations/14_add_link_and_pixel/migration.sql:26` |
| share | table | PostgreSQL database | share_id, entity_id, name, share_type, slug, parameters, created_at, updated_at |  | `prisma/migrations/15_add_share/migration.sql:2` |
| board | table | PostgreSQL database | board_id, type, name, description, parameters, slug, user_id, team_id, created_at, updated_at |  | `prisma/migrations/16_boards/migration.sql:2` |
| session_replay | table | PostgreSQL database | replay_id, website_id, session_id, visit_id, chunk_index, events, event_count, started_at, ended_at, created_at | yes | `prisma/migrations/19_add_session_replay/migration.sql:11` |
| session_replay_saved | table | PostgreSQL database | saved_replay_id, name, website_id, visit_id, created_at, updated_at |  | `prisma/migrations/19_add_session_replay/migration.sql:35` |
| heatmap_event | table | PostgreSQL database | heatmap_event_id, website_id, session_id, visit_id, url_path, event_type, x, y, page_x, page_y, page_w, viewport_w, viewport_h, page_h, scroll_pct, created_at | yes | `prisma/migrations/20_add_heatmap/migration.sql:8` |
| session_link | table | PostgreSQL database | website_id, session_id, distinct_id, created_at | yes | `prisma/migrations/21_add_session_link/migration.sql:2` |
| two_factor_auth | table | PostgreSQL database | id, user_id, secret, is_enabled, created_at, updated_at | yes | `prisma/migrations/22_add_2fa/migration.sql:8` |
| two_factor_backup_code | table | PostgreSQL database | id, user_id, code_hash, used, created_at | yes | `prisma/migrations/22_add_2fa/migration.sql:20` |
| two_factor_otp_used | table | PostgreSQL database | id, user_id, otp, expires_at | yes | `prisma/migrations/22_add_2fa/migration.sql:31` |
| two_factor_rate_limit | table | PostgreSQL database | id, user_id, attempts, locked_until, updated_at |  | `prisma/migrations/22_add_2fa/migration.sql:41` |
| app_setting | table | PostgreSQL database | value |  | `prisma/migrations/22_add_2fa/migration.sql:52` |
| annotation | table | PostgreSQL database | annotation_id, website_id, user_id, date, all_day, note, created_at, updated_at |  | `prisma/migrations/25_add_annotation/migration.sql:2` |
| api_key | table | PostgreSQL database | api_key_id, user_id, name, key_hash, key_prefix, last_used_at, created_at | yes | `prisma/migrations/26_add_api_key/migration.sql:2` |
| error_issue | table | PostgreSQL database | issue_id, website_id, fingerprint, grouping_version, title, status, resolved_at, created_at |  | `prisma/migrations/27_add_error_tracking/migration.sql:1` |
| error_event | table | PostgreSQL database | website_id, event_id, issue_id, session_id, visit_id, created_at, received_at, name, message, stack, frames, tags, handled, url_path, release, environment, browser, os, device | yes | `prisma/migrations/27_add_error_tracking/migration.sql:15` |
| error_rate_limit | table | PostgreSQL database | website_id, bucket, count |  | `prisma/migrations/27_add_error_tracking/migration.sql:40` |
| clickhouse: website_event | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:2` |
| clickhouse: event_data | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:57` |
| clickhouse: session_data | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:76` |
| clickhouse: website_event_stats_hourly | table | ClickHouse database (optional) |  |  | `db/clickhouse/schema.sql:113` |
| clickhouse: website_revenue | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:276` |
| clickhouse: session_replay | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:292` |
| clickhouse: event_data_pivot | table | ClickHouse database (optional) |  |  | `db/clickhouse/schema.sql:320` |
| clickhouse: session_data_pivot | table | ClickHouse database (optional) |  |  | `db/clickhouse/schema.sql:358` |
| clickhouse: heatmap_event | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:394` |
| clickhouse: session_link | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:419` |
| clickhouse: error_event | table | ClickHouse database (optional) |  | yes | `db/clickhouse/schema.sql:431` |

## Dependencies

| Package | Version | Used | Proof |
|---|---|---|---|
| @clickhouse/client | ^1.25.0 | yes | `src/lib/clickhouse.ts:1` |
| @dicebear/core | ^10.7.0 | yes | `src/components/common/Avatar.tsx:1` |
| @dicebear/styles | ^10.6.0 | yes | `src/components/common/Avatar.tsx:2` |
| @playwright/test | ^1.65.1 | yes | `playwright.api.config.ts:2` |
| @prisma/adapter-pg | ^7.10.1 | yes | `scripts/check-db.js:4` |
| @prisma/client | ^7.10.1 | **never imported** | none |
| @prisma/extension-read-replicas | ^0.5.0 | yes | `src/lib/prisma.ts:2` |
| @svgr/cli | ^8.1.0 | **never imported** | none |
| @tanstack/react-query | ^5.108.0 | yes | `src/app/(main)/admin/security/AdminSecurityPage.tsx:6` |
| @umami/api-client | workspace:* | yes | `packages/mcp/src/http.ts:7` |
| @umami/mcp | workspace:* | yes | `src/app/mcp/route.ts:2` |
| @umami/react-zen | ^0.255.0 | yes | `src/app/(main)/App.tsx:2` |
| bcryptjs | ^3.0.2 | yes | `src/lib/password.ts:1` |
| chalk | ^6.0.1 | yes | `scripts/check-db.js:5` |
| chart.js | ^4.6.1 | yes | `src/components/charts/Chart.tsx:2` |
| chartjs-adapter-date-fns | ^3.0.0 | yes | `src/app/Providers.tsx:10` |
| colord | ^2.14.0 | yes | `src/app/(main)/websites/[websiteId]/(reports)/funnels/FunnelChart.tsx:1` |
| date-fns | ^4.4.0 | yes | `src/app/(main)/websites/[websiteId]/(reports)/funnels/EventDataFilterRow.tsx:12` |
| date-fns-tz | ^3.2.0 | yes | `src/app/(main)/websites/[websiteId]/compare/CompareTables.test.tsx:1` |
| debug | ^4.4.3 | yes | `src/app/mcp/route.ts:4` |
| detect-browser | ^5.2.0 | yes | `src/lib/detect.ts:2` |
| dotenv | ^18.0.10 | yes | `next.config.ts:1` |
| esbuild | ^0.28.2 | yes | `scripts/build-prisma-client.js:1` |
| flags | ^4.4.0 | yes | `src/app/.well-known/vercel/flags/route.ts:1` |
| immer | ^11.2.10 | yes | `src/app/(main)/boards/[boardId]/BoardEditBody.tsx:2` |
| ipaddr.js | ^2.5.0 | yes | `src/lib/detect.ts:3` |
| is-ci | ^4.1.0 | yes | `scripts/telemetry.js:3` |
| is-docker | ^4.0.0 | yes | `scripts/telemetry.js:12` |
| is-localhost-ip | ^3.0.1 | yes | `src/lib/detect.test.ts:7` |
| isbot | ^5.2.3 | yes | `src/app/api/record/route.ts:1` |
| jsonwebtoken | ^9.0.3 | yes | `src/lib/jwt.ts:1` |
| jszip | ^3.10.2 | yes | `src/app/api/websites/[websiteId]/export/route.ts:1` |
| kafkajs | ^2.1.0 | yes | `src/lib/kafka.ts:3` |
| lucide-react | ^1.74.0 | yes | `src/app/(main)/websites/[websiteId]/(reports)/heatmaps/Heatmap.tsx:16` |
| maxmind | ^5.1.0 | yes | `src/lib/detect.test.ts:13` |
| motion | ^14.14.0 | yes | `src/components/common/AnimatedDiv.tsx:1` |
| next | 16.4.6 | yes | `docker/proxy.ts:1` |
| next-intl | 4.14.9 | yes | `next.config.ts:2` |
| node-fetch | ^3.2.8 | yes | `scripts/telemetry.js:13` |
| npm-run-all | ^4.1.5 | **never imported** | none |
| otplib | ^13.6.0 | yes | `src/lib/two-factor/totp.test.ts:1` |
| papaparse | ^5.7.1 | yes | `src/app/api/websites/[websiteId]/export/route.ts:2` |
| prisma | ^7.10.1 | yes | `prisma.config.ts:2` |
| prop-types | ^15.8.1 | **never imported** | none |
| punycode | ^2.3.1 | **never imported** | none |
| qrcode | ^1.5.4 | yes | `src/lib/two-factor/totp.ts:2` |
| react | ^19.3.1 | yes | `src/app/(main)/App.tsx:4` |
| react-dom | ^19.3.1 | yes | `src/components/hooks/useReducedMotion.test.tsx:2` |
| react-error-boundary | ^6.1.6 | yes | `src/components/common/ErrorBoundary.tsx:3` |
| react-resizable-panels | ^4.24.0 | yes | `src/app/(main)/boards/[boardId]/BoardEditBody.tsx:4` |
| react-simple-maps | ^5.0.5 | yes | `src/components/metrics/WorldMap.tsx:4` |
| react-window | ^2.5.3 | yes | `src/app/(main)/websites/[websiteId]/realtime/RealtimeLog.tsx:3` |
| redis | ^6.3.1 | yes | `src/lib/redis.ts:2` |
| rrweb | ^2.2.2 | yes | `src/recorder/index.js:1` |
| rrweb-player | 2.1.7 | yes | `src/app/(main)/websites/[websiteId]/replays/[replayId]/ReplayPlayer.tsx:7` |
| semver | ^7.8.6 | yes | `src/store/version.ts:2` |
| serialize-error | ^13.1.0 | yes | `src/app/api/record/route.ts:2` |
| thenby | ^1.4.1 | yes | `src/app/(main)/websites/[websiteId]/(reports)/journeys/Journey.tsx:3` |
| ua-parser-js | ^2.0.10 | yes | `src/lib/detect.ts:6` |
| uuid | ^14.0.3 | yes | `scripts/seed/utils.ts:1` |
| zod | ^4.6.6 | yes | `packages/mcp/src/lib/dates.ts:1` |
| zustand | ^5.1.0 | yes | `src/components/hooks/useGlobalState.ts:1` |
| @biomejs/biome | ^2.6.8 | **never imported** | none |
| @eloqnt/cli | ^0.6.33 | yes | `.eloqnt/config.ts:1` |
| @netlify/plugin-nextjs | ^5.16.8 | **never imported** | none |
| @rollup/plugin-commonjs | ^29.0.3 | yes | `rollup.recorder.config.js:2` |
| @rollup/plugin-node-resolve | ^16.0.3 | yes | `rollup.recorder.config.js:3` |
| @rollup/plugin-replace | ^6.0.3 | yes | `rollup.recorder.config.js:4` |
| @rollup/plugin-terser | ^1.0.2 | yes | `rollup.recorder.config.js:5` |
| @rollup/plugin-typescript | ^12.3.1 | yes | `rollup.tracker.config.js:4` |
| @testing-library/jest-dom | ^7.0.1 | yes | `src/test/setup.ts:1` |
| @testing-library/react | ^16.3.3 | yes | `src/app/(main)/websites/[websiteId]/(reports)/funnels/FunnelExpandedView.test.tsx:1` |
| @testing-library/user-event | ^14.6.12 | yes | `src/test/render.tsx:9` |
| @types/jest | ^30.0.0 | **never imported** | none |
| @types/node | ^26.6.6 | **never imported** | none |
| @types/qrcode | ^1.5.6 | **never imported** | none |
| @types/react | ^19.3.0 | **never imported** | none |
| @types/react-dom | ^19.3.0 | **never imported** | none |
| babel-plugin-react-compiler | 19.1.0-rc.2 | **never imported** | none |
| jsdom | ^30.1.3 | **never imported** | none |
| msw | ^3.0.6 | yes | `src/test/msw/handlers.ts:1` |
| openapi-typescript | ^7.13.0 | yes | `scripts/generate-api-client.ts:14` |
| postcss | ^8.5.33 | **never imported** | none |
| postcss-flexbugs-fixes | ^5.0.2 | **never imported** | none |
| postcss-preset-env | 11.6.1 | **never imported** | none |
| rollup | ^4.68.5 | **never imported** | none |
| tar | 8.0.5 | yes | `scripts/build-geo.js:8` |
| tsup | ^8.5.0 | yes | `packages/api-client/tsup.config.ts:1` |
| tsx | ^4.23.15 | **never imported** | none |
| typescript | ^6.0.3 | yes | `src/openapi/discover.ts:3` |
| vite | ^8.3.8 | **never imported** | none |
| vitest | ^5.1.0 | yes | `packages/api-client/src/client.test.ts:1` |
| zod-openapi | ^6.0.2 | yes | `src/app/api/2fa/disable/contract.generated.ts:3` |
| @types/node | ^26.4.0 | **never imported** | none |
| tsup | ^8.5.0 | yes | `packages/api-client/tsup.config.ts:1` |
| typescript | ^6.0.3 | yes | `src/openapi/discover.ts:3` |
| vitest | ^5.0.3 | yes | `packages/api-client/src/client.test.ts:1` |
| @modelcontextprotocol/server | ^2.3.1 | yes | `packages/mcp/src/http.ts:1` |
| @umami/api-client | ^0.81.0 | yes | `packages/mcp/src/http.ts:7` |
| zod | ^4.6.6 | yes | `packages/mcp/src/lib/dates.ts:1` |
| @modelcontextprotocol/client | ^2.3.1 | yes | `packages/mcp/src/server.test.ts:1` |
| @types/node | ^26.4.0 | **never imported** | none |
| tsup | ^8.5.0 | yes | `packages/api-client/tsup.config.ts:1` |
| typescript | ^6.0.3 | yes | `src/openapi/discover.ts:3` |
| vitest | ^5.0.3 | yes | `packages/api-client/src/client.test.ts:1` |

## Hosting

| What | Proof |
|---|---|
| Docker image built from node 22 alpine, published to GHCR and Docker Hub by GitHub Actions. | `Dockerfile:1`, `.github/workflows/cd.yml:39` |
| Docker Compose file runs the app with a PostgreSQL 15 container. | `docker-compose.yml:4`, `docker-compose.yml:24` |
| Can be deployed to Vercel, Netlify and Heroku from config in the repo. | `vercel.json:3`, `netlify.toml:5`, `app.json:7` |
| A separate cloud build pushes a Docker image for Umami Cloud; cloud mode is switched on by CLOUD_MODE and needs ClickHouse and Redis. | `.github/workflows/cd-cloud.yml:24`, `scripts/check-env.js:26` |
| CI runs lint, OpenAPI checks, unit tests and a build on Node 22. | `.github/workflows/ci.yml:37`, `.github/workflows/ci.yml:39` |

## Key action: Record a page view

It is what the product exists for, it runs on every page of every customer website, and it handles visitors' personal data (IP address, device, location).

1. **Tracker script**: Posts the page view to the collect endpoint with keepalive. (`src/tracker/index.ts:325`, `src/tracker/index.ts:511`)
2. **Collect API (/api/send)**: Validates the payload with no login and checks the website exists. (`src/app/api/send/route.ts:25`, `src/app/api/send/route.ts:79`)
3. **MaxMind GeoLite location database**: Gets device, browser and location from the request and IP. (`src/app/api/send/route.ts:91`)
4. **Collect API (/api/send)**: Drops bots, then builds a session id by hashing website, IP, user agent and a rotating salt. (`src/app/api/send/route.ts:97`, `src/lib/collection-session.ts:111`)
5. **Query layer**: Creates the session if needed and saves the event through runQuery. (`src/app/api/send/route.ts:126`, `src/app/api/send/route.ts:207`, `src/queries/sql/events/saveEvent.ts:67`)
6. **PostgreSQL database**: Writes a website_event row (PostgreSQL only setup). (`src/queries/sql/events/saveEvent.ts:141`)
7. **Kafka (optional)**: Or, with ClickHouse and Kafka, sends the event to Kafka; with ClickHouse only, inserts into ClickHouse. (`src/queries/sql/events/saveEvent.ts:270`, `src/queries/sql/events/saveEvent.ts:272`)
