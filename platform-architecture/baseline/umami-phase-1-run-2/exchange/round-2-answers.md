1. The dashboard screens and reports change the most. Every couple of weeks we add a new report or rework a screen, because that's what customers ask for. Plans and pricing change a few times a year. The tracker script hardly changes at all, and we like it that way: it has to stay small and stable.

2. - Budget: about $20,000 a month on Cloud servers and databases today. No hard ceiling. But if traffic grows 10x, the bill can't grow 10x with it; ideally cost per event goes down as we grow. Going past 3x what we spend now would need a really good reason.
   - Laws and promises: GDPR. No cookies, no IP addresses kept, no tracking people across sites, so customers don't need a cookie banner for us. Umami doesn't collect personal data by default; anything extra is opt-in and the customer is responsible for it. Customers pick a US or EU region, and EU data has to stay in the EU.
   - Must stay:
     - Self-hosted, free and simple to run. A small user should be able to run it on one server with just PostgreSQL.
     - The script tag customers already have on their sites must keep working.
     - MIT license, open source.
     - PostgreSQL support for self-hosted. For Cloud I care less which database, as long as the numbers are right.
   - Public API: I haven't made a formal promise about it. People do build on it, so I wouldn't want it broken without warning, but my engineer would know how much of it people actually use.

3. As far as I know, both Cloud setups (US and EU) send events through Kafka into ClickHouse. PostgreSQL holds accounts, websites and settings. I'm fairly sure the two setups are the same, but my engineer would know for certain. The thing that reads Kafka and writes into ClickHouse is a separate consumer in a private repository, not in the open-source code. Redis I don't know about; ask my engineer who handles the Cloud servers.
