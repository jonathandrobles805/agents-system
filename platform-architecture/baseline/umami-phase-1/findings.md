<!-- Made by zi-platform render.js from data/phase-1.json. Do not edit by hand: change the data and render again. -->

# Findings

Facts with proof. Guesses and conflicts are in open-questions.md.

| ID | Fact | Proof |
|---|---|---|
| FACT-001 | Umami is one Next.js app: the dashboard screens and all APIs, including event collection, run in the same process. | `src/app/api/send/route.ts:23`, `src/app/(main)/App.tsx:22` |
| FACT-002 | PostgreSQL through Prisma is the main database; ClickHouse is used for analytics data when CLICKHOUSE_URL is set. | `prisma/schema.prisma:8`, `src/lib/db.ts:27` |
| FACT-003 | Every analytics read and write has two versions, one for PostgreSQL and one for ClickHouse, chosen at run time. | `src/queries/sql/events/saveEvent.ts:68`, `src/queries/sql/events/saveEvent.ts:69` |
| FACT-004 | Events are written straight to the database during the collect request, unless Kafka is enabled with ClickHouse. | `src/queries/sql/events/saveEvent.ts:141`, `src/queries/sql/events/saveEvent.ts:270` |
| FACT-005 | The visitor session id is a hash of website, IP address, user agent and a rotating salt; no cookie is set by the collect code. | `src/lib/collection-session.ts:106`, `src/lib/collection-session.ts:111` |
| FACT-006 | Session replay masks all inputs and all text by default. | `src/recorder/index.js:328`, `src/recorder/index.js:329` |
| FACT-007 | Cloud mode is switched on by environment variables and requires ClickHouse and Redis. | `scripts/check-env.js:26`, `next.config.ts:16` |
| FACT-008 | Umami Cloud has about 50,000 websites and 3 to 4 billion events a month, aiming for 30 to 40 billion in 3 years. | owner ANS-001, owner ANS-001 |
| FACT-009 | Collection is the part that cannot go down; losing events for good is the worst outcome. Dashboard outages under about an hour are acceptable. | owner ANS-002, owner ANS-002 |
| FACT-010 | Dashboard loads in under 2 seconds for normal ranges, about 5 seconds for a year on a large site; realtime within 10 to 30 seconds. | owner ANS-003, owner ANS-003 |
| FACT-011 | Reports and dashboard screens change every couple of weeks; the tracker script must stay small and stable. | owner ANS-004, owner ANS-004 |
| FACT-012 | Cloud costs about $20,000 a month; cost must grow much slower than traffic, and more than 3x today needs a really good reason. | owner ANS-005, owner ANS-005 |
| FACT-013 | Must stay: free one-server self-hosting with just PostgreSQL, existing script tags, the MIT license, and EU data staying in the EU. | owner ANS-006, owner ANS-006, owner ANS-006, owner ANS-006 |
| FACT-014 | The privacy promise is: Umami does not collect personal data by default; anything extra (identify user ids, session replay) is opt-in and the customer is responsible for it. Coarse city location is acceptable. | owner ANS-007, owner ANS-007 |
| FACT-015 | Session replay must stay opt-in, with text and inputs masked by default. | owner ANS-007, owner ANS-007 |
| FACT-016 | US and EU Cloud are two separate setups with their own databases; the app does not know about regions. | owner ANS-008, owner ANS-008 |
| FACT-017 | A closed-source Cloud gateway, outside this code, sits in front of collection and drops traffic for over-limit or unpaid accounts; replay does its own check inside the app. | owner ANS-009, owner ANS-009 |
| FACT-018 | Both Cloud setups send events through Kafka into ClickHouse; PostgreSQL holds accounts, websites and settings. The owner is fairly sure US and EU are set up the same; the engineer would know for certain. | owner ANS-010, owner ANS-010, owner ANS-010 |
| FACT-019 | PostgreSQL is the only supported database for current versions; MySQL was dropped in v3, though some old v2 installs may still run on it. | owner ANS-012, owner ANS-012 |
