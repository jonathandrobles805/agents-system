# Questions to ask of a data system

A checklist for `/zi-platform`, in the kit's own words. The topics follow the subject areas of Martin Kleppmann's *Designing Data-Intensive Applications* (O'Reilly); read the book for the reasoning. Nothing here is quoted from it, and chapter numbers are left out because editions differ.

How to use it:
- It says **what to ask**, never what is true. An answer comes from the code, a measurement, the owner, or the official documentation of the installed version. "The book says so" is not evidence about this system and is not a `[docs: …]` source for a verdict.
- Go through every topic. Most small systems need one line for several of them: "one database, no replicas, so this does not apply". Write down why a topic does not apply; do not invent a need for it.
- The simplest design that meets the needs wins. A topic is not a reason to add a technology.

## Reliability, scalability, maintainability
Used for: the needs themselves.
- Which faults must it survive: a crashed process, a lost machine, a bad deploy, a wrong command typed by a person? Where in the code is each one handled?
- What describes its load: requests per second, rows written, size of the largest customer, jobs waiting? Which one grows first?
- Is speed stated for the slow requests (the 95th or 99th percentile), or only as an average that hides them?
- Who has to run and change it, and what do they already know?

## Data model
Used for: fit of the database.
- Are the main records connected to each other in many directions (tables), read and written as one whole (documents), or followed from link to link (a graph)?
- Is there JSON in a relational table? Is it queried, or only stored? A queried field wants a column.
- Is the same fact stored twice? Which copy is right when they differ, and what repairs the other?

## Storage and indexes
Used for: read/write mix, speed.
- For each frequent query: which index serves it? For each index: which query needs it? Every index makes writes slower.
- Are reports run on the same database as the user's requests?
- Does any query read a whole table, or one row at a time in a loop?

## Changing the schema
Used for: rules about migrations.
- During a deploy, do old and new code run at the same time? Can each read what the other writes?
- Can the change be split: add, fill, switch reads, then remove? Can it be undone after new data has arrived?
- Does a migration lock a large table, and for how long on data of the real size?
- Do messages already in a queue, or files already stored, have the old shape?

## Replication
Used for: consistency, cost of a failure.
- Is there more than one copy of the data? Can somebody save something and then not see it?
- When the main copy fails, what takes over, and which writes are lost?
- Is the backup ever restored? A backup nobody has restored is `[unknown]`, not a safety net.

## Splitting the data
Used for: size and growth.
- Does one machine hold it all, today and at the growth the owner expects? If so, stop here.
- If not: what key would split it, does one customer or one day get most of the traffic, and which queries would then have to ask every part?

## Transactions
Used for: consistency. Look here first when a lost or doubled record is expensive.
- Which changes must all happen or not at all? Is each one in a single transaction in the code?
- What is the isolation level, by default or as set? Which of these can still happen under it: two people overwriting each other, a decision made on a row that has since changed, two requests both passing a "does it exist?" check?
- What does the database itself refuse (unique keys, foreign keys, checks), and what does only the code prevent?
- Is an outside service called in the middle of a transaction?

## Several machines at once
Used for: consistency, reliability.
- After a timeout, does the caller know whether the work was done? Is a retry safe?
- Does any logic depend on the clocks of two machines agreeing, or on "only one worker runs this"? What enforces it?
- Which facts need one agreed answer at once, and which may lag for a few seconds? For how long may they lag?

## Jobs, queues and streams
Used for: consistency, reliability.
- If a job runs twice, is the result still right? If it stops halfway, what is left behind?
- Is a record saved and a message sent as two separate steps? What happens when only the first one succeeds?
- Can messages arrive out of order? What happens to one that always fails?

## Data that is computed from other data
Used for: inventory, rules about the source of truth.
- For each cache, search index, summary table and export: what is it computed from, how late may it be, and can it be rebuilt from scratch?
- Is there one source of truth for each fact, and does the code treat it as one?

## Doing right by people
Used for: limits, rules about personal data.
- Which data identifies a person? Is all of it needed, who can read it, and when is it deleted?
- When somebody asks for deletion, does it also reach caches, logs, exports and backups?
