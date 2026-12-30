# Discovery catalog

Every Phase 1 ends with each of these 16 categories marked **present**, **absent** or **unknown**, with evidence. None may be skipped.

- `inspect_project.js scan` reads the signal block of each category from this file and lists every hit with its file and line.
- **Present**: cite the code that shows it.
- **Absent**: only when the scan found no signal for it. Cite the scan (`{"type": "scan", "category": "<id>"}`); the Verifier then searches the project itself.
- **Unknown**: the code cannot show it. Ask the owner the questions listed, and cite the owner's answer.

Signals: `files` and `content` are regular expressions (file path, and one line of text); `packages` are package names (a name ending in `/` matches every package that starts with it).

## Contents

1. repository
2. surfaces
3. frontend
4. backend
5. data_systems
6. messaging_async
7. identity_security
8. external_integrations
9. infrastructure
10. ci_cd
11. observability
12. reliability
13. testing
14. configuration
15. data_operations
16. architecture_docs

---

## 1. repository

**Find:** how the code is organised: one app or many packages, languages, the entry points, and the licence.

```json
{"id": "repository", "files": ["(^|/)README(\\.md)?$", "(^|/)LICEN[CS]E", "^package\\.json$", "^pnpm-workspace\\.yaml$", "^(lerna|turbo|nx)\\.json$", "^go\\.mod$", "^pyproject\\.toml$", "^Cargo\\.toml$"], "content": [], "packages": []}
```

**Ask the owner:** Is anything important kept in another repository?

## 2. surfaces

**Find:** every way people or systems reach the platform: web pages, APIs, webhooks, command-line tools, SDKs, scripts customers embed.

```json
{"id": "surfaces", "files": ["(^|/)pages/", "(^|/)app/(.*/)?(page|route)\\.(jsx?|tsx?)$", "\\.html$", "(^|/)(routes|api|webhooks?)/", "(^|/)(bin|cli)/"], "content": ["\\b(app|router|server)\\.(get|post|put|patch|delete|all)\\(", "@\\w+\\.(get|post|put|patch|delete|route)\\(", "\\bwebhook", "\\.command\\("], "packages": ["express", "fastify", "koa", "hono", "next", "@nestjs/core", "commander", "yargs"]}
```

**Ask the owner:** Which surfaces do customers or partners depend on, so they must not break?

## 3. frontend

**Find:** the user interface: framework, how pages get their data, state kept in the browser.

```json
{"id": "frontend", "files": ["\\.(jsx|tsx|vue|svelte)$", "(^|/)components/", "(^|/)public/index\\.html$", "tailwind\\.config"], "content": ["\\blocalStorage\\b", "\\bsessionStorage\\b", "\\buseState\\(", "\\bfetch\\("], "packages": ["react", "vue", "svelte", "next", "nuxt", "@angular/core", "solid-js"]}
```

**Ask the owner:** Is there a mobile app or another client that is not in this repository?

## 4. backend

**Find:** where requests are handled and business logic runs, and how it is split into parts.

```json
{"id": "backend", "files": ["(^|/)(server|services?|handlers?|controllers?|lib)/", "(^|/)server\\.(js|ts)$"], "content": ["\\.listen\\(", "createServer\\(", "@Controller\\(", "^def \\w+\\(request"], "packages": ["express", "fastify", "koa", "@nestjs/core", "django", "flask", "fastapi"]}
```

**Ask the owner:** Are there services outside this repository that this code depends on?

## 5. data_systems

**Find:** every store (databases, caches, search, files, analytics stores), what each holds, and which part owns it. Use the current schema, not the first migration.

```json
{"id": "data_systems", "files": ["\\.sql$", "schema\\.prisma$", "(^|/)migrations?/", "(^|/)models?/"], "content": ["CREATE\\s+TABLE", "^model\\s+\\w+\\s*\\{", "mongoose\\.model\\(", "__tablename__"], "packages": ["pg", "postgres", "mysql2", "better-sqlite3", "sqlite3", "mongodb", "mongoose", "prisma", "@prisma/client", "@prisma/", "typeorm", "sequelize", "knex", "drizzle-orm", "redis", "ioredis", "@clickhouse/client", "@elastic/elasticsearch"]}
```

**Ask the owner:** Which store is the source of truth when two disagree?

## 6. messaging_async

**Find:** work that does not happen during a request: queues, streams, workers, scheduled jobs, timers.

```json
{"id": "messaging_async", "files": ["(^|/)(jobs?|workers?|queues?|cron|consumers?|producers?)/"], "content": ["\\bnew Worker\\(", "\\bsetInterval\\(", "cron\\.schedule\\(", "\\bproducer\\.send\\(", "\\bconsumer\\.run\\(", "\\.subscribe\\(", "\\.publish\\(", "new Queue\\("], "packages": ["kafkajs", "bullmq", "bull", "amqplib", "@aws-sdk/client-sqs", "node-cron", "agenda", "bee-queue", "nats", "@google-cloud/pubsub"]}
```

**Ask the owner:** Does anything process this platform's data outside this repository (consumers, pipelines, scheduled jobs)?

## 7. identity_security

**Find:** sign-in, sessions or tokens, roles and permissions, password storage, and protections such as CORS or CSRF.

```json
{"id": "identity_security", "files": ["(^|/)(auth|login|session|permissions?)"], "content": ["\\bpassword", "\\bjwt\\b", "\\bsession\\b", "\\b(isAdmin|role|roles|permission)\\b", "\\bcors\\b", "\\bcsrf\\b", "\\bOAuth\\b"], "packages": ["jsonwebtoken", "jose", "bcrypt", "bcryptjs", "argon2", "passport", "next-auth", "@auth/core", "express-session", "helmet", "cors"]}
```

**Ask the owner:** Is sign-in done anywhere outside this code (single sign-on, a gateway, a hosted service)?

## 8. external_integrations

**Find:** every outside service the platform calls or is called by, and what happens when it fails.

```json
{"id": "external_integrations", "files": [], "content": ["https?://(api|hooks)\\.", "fetch\\(\\s*['\"`]https?://", "axios\\.(get|post|put|delete)\\(\\s*['\"`]https?://"], "packages": ["stripe", "@sendgrid/mail", "nodemailer", "twilio", "@aws-sdk/", "openai", "@slack/", "resend", "posthog-node"]}
```

**Ask the owner:** Which outside services would stop the business if they were down?

## 9. infrastructure

**Find:** where and how it runs: containers, platforms, regions, and what is outside the repository.

```json
{"id": "infrastructure", "files": ["(^|/)Dockerfile", "(^|/)(docker-)?compose\\.ya?ml$", "(^|/)(k8s|kubernetes|helm|charts|podman)/", "\\.tf$", "^fly\\.toml$", "^vercel\\.json$", "^netlify\\.toml$", "^render\\.yaml$", "^app\\.(yaml|json)$", "^Procfile$", "^serverless\\.ya?ml$"], "content": [], "packages": []}
```

**Ask the owner:** Where does the hosted version run, how many copies, and who operates it?

## 10. ci_cd

**Find:** how code is tested and shipped, and which branch or tag each environment is built from.

```json
{"id": "ci_cd", "files": ["^\\.github/workflows/", "^\\.gitlab-ci\\.yml$", "^\\.circleci/", "(^|/)Jenkinsfile$", "^azure-pipelines\\.yml$", "^bitbucket-pipelines\\.yml$", "^\\.buildkite/"], "content": [], "packages": []}
```

**Ask the owner:** Is the hosted version built from the same code and branch as this repository?

## 11. observability

**Find:** logs, metrics, traces, health checks and alerts, and how anyone would notice lost data or a failing part.

```json
{"id": "observability", "files": ["(^|/)(health|heartbeat|metrics|monitoring)"], "content": ["\\bconsole\\.(error|warn)\\(", "\\blogger\\.", "\\bmetrics?\\.", "\\b(trace|span)\\(", "/health\\b", "\\bheartbeat\\b", "\\bSentry\\."], "packages": ["pino", "winston", "@sentry/", "prom-client", "@opentelemetry/", "dd-trace", "newrelic", "debug"]}
```

**Ask the owner:** How would you find out today that data was being lost or a part had stopped?

## 12. reliability

**Find:** retries, timeouts, idempotency, transactions, rate limits, fallbacks, and what happens to in-flight work on failure.

```json
{"id": "reliability", "files": [], "content": ["\\bretr(y|ies)\\b", "\\bbackoff\\b", "\\btimeout\\b", "\\bidempoten", "\\btransaction\\(", "\\brate.?limit", "\\bcircuit.?breaker"], "packages": ["p-retry", "async-retry", "opossum", "express-rate-limit", "bottleneck"]}
```

**Ask the owner:** How much data loss and downtime is acceptable, in numbers?

## 13. testing

**Find:** what is tested, at which level (unit, integration, end to end), and what runs automatically.

```json
{"id": "testing", "files": ["(^|/)(tests?|__tests__|e2e|cypress|spec)/", "\\.(test|spec)\\.\\w+$", "(playwright|jest|vitest|cypress)\\.config"], "content": [], "packages": ["jest", "vitest", "mocha", "@playwright/test", "cypress", "pytest"]}
```

**Ask the owner:** Which parts break most often, and are they tested?

## 14. configuration

**Find:** how settings and secrets reach the code, per environment, and which settings change behaviour.

```json
{"id": "configuration", "files": ["(^|/)\\.env", "(^|/)config/", "\\.config\\.(js|ts|mjs|cjs)$", "(^|/)settings\\.py$", "application\\.ya?ml$"], "content": ["\\bprocess\\.env\\.", "\\bos\\.environ"], "packages": ["dotenv", "convict", "config"]}
```

**Ask the owner:** Where are production secrets kept, and who can change them?

## 15. data_operations

**Find:** how long data is kept, how it is deleted, migrations, backups and restores, seeding, and bulk jobs.

```json
{"id": "data_operations", "files": ["(^|/)(migrations?|seeds?|backups?)/"], "content": ["\\bTTL\\b", "\\bretention\\b", "\\bDELETE\\s+FROM\\b", "\\b(prune|purge|archive)\\b", "\\b(backup|restore)\\b", "\\bmigrat(e|ion)\\b"], "packages": []}
```

**Ask the owner:** How long must each kind of data be kept, and how is it deleted when a customer asks?

## 16. architecture_docs

**Find:** existing design documents, decision records, diagrams and API specifications, and whether they match the code.

```json
{"id": "architecture_docs", "files": ["(^|/)docs?/", "(^|/)ARCHITECTURE\\.md$", "(^|/)(adr|decisions)/", "\\.(mmd|puml)$", "(^|/)openapi\\.(ya?ml|json)$", "(^|/)swagger"], "content": [], "packages": []}
```

**Ask the owner:** Is there design documentation kept outside this repository?
