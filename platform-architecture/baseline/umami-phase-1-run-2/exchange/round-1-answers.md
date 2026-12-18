1. Rough numbers, Cloud only: about 50,000 websites, many of them small hobby sites on the free tier. Around 3 to 4 billion events a month, but most of that comes from a small group of bigger customers. I don't have an exact count of user accounts in my head; my engineer can pull it. In 3 years I'd like about 10x, so 30 to 40 billion events a month. I can't count self-hosted, because we don't track those installs.

2. Depends which part is down.
   - Collection (receiving page views): customers' sites keep working, because the script fails quietly, but those visits are lost for good and their numbers have a hole. That's where the angry emails come from. A few minutes now and then is okay. An hour is bad. Losing data for good is the real problem, so queuing events and catching up later is much better than dropping them.
   - Dashboard only: people are annoyed but nothing is lost. Under an hour or so is fine.
   - We have no written SLA. The aim is "basically always up".

3. - Dashboard: a normal date range should load in under 2 seconds. A big range, like a full year on a large site, can take up to about 5 seconds, not much more.
   - Realtime view: a new visit should show up within about 10 to 30 seconds. People test it by opening their own site and watching.
   - Recording an event: it should never slow down the customer's site. I don't have a number in seconds for that; my engineer would know what it takes today.
