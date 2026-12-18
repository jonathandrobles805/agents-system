1. Honestly, mostly from customer emails, and from my engineer watching the logs. There's no alert that tells us events are being lost. I knew there was a basic health check but not what it checks; if it always says "ok", that's worse than I thought. This is exactly what worries me: losing events without anyone knowing is what I said I don't want.

2. - How long: I've never set a time limit. I assume visits and events are kept as long as the customer keeps the website, and I didn't know of any limit in the code, so that matches. I haven't thought separately about replays, heatmaps or error events; same assumption. Some customers have asked for a 13-month or 25-month limit for GDPR reasons, and I'd like that to be possible.
   - Deleting: when a customer deletes a website or their account on Cloud, I believed the data was gone. I wasn't sure whether it's really removed or only hidden. If there's no delete in ClickHouse, then it's probably only hidden, and that's something I need to know about. My engineer would know what happens in practice.

3. What I know of:
   - The Cloud gateway in front of collection. It's ours, private, and drops traffic for accounts over their limit or unpaid.
   - The Kafka consumer, in a separate private repository.
   - Cloudflare in front of Cloud.
   - Automatic builds on GitHub that deploy Cloud. I believe Cloud runs the same code as the open-source release, maybe slightly ahead, but I don't know which branch it's built from.
   The Google Ads, Search Console and sign-in hand-over part: I don't know the details of how that's set up. My engineer who handles the Cloud servers would know.
