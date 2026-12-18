Thank you, that is very clear. I have noted that queuing events instead of dropping them is something you would like; it will be weighed in Phase 3 against your other needs. Three more questions:

1. What changes most often? For example new reports in the dashboard, the tracker script, plans and pricing on Cloud, or something else.
2. What is the budget for running Cloud, which laws must it follow (for example GDPR), and what must stay as it is? For example the self-hosted version, the public API or the tracker script that customers embed.
3. Which stores does Cloud use in production: PostgreSQL only, or also ClickHouse, Redis and Kafka? The code only sends events to Kafka; if Kafka is used, what reads those topics and writes them into ClickHouse?
