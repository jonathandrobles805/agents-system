<!-- Made by zi-platform render.js from data/phase-1.json. Do not edit by hand: change the data and render again. -->

# Guesses and conflicts

An open question is asked again. Only the owner can resolve one or mark it unknown.

| ID | Kind | Question | Sides | Status | Settled by |
|---|---|---|---|---|---|
| Q-001 | conflict | Does Umami store personal data? The owner says no; the code stores data about visitors that may count as personal under GDPR. | Owner, ANS-006: "we don't store personal data" / Code: city per session (prisma/migrations/01_init/migration.sql:30), identified user ids from umami.identify (prisma/migrations/21_add_session_link/migration.sql:5, src/tracker/index.ts:176), session replay recordings (prisma/migrations/19_add_session_replay/migration.sql:11) and full page URL query strings (src/queries/sql/events/saveEvent.ts:114) | resolved | owner ANS-007 |
| Q-002 | guess | The US/EU region split for Cloud is set up outside this repository (separate deployments), because no region code exists here. |  | resolved | owner ANS-008 |
| Q-003 | conflict | Where blocked or over-limit Cloud accounts are stopped from collecting. | src/app/api/send/route.ts:77 says the cloud gateway (not in this repo) enforces it / src/app/api/record/route.ts:173 checks it inside the app | resolved | owner ANS-009 |
| Q-004 | guess | Cloud in production sends events through Kafka into ClickHouse. |  | resolved | owner ANS-010 |
| Q-005 | guess | Protection against password guessing on login is done outside the app, because the login route has no attempt limit. |  | unknown | owner ANS-011 |
| Q-006 | conflict | Which databases self-hosted users may use. | README.md:31 and prisma/schema.prisma:8: PostgreSQL only / src/lib/db.test.ts:30 still tests a mysql:// address, and src/lib/db.ts:37 silently runs nothing for other database types | resolved | owner ANS-012 |
