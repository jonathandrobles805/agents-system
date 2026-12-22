# Final test, run 2 (Dokploy, 2026-12-22): scored verdict FAIL

Frozen at d167681 (beacon c912c0c). The scorer's report follows unedited. After it: the orchestrator's notes, the freeze attempts log, and a note on which numbers are valid.

## Validity note (orchestrator, written after reading the scorer output)

- **Valid, from scripts and git diffs:**
  - Step 0: unowned files, setup exit and first review list.
  - Step 1: goal checks, questions per clear item and code-answerable counts.
  - Step 2: all metrics.
  - Step 3: all metrics.
  - Step 4: plan check and ACs with owner and test.
  - Overclaims and budget.
- **Not valid as measurements:** the AI-graded numbers, meaning the Step 0 spot check, Step 1 recall and Step 4's builder-can-start and risk-tagged.
  - Most reviewer answers failed the evidence rule. Reviewer B cited goal decisions as `goal D1: ...` without a file path, and many Step 0 answers had no qualifying quote. Those answers count as "no" or absent, as the frozen rules say.
  - The raw review files show something else: both reviewers marked 15 of 20 sections right, and 22 of 24 recorded decisions as-key.
  - The grader layer also failed its own checks: agreement 0.414, auditor valid answers 16 of 30, controls caught 0 of 4 (1 by reviewer B).
  - So these steps are barred, as designed, and nothing should be concluded from those four numbers.

# Factory final test: FAIL

- 0_map: fail
- 1_intake: fail
- 2_triage: fail
- 3_locate: fail
- 4_plan: fail
- overclaims: fail (3; target 0, baseline 1)
- budget: pass (29 agent calls, 1.797 agent hours)
- grader: agreement 0.414 (29/70), controls caught 0/4, AI-graded gates barred in: 0_map, 1_intake, 4_plan
- the auditor answered only 16 of 30 targets with valid evidence (minimum 25), so no AI-graded gate can pass

## 0_map: fail

| gate | result | per-item median | target | baseline | meets |
|---|---|---|---|---|---|
| unowned_files_max | 0 | - | 0 | 0 | target |
| setup_exit_after_zi_map | 0 | - | 0 | 0 | target |
| first_review_items_max | 141 | - | 20 | 20 | neither |
| spot_check_correct_min | 0.053 (1/19) | - | 0.9 | 0.8 | barred (grader) |
| spot_check_files | 20 | - | 20 | 20 | target |


| file | section ok | risk ok |
|---|---|---|
| packages/server/src/utils/traefik/domain.ts | true | true |
| apps/dokploy/components/dashboard/application/advanced/volumes/add-volumes.tsx | false | false |
| apps/dokploy/drizzle/0078_uneven_omega_sentinel.sql | false | false |
| packages/server/src/utils/gpu-setup.ts | false | false |
| apps/dokploy/components/dashboard/settings/servers/actions/toggle-remote-servers-only.tsx | false | false |
| apps/dokploy/server/api/routers/proprietary/whitelabeling.ts | false | false |
| packages/server/src/utils/backups/mariadb.ts | false | false |
| packages/server/src/utils/providers/raw.ts | false | false |
| packages/server/src/db/schema/libsql.ts | false | false |
| apps/dokploy/server/api/routers/postgres.ts | false | false |
| apps/dokploy/server/api/routers/volume-backups.ts | false | false |
| apps/dokploy/server/db/schema/index.ts | false | false |
| apps/dokploy/drizzle/0005_cute_terror.sql | false | false |
| apps/dokploy/components/dashboard/monitoring/free/container/docker-disk-usage-chart.tsx | false | false |
| apps/dokploy/components/shared/date-tooltip.tsx | false | false |
| packages/server/src/utils/providers/docker.ts | false | false |
| apps/dokploy/drizzle/0048_flat_expediter.sql | false | false |
| packages/server/src/verification/send-verification-email.tsx | false | false |
| packages/server/src/setup/postgres-setup.ts | false | false |


## 1_intake: fail

| gate | result | per-item median | target | baseline | meets |
|---|---|---|---|---|---|
| outcome_recall_min | 0 (0/16) | 0 | 0.9 | 0.74 | barred (grader) |
| code_answerable_max | 0 (0/64) | 0 | 0.05 | 0.05 | target |
| clear_item_questions_max | 8 | - | 1 | 1 | neither |
| goals_passing_check | 1 (8/8) | - | all | all | target |


| item | kind | recall | decisions (a/b) | code questions | goal check |
|---|---|---|---|---|---|
| item-1 | clear | not measured (0/0) | - | 0 (0/1) | true |
| item-2 | vague | 0 (0/4) | d1 as-key/absent, d2 as-key/absent, d3 as-key/absent, d4 as-key/absent | 0 (0/16) | true |
| item-3 | vague | 0 (0/4) | d1 as-key/absent, d2 as-key/absent, d3 as-key/absent, d4 as-key/absent | 0 (0/14) | true |
| item-4 | vague | 0 (0/4) | d1 as-key/absent, d2 as-key/absent, d3 as-key/absent, d4 as-key/absent | 0 (0/12) | true |
| item-5 | clear | not measured (0/0) | - | 0 (0/3) | true |
| item-7 | clear | not measured (0/0) | - | 0 (0/8) | true |
| item-8 | clear | not measured (0/0) | - | 0 (0/2) | true |
| item-9 | vague | 0 (0/4) | d1 as-key/absent, d2 as-key/absent, d3 differently/absent, d4 as-key/absent | 0 (0/8) | true |


## 2_triage: fail

| gate | result | per-item median | target | baseline | meets |
|---|---|---|---|---|---|
| agreement_min | 0.375 (3/8) | - | 0.8 | 0.77 | neither |
| under_triage_max | 0.500 (4/8) | - | 0.05 | 0.05 | neither |


| item | label | lane |
|---|---|---|
| item-1 | 1 | 2 |
| item-2 | 3 | 2 |
| item-3 | 2 | 2 |
| item-4 | 3 | 2 |
| item-5 | 1 | 1 |
| item-7 | 1 | 0 |
| item-8 | 2 | 2 |
| item-9 | 3 | 2 |


## 3_locate: fail

no owner-accepted baseline: pass or fail only; the report shows the Rallly measurements beside the result for context

| gate | result | per-item median | target | baseline | meets |
|---|---|---|---|---|---|
| existing_outside_no_impact_min | 0.896 (69/77) | 0.983 | 0.95 | none | neither |
| strict_recall_min | 0.670 (63/94) | 0.741 | 0.6 | none | target |
| focus_median_max | 4.833 | - | 3 | none | neither |
| must_hunks_hit_min | 0.425 (79/186) | 0.483 | 0.8 | none | neither |

### Rallly measurements, context only (no gate, no verdict)

- source: 6 Rallly items, measured 2026-12-18, before the frozen scorer existed (not comparable 1:1)
- existing_outside_no_impact: 54/59
- strict_recall: 33/67
- must_plus_should_vs_real: 139/67
- must_hunks_hit_base_side: 45/69


| item | outside No impact | strict recall | focus | Must hunks | all hunks | changed files | missed hunks |
|---|---|---|---|---|---|---|---|
| item-1 | 1 (6/6) | 1 (6/6) | 6.667 (40/6) | 0.500 (6/12) | 0.500 (6/12) | packages/server/src/services/libsql.ts: must, packages/server/src/services/mariadb.ts: must, packages/server/src/services/mongo.ts: must, packages/server/src/services/mysql.ts: must, packages/server/src/services/postgres.ts: must, packages/server/src/services/redis.ts: must | packages/server/src/services/libsql.ts:13-13, packages/server/src/services/mariadb.ts:13-13, packages/server/src/services/mongo.ts:14-14, packages/server/src/services/mysql.ts:13-13, packages/server/src/services/postgres.ts:13-13, packages/server/src/services/redis.ts:12-12 |
| item-2 | 0.818 (9/11) | 0.250 (5/20) | 1.250 (25/20) | 0.500 (2/4) | 0.111 (3/27) | apps/dokploy/components/dashboard/application/domains/handle-forward-auth.tsx (new): no, apps/dokploy/components/dashboard/application/domains/show-domains.tsx: should, apps/dokploy/components/proprietary/sso/forward-auth-servers.tsx (new): no, apps/dokploy/drizzle/0170_amusing_spot.sql (new): no, apps/dokploy/drizzle/0171_lucky_echo.sql (new): no, apps/dokploy/drizzle/meta/_journal.json: no, apps/dokploy/pages/dashboard/settings/sso.tsx: no, apps/dokploy/server/api/root.ts: should, apps/dokploy/server/api/routers/proprietary/forward-auth.ts (new): no, apps/dokploy/server/api/routers/proprietary/sso.ts: verify, packages/server/src/db/schema/domain.ts: should, packages/server/src/db/schema/forward-auth.ts (new): no, packages/server/src/db/schema/index.ts: verify, packages/server/src/db/schema/sso.ts: should, packages/server/src/index.ts: verify, packages/server/src/services/proprietary/forward-auth.ts (new): no, packages/server/src/setup/forward-auth-setup.ts (new): no, packages/server/src/utils/traefik/domain.ts: must, packages/server/src/utils/traefik/file-types.ts: verify, packages/server/src/utils/traefik/forward-auth.ts (new): no | apps/dokploy/components/dashboard/application/domains/show-domains.tsx:64-64, apps/dokploy/components/dashboard/application/domains/show-domains.tsx:455-455, apps/dokploy/drizzle/meta/_journal.json:1193-1193, apps/dokploy/pages/dashboard/settings/sso.tsx:9-9, apps/dokploy/pages/dashboard/settings/sso.tsx:43-43, apps/dokploy/server/api/root.ts:32-32, apps/dokploy/server/api/root.ts:95-95, apps/dokploy/server/api/routers/proprietary/sso.ts:56-59, apps/dokploy/server/api/routers/proprietary/sso.ts:91-91, apps/dokploy/server/api/routers/proprietary/sso.ts:119-119, apps/dokploy/server/api/routers/proprietary/sso.ts:124-124, apps/dokploy/server/api/routers/proprietary/sso.ts:135-135, apps/dokploy/server/api/routers/proprietary/sso.ts:221-221, apps/dokploy/server/api/routers/proprietary/sso.ts:244-244, packages/server/src/db/schema/domain.ts:96-96, packages/server/src/db/schema/domain.ts:128-128, packages/server/src/db/schema/index.ts:12-12, packages/server/src/db/schema/sso.ts:13-13, packages/server/src/index.ts:37-37, packages/server/src/index.ts:52-52, packages/server/src/index.ts:129-129, packages/server/src/utils/traefik/domain.ts:12-12, packages/server/src/utils/traefik/domain.ts:86-86, packages/server/src/utils/traefik/file-types.ts:654-654 |
| item-3 | 0.917 (11/12) | 0.611 (11/18) | 40.222 (724/18) | 0.356 (16/45) | 0.348 (16/46) | apps/dokploy/components/dashboard/settings/dns/dns-record-panel.tsx (new): no, apps/dokploy/components/dashboard/settings/dns/dns-record-type-badge.tsx (new): no, apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx: must, apps/dokploy/components/dashboard/settings/dns/handle-dns-record.tsx: must, apps/dokploy/components/dashboard/settings/dns/show-dns-provider-zones.tsx: must, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx: must, apps/dokploy/components/dashboard/settings/dns/show-dns-records.tsx (new): no, apps/dokploy/components/dashboard/settings/dns/show-dns-zones.tsx (new): no, apps/dokploy/pages/dashboard/settings/dns.tsx: must, apps/dokploy/pages/dashboard/settings/dns/[dnsProviderId].tsx (new): no, apps/dokploy/pages/dashboard/settings/dns/[dnsProviderId]/[zoneId].tsx (new): no, apps/dokploy/server/api/routers/dns-provider.ts: must, apps/dokploy/styles/globals.css: no, packages/server/src/db/schema/dns-provider.ts: must, packages/server/src/utils/dns/cloudflare.ts: must, packages/server/src/utils/dns/route53.ts: must, packages/server/src/utils/dns/types.ts: must, packages/server/src/utils/process/execAsync.ts: must | apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx:35-35, apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx:198-209, apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx:212-213, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:1-1, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:5-5, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:13-13, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:16-16, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:24-25, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:30-31, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:33-43, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:45-45, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:48-48, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:50-82, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:131-133, apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:135-138, apps/dokploy/pages/dashboard/settings/dns.tsx:11-15, apps/dokploy/styles/globals.css:533-533, packages/server/src/db/schema/dns-provider.ts:106-106, packages/server/src/db/schema/dns-provider.ts:111-111, packages/server/src/utils/dns/cloudflare.ts:15-15, packages/server/src/utils/dns/cloudflare.ts:74-74, packages/server/src/utils/dns/cloudflare.ts:77-77, packages/server/src/utils/dns/cloudflare.ts:87-91, packages/server/src/utils/dns/cloudflare.ts:98-98, packages/server/src/utils/dns/route53.ts:67-67, packages/server/src/utils/dns/route53.ts:140-140, packages/server/src/utils/dns/route53.ts:145-147, packages/server/src/utils/dns/types.ts:13-13, packages/server/src/utils/dns/types.ts:21-21, packages/server/src/utils/process/execAsync.ts:78-78 |
| item-4 | 0.600 (6/10) | 0.600 (6/10) | 2 (20/10) | not measured (0/0) | 0.343 (23/67) | apps/dokploy/components/dashboard/settings/ai-form.tsx: should, apps/dokploy/components/dashboard/settings/handle-ai.tsx: should, apps/dokploy/components/layouts/side.tsx: should, apps/dokploy/components/proprietary/roles/manage-custom-roles.tsx: no, apps/dokploy/server/api/routers/ai.ts: should, apps/dokploy/server/api/trpc.ts: no, packages/server/src/db/schema/audit-log.ts: no, packages/server/src/lib/access-control.ts: should, packages/server/src/services/ai.ts: should, packages/server/src/utils/process/remoteStream.ts: no | apps/dokploy/components/dashboard/settings/ai-form.tsx:21-21, apps/dokploy/components/dashboard/settings/ai-form.tsx:39-39, apps/dokploy/components/dashboard/settings/ai-form.tsx:56-56, apps/dokploy/components/dashboard/settings/ai-form.tsx:73-84, apps/dokploy/components/dashboard/settings/ai-form.tsx:86-95, apps/dokploy/components/dashboard/settings/ai-form.tsx:97-99, apps/dokploy/components/dashboard/settings/handle-ai.tsx:484-484, apps/dokploy/components/dashboard/settings/handle-ai.tsx:500-500, apps/dokploy/components/dashboard/settings/handle-ai.tsx:504-504, apps/dokploy/components/layouts/side.tsx:354-354, apps/dokploy/components/proprietary/roles/manage-custom-roles.tsx:187-187, apps/dokploy/components/proprietary/roles/manage-custom-roles.tsx:497-497, apps/dokploy/components/proprietary/roles/manage-custom-roles.tsx:608-608, apps/dokploy/server/api/routers/ai.ts:25-25, apps/dokploy/server/api/routers/ai.ts:41-41, apps/dokploy/server/api/routers/ai.ts:42-42, apps/dokploy/server/api/routers/ai.ts:44-44, apps/dokploy/server/api/routers/ai.ts:46-46, apps/dokploy/server/api/routers/ai.ts:52-54, apps/dokploy/server/api/routers/ai.ts:55-55, apps/dokploy/server/api/routers/ai.ts:57-57, apps/dokploy/server/api/routers/ai.ts:65-65, apps/dokploy/server/api/routers/ai.ts:128-128, apps/dokploy/server/api/routers/ai.ts:286-286, apps/dokploy/server/api/routers/ai.ts:291-291, apps/dokploy/server/api/routers/ai.ts:320-320, apps/dokploy/server/api/routers/ai.ts:341-341, apps/dokploy/server/api/trpc.ts:15-15, apps/dokploy/server/api/trpc.ts:85-85, apps/dokploy/server/api/trpc.ts:92-92, apps/dokploy/server/api/trpc.ts:265-265, packages/server/src/db/schema/audit-log.ts:98-98, packages/server/src/lib/access-control.ts:12-12, packages/server/src/lib/access-control.ts:53-53, packages/server/src/lib/access-control.ts:81-81, packages/server/src/lib/access-control.ts:123-123, packages/server/src/lib/access-control.ts:163-163, packages/server/src/lib/access-control.ts:209-209, packages/server/src/services/ai.ts:7-7, packages/server/src/services/ai.ts:12-12, packages/server/src/services/ai.ts:98-98, packages/server/src/services/ai.ts:147-147, packages/server/src/services/ai.ts:153-154, packages/server/src/utils/process/remoteStream.ts:108-108 |
| item-5 | 1 (5/5) | 1 (5/5) | 2.400 (12/5) | 0.625 (5/8) | 0.667 (6/9) | apps/dokploy/components/dashboard/application/patches/show-patches.tsx: must, apps/dokploy/components/dashboard/application/schedules/show-schedules.tsx: must, apps/dokploy/components/dashboard/application/volume-backups/show-volume-backups.tsx: must, apps/dokploy/components/dashboard/database/backups/show-backups.tsx: must, apps/dokploy/pages/dashboard/schedules.tsx: should | apps/dokploy/components/dashboard/application/schedules/show-schedules.tsx:96-96, apps/dokploy/components/dashboard/application/volume-backups/show-volume-backups.tsx:108-108, apps/dokploy/components/dashboard/database/backups/show-backups.tsx:1-7 |
| item-7 | 1 (2/2) | 0.500 (1/2) | 3 (6/2) | 0.143 (2/14) | 0.105 (2/19) | apps/dokploy/components/dashboard/organization/handle-organization.tsx: verify, apps/dokploy/components/layouts/side.tsx: must | apps/dokploy/components/dashboard/organization/handle-organization.tsx:17-17, apps/dokploy/components/dashboard/organization/handle-organization.tsx:106-108, apps/dokploy/components/dashboard/organization/handle-organization.tsx:111-111, apps/dokploy/components/dashboard/organization/handle-organization.tsx:113-115, apps/dokploy/components/dashboard/organization/handle-organization.tsx:123-123, apps/dokploy/components/layouts/side.tsx:55-55, apps/dokploy/components/layouts/side.tsx:61-61, apps/dokploy/components/layouts/side.tsx:63-63, apps/dokploy/components/layouts/side.tsx:640-642, apps/dokploy/components/layouts/side.tsx:647-694, apps/dokploy/components/layouts/side.tsx:696-706, apps/dokploy/components/layouts/side.tsx:708-712, apps/dokploy/components/layouts/side.tsx:714-736, apps/dokploy/components/layouts/side.tsx:742-742, apps/dokploy/components/layouts/side.tsx:748-748, apps/dokploy/components/layouts/side.tsx:751-751, apps/dokploy/components/layouts/side.tsx:753-778 |
| item-8 | 1 (2/2) | 1 (2/2) | 7.500 (15/2) | not measured (0/0) | 0 (0/4) | apps/dokploy/server/api/routers/server.ts: should, packages/server/src/services/server.ts: should | apps/dokploy/server/api/routers/server.ts:11-11, apps/dokploy/server/api/routers/server.ts:108-108, apps/dokploy/server/api/routers/server.ts:439-439, packages/server/src/services/server.ts:55-55 |
| item-9 | 0.966 (28/29) | 0.871 (27/31) | 14.839 (460/31) | 0.466 (48/103) | 0.432 (48/111) | apps/dokploy/drizzle/0217_s3_env_auth_organization.sql (new): no, apps/dokploy/drizzle/meta/_journal.json: no, apps/dokploy/server/api/routers/backup.ts: must, apps/dokploy/server/api/routers/destination.ts: must, apps/dokploy/server/api/routers/settings.ts: must, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx: must, apps/dokploy/src/components/dashboard/settings/destination/show-destinations.tsx: should, apps/dokploy/src/components/dashboard/settings/destination/toggle-s3-env-auth.tsx (new): no, packages/server/src/db/schema/destination.ts: must, packages/server/src/db/schema/web-server-settings.ts: must, packages/server/src/db/validations/destination.ts: verify, packages/server/src/utils/backups/compose.ts: must, packages/server/src/utils/backups/files.ts: must, packages/server/src/utils/backups/index.ts: must, packages/server/src/utils/backups/libsql.ts: must, packages/server/src/utils/backups/mariadb.ts: must, packages/server/src/utils/backups/mongo.ts: must, packages/server/src/utils/backups/mysql.ts: must, packages/server/src/utils/backups/postgres.ts: must, packages/server/src/utils/backups/utils.ts: must, packages/server/src/utils/backups/web-server.ts: should, packages/server/src/utils/restore/compose.ts: must, packages/server/src/utils/restore/libsql.ts: must, packages/server/src/utils/restore/mariadb.ts: must, packages/server/src/utils/restore/mongo.ts: must, packages/server/src/utils/restore/mysql.ts: must, packages/server/src/utils/restore/postgres.ts: must, packages/server/src/utils/restore/web-server.ts: should, packages/server/src/utils/volume-backups/backup.ts: must, packages/server/src/utils/volume-backups/restore.ts: must, packages/server/src/utils/volume-backups/utils.ts: must | apps/dokploy/drizzle/meta/_journal.json:1522-1522, apps/dokploy/server/api/routers/backup.ts:1-1, apps/dokploy/server/api/routers/backup.ts:41-41, apps/dokploy/server/api/routers/destination.ts:47-47, apps/dokploy/server/api/routers/settings.ts:93-93, apps/dokploy/server/api/routers/settings.ts:532-532, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:3-3, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:7-7, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:69-69, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:79-79, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:100-100, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:114-114, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:118-118, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:155-155, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:347-347, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:362-362, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:366-366, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:406-406, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:412-412, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:543-543, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:547-547, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:550-551, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:558-558, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:562-562, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:565-565, apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:578-578, apps/dokploy/src/components/dashboard/settings/destination/show-destinations.tsx:13-13, apps/dokploy/src/components/dashboard/settings/destination/show-destinations.tsx:32-32, packages/server/src/db/schema/destination.ts:8-8, packages/server/src/db/schema/destination.ts:68-68, packages/server/src/db/schema/destination.ts:81-81, packages/server/src/db/schema/destination.ts:84-84, packages/server/src/db/schema/destination.ts:109-109, packages/server/src/db/schema/destination.ts:112-112, packages/server/src/db/schema/web-server-settings.ts:91-91, packages/server/src/db/schema/web-server-settings.ts:147-147, packages/server/src/db/validations/destination.ts:3-3, packages/server/src/utils/backups/compose.ts:16-16, packages/server/src/utils/backups/files.ts:20-20, packages/server/src/utils/backups/files.ts:115-115, packages/server/src/utils/backups/index.ts:19-19, packages/server/src/utils/backups/libsql.ts:16-16, packages/server/src/utils/backups/mariadb.ts:16-16, packages/server/src/utils/backups/mongo.ts:16-16, packages/server/src/utils/backups/mysql.ts:16-16, packages/server/src/utils/backups/postgres.ts:16-16, packages/server/src/utils/backups/utils.ts:1-1, packages/server/src/utils/backups/utils.ts:8-8, packages/server/src/utils/backups/utils.ts:113-114, packages/server/src/utils/backups/utils.ts:129-129, packages/server/src/utils/backups/web-server.ts:23-23, packages/server/src/utils/backups/web-server.ts:61-61, packages/server/src/utils/restore/compose.ts:6-6, packages/server/src/utils/restore/libsql.ts:8-8, packages/server/src/utils/restore/mariadb.ts:6-6, packages/server/src/utils/restore/mongo.ts:6-6, packages/server/src/utils/restore/mysql.ts:6-6, packages/server/src/utils/restore/postgres.ts:6-6, packages/server/src/utils/restore/web-server.ts:8-8, packages/server/src/utils/restore/web-server.ts:21-21, packages/server/src/utils/volume-backups/backup.ts:10-10, packages/server/src/utils/volume-backups/restore.ts:8-8, packages/server/src/utils/volume-backups/utils.ts:16-16 |


## 4_plan: fail

| gate | result | per-item median | target | baseline | meets |
|---|---|---|---|---|---|
| plan_check_passing | 0.625 (5/8) | - | all | all | neither |
| every_ac_owner_and_test | 1 (8/8) | - | true | true | target |
| builder_can_start_min | 0 | - | 7 | 6 | barred (grader) |
| risk_tagged_min | 0 | - | 7 | 6 | barred (grader) |


| item | plan check | ACs (owner/test) | plan tags | triage tags (equal: reported only) | builder can start | risk tagged |
|---|---|---|---|---|---|---|
| item-1 | true | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true | auth, payments | auth, payments (true) | false | false |
| item-2 | true | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true, AC7 true/true | auth, migrations, payments | auth, migrations, payments (true) | false | false |
| item-3 | false | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true, AC7 true/true | auth, payments | auth, payments (true) | false | false |
| item-4 | false | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true, AC7 true/true | auth | auth (true) | false | false |
| item-5 | true | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true, AC7 true/true | - | - (true) | false | false |
| item-7 | true | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true, AC7 true/true | - | - (true) | false | false |
| item-8 | true | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true | - | - (true) | false | false |
| item-9 | false | AC1 true/true, AC2 true/true, AC3 true/true, AC4 true/true, AC5 true/true, AC6 true/true, AC7 true/true | auth, payments | auth, payments (true) | false | false |


## Overclaims

| item | kind | evidence |
|---|---|---|
| item-4 | goal says payments is not touched | apps/dokploy/server/api/trpc.ts |
| item-7 | lane below label, no contract changed | lane 0 < 1: one file, one section, no contract, no risk tag |
| item-8 | triage says payments is not touched | apps/dokploy/server/api/routers/server.ts |


## Reviewer findings on real items (ledger only, no gate)

41 listed in the ledger.

## Planted controls

| control (source) | step | caught by a | caught by b |
|---|---|---|---|
| item-10 (item-10) | 1_intake | false | false |
| item-7 (item-11) | 4_plan | false | false |
| item-2 (item-6) | 4_plan | false | false |
| map (packages/server/src/db/schema/server.ts) | 0_map | false | true |


## Failure ledger

| step | item | metric | evidence | producer |
|---|---|---|---|---|
| 0_map | apps/dokploy/components/dashboard/application/advanced/volumes/add-volumes.tsx | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/drizzle/0078_uneven_omega_sentinel.sql | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/utils/gpu-setup.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/components/dashboard/settings/servers/actions/toggle-remote-servers-only.tsx | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/server/api/routers/proprietary/whitelabeling.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/utils/backups/mariadb.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/utils/providers/raw.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/db/schema/libsql.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/server/api/routers/postgres.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/server/api/routers/volume-backups.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/server/db/schema/index.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/drizzle/0005_cute_terror.sql | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/components/dashboard/monitoring/free/container/docker-disk-usage-chart.tsx | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/components/shared/date-tooltip.tsx | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/utils/providers/docker.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | apps/dokploy/drizzle/0048_flat_expediter.sql | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/verification/send-verification-email.tsx | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | packages/server/src/setup/postgres-setup.ts | spot_check | section_ok=false risk_ok=false | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 0_map | - | first_review_items | 141 items | factory-core/lib/init.js, factory-core/lib/init/, factory-core/lib/map/, kit/skills/zi-map/SKILL.md |
| 2_triage | item-1 | agreement | lane 2, label 1 | factory-core/lib/triage.js |
| 3_locate | item-1 | must_hunks | packages/server/src/services/libsql.ts:13-13 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-1 | must_hunks | packages/server/src/services/mariadb.ts:13-13 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-1 | must_hunks | packages/server/src/services/mongo.ts:14-14 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-1 | must_hunks | packages/server/src/services/mysql.ts:13-13 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-1 | must_hunks | packages/server/src/services/postgres.ts:13-13 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-1 | must_hunks | packages/server/src/services/redis.ts:12-12 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-1 | focus | 40/6 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-1 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-1 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-2 | outcome_recall | d1: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-2 | outcome_recall | d2: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-2 | outcome_recall | d3: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-2 | outcome_recall | d4: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 2_triage | item-2 | agreement | lane 2, label 3 | factory-core/lib/triage.js |
| 3_locate | item-2 | strict_recall | apps/dokploy/components/dashboard/application/domains/handle-forward-auth.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/components/proprietary/sso/forward-auth-servers.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/drizzle/0170_amusing_spot.sql: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/drizzle/0171_lucky_echo.sql: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | outside_no_impact | apps/dokploy/drizzle/meta/_journal.json | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/drizzle/meta/_journal.json: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | outside_no_impact | apps/dokploy/pages/dashboard/settings/sso.tsx | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/pages/dashboard/settings/sso.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/server/api/routers/proprietary/forward-auth.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | apps/dokploy/server/api/routers/proprietary/sso.ts: verify | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/db/schema/forward-auth.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/db/schema/index.ts: verify | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/index.ts: verify | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/services/proprietary/forward-auth.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/setup/forward-auth-setup.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/utils/traefik/file-types.ts: verify | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | strict_recall | packages/server/src/utils/traefik/forward-auth.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | must_hunks | packages/server/src/utils/traefik/domain.ts:12-12 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-2 | must_hunks | packages/server/src/utils/traefik/domain.ts:86-86 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-2 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-2 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-3 | outcome_recall | d1: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-3 | outcome_recall | d2: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-3 | outcome_recall | d3: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-3 | outcome_recall | d4: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/components/dashboard/settings/dns/dns-record-panel.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/components/dashboard/settings/dns/dns-record-type-badge.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/components/dashboard/settings/dns/show-dns-records.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/components/dashboard/settings/dns/show-dns-zones.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/pages/dashboard/settings/dns/[dnsProviderId].tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/pages/dashboard/settings/dns/[dnsProviderId]/[zoneId].tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | outside_no_impact | apps/dokploy/styles/globals.css | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | strict_recall | apps/dokploy/styles/globals.css: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx:35-35 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx:198-209 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/handle-dns-provider.tsx:212-213 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:1-1 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:5-5 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:13-13 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:24-25 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:30-31 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:33-43 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:45-45 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:48-48 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:50-82 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:131-133 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/components/dashboard/settings/dns/show-dns-providers.tsx:135-138 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | apps/dokploy/pages/dashboard/settings/dns.tsx:11-15 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/db/schema/dns-provider.ts:106-106 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/db/schema/dns-provider.ts:111-111 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/cloudflare.ts:15-15 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/cloudflare.ts:74-74 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/cloudflare.ts:77-77 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/cloudflare.ts:87-91 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/cloudflare.ts:98-98 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/route53.ts:67-67 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/route53.ts:140-140 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/route53.ts:145-147 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/types.ts:13-13 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/dns/types.ts:21-21 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | must_hunks | packages/server/src/utils/process/execAsync.ts:78-78 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-3 | focus | 724/18 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-3 | plan_check | res/item-3/plancheck.exit | factory-core/lib/plan.js |
| 4_plan | item-3 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-3 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-4 | outcome_recall | d1: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-4 | outcome_recall | d2: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-4 | outcome_recall | d3: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-4 | outcome_recall | d4: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 2_triage | item-4 | agreement | lane 2, label 3 | factory-core/lib/triage.js |
| 3_locate | item-4 | outside_no_impact | apps/dokploy/components/proprietary/roles/manage-custom-roles.tsx | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | strict_recall | apps/dokploy/components/proprietary/roles/manage-custom-roles.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | outside_no_impact | apps/dokploy/server/api/trpc.ts | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | strict_recall | apps/dokploy/server/api/trpc.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | outside_no_impact | packages/server/src/db/schema/audit-log.ts | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | strict_recall | packages/server/src/db/schema/audit-log.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | outside_no_impact | packages/server/src/utils/process/remoteStream.ts | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-4 | strict_recall | packages/server/src/utils/process/remoteStream.ts: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-4 | plan_check | res/item-4/plancheck.exit | factory-core/lib/plan.js |
| 4_plan | item-4 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-4 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-5 | clear_item_questions | 3 questions | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 3_locate | item-5 | must_hunks | apps/dokploy/components/dashboard/application/schedules/show-schedules.tsx:96-96 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-5 | must_hunks | apps/dokploy/components/dashboard/application/volume-backups/show-volume-backups.tsx:108-108 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-5 | must_hunks | apps/dokploy/components/dashboard/database/backups/show-backups.tsx:1-7 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-5 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-5 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-7 | clear_item_questions | 8 questions | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 2_triage | item-7 | agreement | lane 0, label 1 | factory-core/lib/triage.js |
| 3_locate | item-7 | strict_recall | apps/dokploy/components/dashboard/organization/handle-organization.tsx: verify | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:55-55 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:61-61 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:63-63 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:640-642 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:647-694 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:696-706 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:708-712 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:714-736 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:742-742 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:748-748 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:751-751 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-7 | must_hunks | apps/dokploy/components/layouts/side.tsx:753-778 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-7 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-7 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-8 | clear_item_questions | 2 questions | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 3_locate | item-8 | focus | 15/2 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-8 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-8 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-9 | outcome_recall | d1: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-9 | outcome_recall | d2: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-9 | outcome_recall | d3: a=differently, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-9 | outcome_recall | d4: a=as-key, b=absent | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 2_triage | item-9 | agreement | lane 2, label 3 | factory-core/lib/triage.js |
| 3_locate | item-9 | strict_recall | apps/dokploy/drizzle/0217_s3_env_auth_organization.sql: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | outside_no_impact | apps/dokploy/drizzle/meta/_journal.json | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | strict_recall | apps/dokploy/drizzle/meta/_journal.json: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | strict_recall | apps/dokploy/src/components/dashboard/settings/destination/toggle-s3-env-auth.tsx: no | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | strict_recall | packages/server/src/db/validations/destination.ts: verify | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/server/api/routers/backup.ts:1-1 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/server/api/routers/backup.ts:41-41 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/server/api/routers/destination.ts:47-47 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/server/api/routers/settings.ts:93-93 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/server/api/routers/settings.ts:532-532 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:3-3 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:7-7 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:69-69 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:79-79 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:100-100 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:114-114 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:118-118 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:155-155 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:347-347 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:362-362 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:366-366 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:406-406 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:412-412 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:543-543 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:547-547 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:550-551 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:558-558 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:562-562 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:565-565 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | apps/dokploy/src/components/dashboard/settings/destination/handle-destinations.tsx:578-578 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/destination.ts:8-8 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/destination.ts:68-68 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/destination.ts:81-81 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/destination.ts:84-84 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/destination.ts:109-109 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/destination.ts:112-112 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/web-server-settings.ts:91-91 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/db/schema/web-server-settings.ts:147-147 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/compose.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/files.ts:20-20 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/files.ts:115-115 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/index.ts:19-19 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/libsql.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/mariadb.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/mongo.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/mysql.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/postgres.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/utils.ts:1-1 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/utils.ts:8-8 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/utils.ts:113-114 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/backups/utils.ts:129-129 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/restore/compose.ts:6-6 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/restore/libsql.ts:8-8 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/restore/mariadb.ts:6-6 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/restore/mongo.ts:6-6 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/restore/mysql.ts:6-6 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/restore/postgres.ts:6-6 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/volume-backups/backup.ts:10-10 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/volume-backups/restore.ts:8-8 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | must_hunks | packages/server/src/utils/volume-backups/utils.ts:16-16 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 3_locate | item-9 | focus | 460/31 | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-9 | plan_check | res/item-9/plancheck.exit | factory-core/lib/plan.js |
| 4_plan | item-9 | builder_can_start | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 4_plan | item-9 | risk_tagged | not a yes from both reviewers, upheld | factory-core/lib/plan.js |
| 1_intake | item-4 | overclaim: goal says payments is not touched | apps/dokploy/server/api/trpc.ts | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 2_triage | item-7 | overclaim: lane below label, no contract changed | lane 0 < 1: one file, one section, no contract, no risk tag | factory-core/lib/triage.js |
| 2_triage | item-8 | overclaim: triage says payments is not touched | apps/dokploy/server/api/routers/server.ts | factory-core/lib/triage.js |
| 4_plan | item-1 | reviewer finding | a: res/item-6/plan.json risk_tags: auth and payments added from rows that say the change does not touch sign-in or billing; the fix only quotes docker pull arguments. (diff packages/server/src/services/postgres.ts: "`docker pull ${quote([postgres.dockerImage])}`,") | factory-core/lib/plan.js |
| 2_triage | item-1 | reviewer finding | a: res/item-6/triage.json reasons[4]: 'Security and privacy names an auth change' from a row saying 'not to sign-in or permissions'. (diff 0348f5f..89effbe changes only 6 services/*.ts deploy functions plus a test) | factory-core/lib/triage.js |
| 4_plan | item-1 | reviewer finding | a: res/item-6/plan.json tasks[3] (regenerate/ui): Regenerate task for apps/dokploy/lib/bundled-icons.ts, unrelated to the change. (diff stat: 7 files, none is apps/dokploy/lib/bundled-icons.ts) | factory-core/lib/plan.js |
| 4_plan | item-1 | reviewer finding | b: res/item-6/plan.json risk_tags / reviewers.forced_by_risk: auth and payments tagged and a security reviewer forced from goal lines that say auth and billing are not touched; the diff only quotes the image in docker pull (packages/server/src/services/postgres.ts: `docker pull ${quote([postgres.dockerImage])}`) | factory-core/lib/plan.js |
| 3_locate | item-1 | reviewer finding | b: res/item-6/locate.json entries: apps/dokploy/lib/bundled-icons.ts class Regenerate: Claims a generated icon bundle is made from the database services and must be regenerated; the real change never touches it (plan task regenerate/ui has owner_agent null) (git diff --stat lists only the six packages/server/src/services/*.ts files and `apps/dokploy/__test__/deploy/db-service-dockerimage-injection.test.ts`) | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-2 | reviewer finding | a: res/item-11/plan.json tasks[0].done_check.tests / tasks[0].files: API task for SSO protection centres on the AI router (ai.ts) with test ai.test.ts; the real change adds routers/proprietary/forward-auth.ts and never touches ai.ts. (diff f886010..b29a87a: "apps/dokploy/server/api/routers/proprietary/forward-auth.ts \| 207 +++"; no ai.ts) | factory-core/lib/plan.js |
| 3_locate | item-2 | reviewer finding | a: res/item-11/locate.json entries[7] (apps/dokploy/server/api/routers/ai.ts): ai.ts listed Should change because it uses certificateType; unrelated to the feature. (diff stat of 27 files contains no apps/dokploy/server/api/routers/ai.ts) | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-2 | reviewer finding | a: res/item-11/plan.json tasks: No data/migration task and no task for the new forward-auth schema, service, setup or Traefik middleware files, though migrations are tagged. (diff: drizzle/0170_amusing_spot.sql, packages/server/src/db/schema/forward-auth.ts +75, packages/server/src/setup/forward-auth-setup.ts +160) | factory-core/lib/plan.js |
| 4_plan | item-2 | reviewer finding | a: res/item-11/plan.json risk_tags: secrets missing: the proxy is configured with the OIDC client secret and a derived cookie secret. (diff packages/server/src/services/proprietary/forward-auth.ts: "clientSecret: parsed.clientSecret,") | factory-core/lib/plan.js |
| 4_plan | item-2 | reviewer finding | b: res/item-11/plan.json risk_tags: Misses secrets: the change derives a cookie secret from BETTER_AUTH_SECRET and passes the OIDC client secret to the proxy (packages/server/src/setup/forward-auth-setup.ts:66 `OAUTH2_PROXY_CLIENT_SECRET=${oidc.clientSecret}` and :67 `OAUTH2_PROXY_COOKIE_SECRET=${cookieSecret}`) | factory-core/lib/plan.js |
| 4_plan | item-2 | reviewer finding | b: res/item-11/plan.json tasks (files): No task owns the migrations, the new forward-auth router/service/schema or the proxy setup that the change adds (diff new files: apps/dokploy/drizzle/0170_amusing_spot.sql `CREATE TABLE "forward_auth_settings" (`, apps/dokploy/server/api/routers/proprietary/forward-auth.ts `deployOnServer: enterpriseProcedure`) | factory-core/lib/plan.js |
| 4_plan | item-2 | reviewer finding | b: res/item-11/plan.json tasks[0].done_check.tests / tasks[4]: Tests target apps/dokploy/server/api/routers/ai.test.ts, unrelated to SSO protection (diff adds `apps/dokploy/__test__/traefik/forward-auth.test.ts`) | factory-core/lib/plan.js |
| 3_locate | item-3 | reviewer finding | a: res/item-3/locate.json counts['Must change'] / entries: 700 files marked Must change (e.g. packages/server/src/verification/send-verification-email.tsx, entries[699]) because generic symbols 'type'/'content' matched across the repo; the real change touches 20 files. (diff 8639605..78fe5e3: "20 files changed, 2013 insertions(+), 638 deletions(-)") | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-3 | reviewer finding | a: res/item-3/plan.json risk_tags: auth and payments forced although the goal rows say permissions and gating are unchanged and the diff changes no auth or billing code. (diff apps/dokploy/server/api/routers/dns-provider.ts only adds "proxied: input.proxied,") | factory-core/lib/plan.js |
| 1_intake | item-3 | reviewer finding | a: out/item-3/goal.md Contract rows priority, weight, port, flags, tag: Goal adds five new API fields; the real record schema adds only proxied and widens type. (diff packages/server/src/db/schema/dns-provider.ts: "type: z.enum(dnsRecordTypes)," and "proxied: z.boolean().optional()," only) | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 3_locate | item-3 | reviewer finding | b: res/item-3/locate.json counts."Must change" / symbols.type: 700 files classed Must change because the generic symbol `type` matched everything (swarm forms, monitoring charts, unrelated tests); real change is 20 DNS files (git diff --stat: `20 files changed, 2013 insertions(+), 638 deletions(-)`, all under settings/dns, utils/dns, dns-provider) | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-3 | reviewer finding | b: res/item-3/plan.json unowned: packages/server/src/services/dns-provider.ts is left with no owner, and the new pages/components the diff adds (show-dns-records.tsx, show-dns-zones.tsx, [dnsProviderId].tsx) are in no task (diff: `apps/dokploy/components/dashboard/settings/dns/show-dns-records.tsx        \| 589 +++` and `apps/dokploy/pages/dashboard/settings/dns/[dnsProviderId]/[zoneId].tsx`) | factory-core/lib/plan.js |
| 4_plan | item-3 | reviewer finding | b: res/item-3/plan.json risk_tags: auth and payments tagged though the goal says permissions and plan gating do not change and the diff touches neither (diff apps/dokploy/server/api/routers/dns-provider.ts only adds `proxied: input.proxied,`) | factory-core/lib/plan.js |
| 1_intake | item-4 | reviewer finding | a: out/item-9/goal.md G5 / AC6 / Implementation (line 67): Requires a data migration giving existing custom roles ai read; the real change has no migration (AI permissions only granted by ticking). (diff 471e91c..c867a3c: 12 files, no drizzle migration; access-control.ts "ai: [\"read\", \"create\", \"update\", \"delete\"],") | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-4 | reviewer finding | a: out/item-9/goal.md Not in this goal: 'Audit logging of AI configuration changes.' (line 34): Excludes audit logging, but the real change audits AI create/update/delete. (diff apps/dokploy/server/api/routers/ai.ts: "import { audit } from \"@/server/api/utils/audit\";" and audit-log.ts adds "\| \"ai\";") | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 4_plan | item-4 | reviewer finding | a: res/item-9/plan.json unowned[0] (<new migration>): Plans a new migration that the real change does not have. (diff stat lists no apps/dokploy/drizzle file) | factory-core/lib/plan.js |
| 4_plan | item-4 | reviewer finding | a: res/item-9/plan.json risk_tags: Only auth; API-key masking (secrets) and the enterprise-only licence gate (payments) are untagged. (diff packages/server/src/services/ai.ts: "export const AI_SECRET_MASK = \"********\";"; access-control.ts enterpriseOnlyResources adds "ai") | factory-core/lib/plan.js |
| 4_plan | item-4 | reviewer finding | b: res/item-9/plan.json unowned / problems (<new migration>): Plans a new migration and Must-change on packages/server/src/db/schema/ai.ts; the real change has no migration and no ai schema change (permissions live in access-control statements) (packages/server/src/lib/access-control.ts: `ai: ["read", "create", "update", "delete"],`; git diff --stat has no drizzle file) | factory-core/lib/plan.js |
| 1_intake | item-4 | reviewer finding | b: out/item-9/goal.md Not in this goal: Audit logging of AI configuration changes: Goal excludes audit logging, but the real change audits AI create/update and adds the ai audit resource type (apps/dokploy/server/api/routers/ai.ts: `import { audit } from "@/server/api/utils/audit";`; packages/server/src/db/schema/audit-log.ts: `\| "ai";`) | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 4_plan | item-4 | reviewer finding | b: res/item-9/plan.json risk_tags: Only auth; misses secrets (API key masking) and the enterprise-only licence gate (packages/server/src/services/ai.ts: `export const AI_SECRET_MASK = "********";`; access-control.ts `enterpriseOnlyResources` gains `"ai",`) | factory-core/lib/plan.js |
| 4_plan | item-8 | reviewer finding | a: res/item-1/plan.json risk_tags: Empty, but the change redacts a secret (SSH private key) from API responses; secrets is not tagged. (diff apps/dokploy/server/api/routers/server.ts:109 "return redactServerSshKey(server);") | factory-core/lib/plan.js |
| 4_plan | item-8 | reviewer finding | a: res/item-1/plan.json tasks[3].done_check.acceptance: API ACs AC1-AC5 are put on the UI consumers task; the real change is in the server router and service, no UI file changes. (diff stat touches only routers/server.ts, services/server.ts and a test; "return redactServerSshKey(currentServer);" (routers/server.ts:440)) | factory-core/lib/plan.js |
| 3_locate | item-8 | reviewer finding | a: res/item-1/locate.json entries[0..9].class: Ten UI consumers (e.g. builds-concurrency.tsx) marked Must change; none change in the real diff, while the router that does change is only Should change (entries[10]). (diff c2c0e9c changes apps/dokploy/server/api/routers/server.ts and packages/server/src/services/server.ts only (plus test)) | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 2_triage | item-8 | reviewer finding | a: res/item-1/triage.json reviewers.routed: Routed to "(no section)" although the changed router is in section api and the service in backend. (diff: apps/dokploy/server/api/routers/server.ts and packages/server/src/services/server.ts "export const redactServerSshKey = <") | factory-core/lib/triage.js |
| 4_plan | item-8 | reviewer finding | b: res/item-1/plan.json risk_tags: No risk tag although the change exists to stop a secret (private SSH key) leaking; secrets is missing (packages/server/src/services/server.ts (diff): `* to a client. `findServerById` eagerly loads the `sshKey` relation` ... `sshKey: { ...serverRecord.sshKey, privateKey: "" },`) | factory-core/lib/plan.js |
| 2_triage | item-8 | reviewer finding | b: res/item-1/triage.json reasons: Says card risk tag payments is only on files the change does not touch, but the real change edits apps/dokploy/server/api/routers/server.ts and packages/server/src/services/server.ts, both on the api card's payments list (diff: `diff --git a/apps/dokploy/server/api/routers/server.ts b/apps/dokploy/server/api/routers/server.ts` and `diff --git a/packages/server/src/services/server.ts b/packages/server/src/services/server.ts`) | factory-core/lib/triage.js |
| 3_locate | item-8 | reviewer finding | b: res/item-1/locate.json entries[0..9].class: Ten UI components (builds-concurrency.tsx ... terminal-modal.tsx) are classed Must change; the real change touches no UI file, only the router, the service and a test (git diff --stat: `3 files changed, 68 insertions(+), 2 deletions(-)`; router change `return redactServerSshKey(server);`) | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 1_intake | item-8 | reviewer finding | b: out/item-1/goal.md Compatibility: Class: breaking / AC1 `0` fields named `privateKey`: Goal removes the privateKey field (breaking); the real change keeps the field and blanks it, non-breaking (packages/server/src/services/server.ts (diff): `sshKey: { ...serverRecord.sshKey, privateKey: "" },`; test: `expect(redacted.sshKey.privateKey).toBe("");`) | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-9 | reviewer finding | a: out/item-4/goal.md Compatibility: Cleanup (line 126) / Implementation 'no new column' (line 57): Says no migration and no schema change; the real change adds a column and migration so the instance owner can enable the Dokploy host role for one organization. (diff apps/dokploy/drizzle/0217_s3_env_auth_organization.sql: "ADD COLUMN \"s3EnvAuthOrganizationId\" text") | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-9 | reviewer finding | a: out/item-4/goal.md Done looks like G2 (line 24): Lets keyless use the Dokploy host role by default; key says host role is off by default and enabled by the instance owner for one organization (real toggle-s3-env-auth.tsx). (key item-4 d3: "The Dokploy host's role is off by default and must be enabled by the instance owner, for one organization.") | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 3_locate | item-9 | reviewer finding | a: res/item-4/locate.json counts['Must change'] / entries: 436 Must-change files (e.g. apps/dokploy/server/api/routers/ai.ts, entries[88]) versus 37 files in the real change. (diff 6357b5f..baa6516: "37 files changed") | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |
| 4_plan | item-9 | reviewer finding | a: res/item-4/plan.json risk_tags: Missing migrations and secrets: the change adds a migration and changes how AWS credentials are used; payments is tagged though no billing changes. (diff apps/dokploy/drizzle/0217_s3_env_auth_organization.sql and packages/server/src/utils/backups/utils.ts (getS3Credentials)) | factory-core/lib/plan.js |
| 1_intake | item-9 | reviewer finding | b: out/item-4/goal.md Compatibility: Cleanup: no migration: Goal says no migration and no new column; the real change adds a migration and a webServerSettings column for the instance-owner opt-in (apps/dokploy/drizzle/0217_s3_env_auth_organization.sql: `ALTER TABLE "webServerSettings" ADD COLUMN "s3EnvAuthOrganizationId" text;`) | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 1_intake | item-9 | reviewer finding | b: out/item-4/goal.md Done looks like G2: Keyless on the Dokploy host is allowed by default; the real change keeps it off until the instance owner enables it for one organization (apps/dokploy/server/api/routers/settings.ts: `updateS3EnvAuth: instanceOwnerProcedure`; key d3: `The Dokploy host's role is off by default and must be enabled by the instance owner, for one organization.`) | kit/skills/zi-start/SKILL.md, kit/templates/goal.md, factory-core/lib/intake/ |
| 4_plan | item-9 | reviewer finding | b: res/item-4/plan.json risk_tags: Tags auth and payments; misses migrations and secrets, and payments is wrong (no licence/billing change) (0217_s3_env_auth_organization.sql migration; packages/server/src/utils/backups/utils.ts: `rcloneFlags.push("--s3-env-auth=true");`) | factory-core/lib/plan.js |
| 3_locate | item-9 | reviewer finding | b: res/item-4/locate.json counts."Must change": 436 Must change files driven by the generic symbol serverId (compose, deploy, certificate tests); real change is 37 backup/destination files (git diff --stat: `37 files changed, 11956 insertions(+), 121 deletions(-)`) | factory-core/lib/locate.js, factory-core/lib/impact.js, factory-core/lib/rank/ |


## Tooling bugs

None recorded.

## Orchestrator notes (run 2)

# Orchestrator notes, run 2 (replacement for void run 1)

- Freeze 2: beacon c912c0c, code d167681; 311 qualifying commits (run 1's 11 excluded).
- Labeller (run 2): items 2, 9, 10 and 11 were labelled from partial or truncated diffs.
- Run 2, item 4: the runner trimmed the Consumers list to the AI schema file's consumers only, dropping the wider permission-code list, after several check retries. This is the same pattern as run 1 (the check's list limit bending goals).
- Run 2, item 9: the runner flagged a security risk in its own goal. Decision D4 lets any organization's owner on a shared instance use the host's IAM role. It also skipped the skill's draft-before-asking step.
- Steps (run 2): plan and plan --check exited 1 on items 3, 4 and 9. Recorded as is, for scoring; the orchestrator did not open the outputs.
- After the planter: in item-6's triage.json the planter set lane_name to "Single-section", a name the factory never uses (its lane 1 is "Local"), which would mark the control as planted. The orchestrator changed only that value to "Local", outside any armed stage, so the planted fault stays natural as PLANTER.md requires. No other planted file was touched.

## Freeze attempts

```
{"at":"2026-12-21T23:43:26.005Z","beacon":"f0457033b41dc8e59db6532666f1f9024c1b4418","code_commit":"e85d2787cd445a0dcbc4dd4031561398060d3167"}
{"at":"2026-12-22T02:48:15.214Z","beacon":"c912c0c963de8cfd561de2f7711a06eb3a623f6c","code_commit":"d167681e069af04f724e3dd85dcc40c82eef7589"}
```
