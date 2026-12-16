# What kind of product is this?

Two products can use the same stack and need opposite structures. This page helps `/zi-platform` work out which forces act on the product in front of it. It is the kit's own starting point: **a list of suspicions to test, never evidence**. A verdict still needs the code, a measurement, the owner or a source.

Do not begin from the name ("it is a marketplace, so…"). Answer the eight traits first, from the code and the owner. The traits decide; the type is only a short name for a common mix. Many products are two types at once: then say which part is which, and let each part have its own answer.

## The eight traits

| Trait | Ask | Why it decides structure |
|---|---|---|
| Money | Does money move? Between whom? Who holds it in between? | Holding other people's money needs a ledger, reconciliation and often a licence. Passing it to a payment provider needs far less. |
| Sides | How many groups use it, and do they want different things? | Each side needs its own permissions, screens and rules for disputes. |
| Source of truth | Where is the fact that settles an argument: your database, a blockchain, a bank, the user's device? | If truth is elsewhere, your copy is a cache and must be able to be wrong and repaired. |
| Undo | Which actions cannot be taken back? | An action without undo needs checks before it. One with undo can be fixed after. |
| Secrets | What is the worst thing to leak: a password, a health record, a private key? Must the server ever see it? | The safest secret is one your server never receives. |
| Trust | Who might cheat, and what would they gain? | It decides what is checked on the server, what is logged and what needs a person. |
| Shape of load | Mostly reading, writing, or waiting on others? Steady or in bursts? | It decides caching, queues and indexes. |
| Being offline or late | What must still work with no network, or with an answer ten seconds late? | It decides what lives on the device and what the screen says while it waits. |

## Common mixes

Each row says what usually dominates, what the structure tends to need, and the mistake made by copying another type.

| Type | What dominates | Structure tends to need | The copying mistake |
|---|---|---|---|
| Marketplace | Two sides who do not know each other; search; orders; disputes; money passing through | One relational source of truth for listings, orders and payouts; order states that only move in allowed steps; a payment provider that splits and holds money; safe repeats for payment messages; search kept separate from the truth; tools for staff to settle disputes | Building it as a shop: no payouts, no second side, no disputes |
| Wallet, keys held by the user | A private key that cannot be reset; a chain as the truth; signing that cannot be undone | Keys created, encrypted and used on the device only; signing isolated from everything that shows web content; the server never receives a key; balances treated as a cache of the chain; a clear human reading of what is being signed; very few dependencies, each pinned | Building it as a web app with accounts: server-side keys, "forgot password", trust in the server's balance |
| Wallet or balance, money held by the company | Being a custodian; every unit accounted for | A double-entry ledger that is only added to; daily reconciliation with the bank or chain; approvals by two people; limits; strict separation of duties | Storing a balance in one column and updating it |
| Business software with many customers | One customer must never see another's data | Separation enforced by the database as well as the code; roles; an audit trail; export and deletion per customer | Adding separation later, one query at a time |
| Online shop | Stock and checkout under bursts; one seller | Stock reserved in a transaction; fast, cacheable catalogue pages; payment messages that are safe to repeat | Splitting into services before one database is too small |
| Booking | Two people must not get the same slot | The database refuses the overlap; holds that expire; time zones stored correctly | Checking for free slots in code and then writing |
| Content or site builder | Read far more than written; published pages must not break | Published versions that never change; caching at the edge; drafts kept apart from what is live | Rendering every page from live editing data |
| Social, chat, live | Fan-out; order of messages; abuse | A stream of events, delivery that tolerates repeats, moderation from the first day | Asking the database again every second |
| Analytics | Huge writes, wide reads, little updating | Data only added, stored by column or summed up ahead; losing one event is often acceptable | Running totals over raw rows in the main database for ever |
| App on a phone or computer | Lives on somebody else's device; updated late; often offline | Local storage that survives a failed read and an old version; changes that work without the server; no secret inside the app | Treating the device's store as a server database that is always there |
| Software others install and run | You do not run it: many operators, sizes and versions | Safe defaults; a clear failure at start when something is missing; upgrades that run unattended and can skip versions; goals for the smallest and the largest operator | Assuming one operator, one size and somebody watching |
| Factory, devices, sensors | Readings that never stop; machines that cannot wait for the internet; a wrong command can hurt somebody | Collection close to the machine that keeps working offline; storage made for readings over time beside a relational database for orders, products and shifts; alarms separate from charts; commands checked and recorded | One ordinary table for everything, and a dashboard that controls machines over the public internet |
| Exchange or trading | Order of events decides who gets what; speed must be predictable; every step provable | One writer per market in strict order; a record that is only added to; positions rebuilt from it; limits checked before acceptance | A web app that updates a price row |
| Payments or bank-like | The law, audit, and money that must balance every day | A ledger with two sides to every movement; safe repeats; daily comparison with partners; two people for large changes | A balance column |
| Health or other sensitive records | Harm to a person; consent; who looked at what | Access recorded per view; strict roles; deletion and keeping rules; exchange in the standard of the field | Ordinary roles and no record of reading |
| Delivery, fleets, maps | Position now, plan for later, people on the road without network | Positions as a stream; plans in a relational database; an app that works offline and settles differences | Asking the server for every movement |
| Video, music, large files | Bytes, not rows: processing and delivery cost most | Object storage, processing in the background, delivery near the viewer; rights checked on short links | Serving files through the app |
| Games and live rooms | One shared state many times a second; cheating | The server decides; state in memory per room; saving apart from playing | Trusting the player's device |
| AI product | Answers that can be wrong, slow and costly; private text | Cost and time limits per user; sources shown; tests made of real questions; a person before actions that cannot be undone; a way to change the model | Treating the model's answer as checked data |
| Tool or API for developers | Other people's code depends on you | Versions, limits and keys per customer; clear errors; nothing changes without notice | Changing the API with the screens |
| Internal tool or back office | Few users with great power | Simple parts; strong roles; a record of who did what; undo | Building it for a million users |

This list is not complete, and does not need to be: the traits come first. When no row fits, write your own from the traits, and look for a real system with the same traits.

## Before you use the type
- Name the nearest **wrong** type and say which trait rules it out. If you cannot, you have not understood the product yet.
- Check the traits against the code. A README that says "marketplace" over a schema with one seller is a shop today.
- Law and licences follow from Money and Secrets. Do not answer those; put them to the owner as questions for a lawyer.
