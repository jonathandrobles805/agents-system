<!-- Made by zi-platform render.js from data/phase-1.json. Do not edit by hand: change the data and render again. -->

# Guesses and conflicts

An open question is asked again. Only the owner can resolve one or mark it unknown.

| ID | Kind | Question | Sides | Status | Settled by |
|---|---|---|---|---|---|
| Q-001 | guess | A separate consumer, not in this repository, reads the Kafka topics and writes them into ClickHouse. |  | resolved | owner ANS-006 |
| Q-002 | guess | Cloud runs behind a gateway that enforces collection blocks for some accounts. |  | resolved | owner ANS-009 |
| Q-003 | guess | Guess: Google Ads and Search Console data come from the Cloud app outside this repository, and so does whatever sends people to /sso with a token (the token itself is made by this repository's POST /api/auth/sso). The owner does not know how this is set up. |  | unknown | owner ANS-013 |
| Q-004 | guess | Guess: most self-hosters keep the default setup with PostgreSQL only. The default docker-compose uses PostgreSQL alone; how many self-hosters keep that default is not known. |  | unknown | owner ANS-001 |
| Q-005 | conflict | Which sign-in session mode does Cloud use: Redis sessions that expire after 30 days and can be revoked at logout, or stateless tokens with no expiry? | Code, src/app/api/auth/login/route.ts:67: without Redis a self-contained token is returned / Code, src/lib/auth.ts:186: with Redis a 30-day session is stored and logout revokes it; the owner does not know whether Cloud runs Redis (ANS-006) | unknown | owner ANS-013 |
| Q-006 | guess | Not confirmed: the owner believes, but is not certain, that the US and EU Cloud setups are the same and that both send events through Kafka into ClickHouse. |  | unknown | owner ANS-013 |
| Q-007 | conflict | Does Umami collect personal data by default? The full URL query string is recorded unless the site opts out. | Owner, ANS-005: Umami doesn't collect personal data by default; anything extra is opt-in / Code, src/tracker/index.ts:337 and prisma/schema.prisma:140: the query string of every page URL is sent and stored unless data-exclude-search is set, and query strings can hold personal data such as email addresses | resolved | owner ANS-010 |
| Q-008 | guess | The collect endpoint accepts an IP address and user agent in the request body from anyone. Whether that is intended (for example for sending events from a server) is not known. |  | unknown | owner ANS-011 |
| Q-009 | conflict | When a customer deletes a website or account on Cloud, is the data really removed or only hidden? | Owner, ANS-008: when a customer deletes a website or their account on Cloud, the owner believed the data was gone / Code, src/queries/prisma/website.ts:319: in CLOUD_MODE the website row is only marked deleted, and no delete of ClickHouse data was found in this code | unknown | owner ANS-013 |
| Q-010 | guess | Cloud is built from the same code as the open-source release, maybe slightly ahead; which branch it is built from is not known. The code builds Cloud images from the branches analytics and cloud. |  | unknown | owner ANS-013 |
