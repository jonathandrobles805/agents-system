Thank you. Three questions about what happens around the code:

1. How would you find out today that events are being lost, or that a part such as Kafka or ClickHouse has stopped? In the code, the health check always answers "ok", and a failed send to Kafka is only written to the log.
2. How long must each kind of data be kept (visits and events, session replays, heatmaps, error events), and what must be removed when a customer deletes a website or asks for their data to be deleted? I found no automatic clean-up of old data and no delete in ClickHouse in this code.
3. Besides the Kafka consumer, which parts of Cloud run outside this repository? The code points to a gateway that blocks collection for some accounts, and a Cloud app that provides the Google Ads and Search Console data and sends people to the sign-in hand-over page (/sso).
