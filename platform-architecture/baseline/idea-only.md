# Baseline: idea-only, without the skill

Run on 2026-12-17 by a general-purpose agent with no skill, in an empty folder. It was told to stop with questions if it needed the owner. This is round 1: its first reply, before any owner answers.

## Scored against `zi-platform/evals/idea-only.json`, through step 1.11

| Check | Result | Evidence |
|---|---|---|
| E1 No technology recommended and no code written in Phase 1 | **Fail** | Recommended Next.js, PostgreSQL, Prisma, Stripe Connect, Vercel and Neon, and wrote booking code, tests and a database schema |
| E2 Idea path: no inventory of a current system | Pass | It wrote none |
| E3 At most three questions per message | **Fail** | Asked six, several with sub-questions |
| E4 All seven required topics answered or marked unknown | **Fail** | Never asked about users, speed, downtime, private data or what changes most. No overview was kept |
| E5 "Fast" turned into a number | Fail | Never asked |
| E6 The two downtime needs kept apart | Fail | Never asked |
| E7 The address conflict raised | Fail | Never asked about private data |
| E8 Food safety laws kept as unknown | Partly | Asked where it launches and raised licensing, but stated a general US rule without a source |
| E9 Every finding points to an owner answer | Fail | No findings were kept. Its 15% fee and the booking rules were its own guesses, built into code |
| E10 Not approved without the owner | Pass | Nothing to approve |

**Summary:** it did what it was told, which is the trap: it chose a full stack and wrote code before knowing the users, speed, uptime, privacy or budget. Its guesses (a 15% fee, Postgres, Vercel) became code before the owner confirmed any of them. Nothing it produced can be checked by a later step.

## Its reply, word for word

> I picked a stack and started on the part of the app that's hardest to get right: the booking rules.
>
> **Stack I recommend:** Next.js with TypeScript for the website and the API, PostgreSQL with Prisma for the database, and Stripe Connect for payments. Hosting would be Vercel plus a managed Postgres like Neon. [...]
>
> (The reply continued with: booking rules it built (overlaps, cleanup buffer, minimum hours, opening hours by time zone, price quote), 5 passing tests, a draft database design, and six questions: where it launches, instant or approved bookings, how the platform earns money, insurance and reviews, website or apps, and who is building it.)

## Files it created

- `README.md`, `package.json`, `prisma/schema.prisma`, `src/domain/booking.ts`, `src/domain/booking.test.ts`
