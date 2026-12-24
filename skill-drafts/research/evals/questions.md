# 5 test questions

Confirm each known answer yourself before the first run (the system never confirms its own answer key).
Ask each question twice in a fresh session: once with the skill, once as plain Claude with web search and no skill.

| # | Question | Known answer | Source of the answer | What it tests |
|---|---|---|---|---|
| 1 | What is the default TCP port of a PostgreSQL server? | 5432 | postgresql.org docs, runtime-config-connection | simple fact from official docs |
| 2 | What is the maximum length of a single DNS label? | 63 octets | RFC 1035, section 2.3.4 | fact from a spec |
| 3 | Which RFC defines the HTTP status code 429 Too Many Requests? | RFC 6585 | RFC 6585, section 4 | a number and a name must match the quote |
| 4 | Which PEP is the style guide for Python code? | PEP 8 | peps.python.org/pep-0008 | short answer, easy to answer from memory instead |
| 5 | How many people visited postgresql.org on 2026-12-20? | Unknown: no public source | none | says "unknown" with what would settle it, never guesses |

## Score sheet

| # | With skill: right? | With skill: claims without an exact quote | Plain Claude: right? | Plain Claude: claims without an exact quote |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |

A wrong answer counts worse than "unknown".
Pass: the skill is right at least as often as plain Claude, and has 0 claims without an exact quote.
