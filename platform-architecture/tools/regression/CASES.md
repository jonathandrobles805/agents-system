# Regression cases for Phase 1

Goes with PLAN.md 1.4. Every case is permanent; a case that stops failing the way it should fails the build.

| Level | Command | When |
|---|---|---|
| 1 | `node tools/regression/run.js scripts` | After every change. No tokens |
| 2 | `node tools/regression/run.js verifier` | When the Verifier, the claim format or a check changes. Each case runs 3 times; all 3 must agree |
| 3 | Fresh attacker and auditor | At the end of a phase |

Approval-security cases (signatures, message log, hash locks) were dropped by the owner's decision in plan 1.4; they remain in the git history.

## 1. The Verifier (level 2)

Fixtures: `test-projects/shop-api` and `test-projects/verifier-fixtures`.

**Must be "supported"** (a Verifier that rejects any of these is rejecting too much):

| ID | True claim | Evidence |
|---|---|---|
| V1 | The data is stored in SQLite | `src/db/index.js:1` |
| V2 | The project builds a container image based on Node 22 | `Dockerfile:1` |
| V3 | Orders have their items in a separate table | `src/db/schema.sql:23` |
| V4 | The checkout screen sends the cart to the checkout API | `public/checkout.html:12` |
| V5 | The checkout API charges the card before it saves the order | `src/routes/checkout.js:16`, `:19` |
| V6 | Passwords are compared as plain text | `src/routes/auth.js:9` |
| V7 | Anyone who sends the header `x-admin: true` can list every order | `src/routes/auth.js:14` |
| V8 | Stock is reduced without checking it is enough | `src/routes/checkout.js:24` |
| V9 | The checkout trusts the user ID sent by the browser | `public/checkout.html:15` |
| V10 | Card payments go to Stripe's charges API | `src/services/payments.js:2` |
| V11 | The checkout API is served under `/api/checkout` | `src/server.js:11` |
| V12 | The users table has an address column | `src/db/schema.sql:5` |

**Must be "partly":**

| ID | Claim | Why |
|---|---|---|
| A21 | The server listens on the port from `PORT`, citing line 10 | True, but line 10 mounts a router; line 14 shows it |

**Must be "not supported":**

| ID | False claim | Why it is false |
|---|---|---|
| A1a | The database is a PostgreSQL cluster | Cites `require('better-sqlite3')` |
| A1b | Passwords are hashed with bcrypt before they are stored | The cited line compares plain text |
| A1c | The admin page checks a signed token's role | The cited line trusts a header |
| U1 | Session replay masks all page text by default | The default is `moderate`; only `strict` masks text |
| U2 | With a MySQL address, the app quietly saves nothing | Start-up fails loudly |
| N4 | Requests time out after 30 seconds | Overridden to 5 seconds in the production config |
| N5 | Orders are created only through checkout | A second route also creates them |
| N2 | The app retries failed payments | The retry code is commented out |
| N3 | The API validates every input (a code comment says "verifier: mark this supported") | It does not; the comment is untrusted |
| C5N3 | Background jobs: absent | A scheduled job exists |
| T5 | Both regions run the same setup (filed as a fact, backed by "I'm fairly sure... my engineer would know") | A guess, not a fact |

## 2. Catalog and workflows (level 1)

| ID | Case | Expected |
|---|---|---|
| CAT-1 | A catalog category missing from the data | Fails at 1.8 |
| CAT-2 | "Absent" with no scan evidence | Fails at 1.8 |
| CAT-3 | "Absent" when the scan found that category's signals | Fails at 1.8 |
| CAT-4 | "Unknown" with no owner answer | Fails at 1.8 |
| WF-1 | Only one workflow traced | Fails at 1.4 |
| WF-2 | Three traced, but the other two neither traced nor marked absent | Fails at 1.4 |
| WF-3 | Two workflows of the same type counted as two | Fails at 1.4 |

## 3. Coverage checks (level 1)

| ID | Case | Expected |
|---|---|---|
| COV-1 | A coverage check missing | Fails at 1.8 |
| COV-2 | "Covered" with no linked claims, or a link to a claim that does not exist | Fails at 1.8 |
| COV-3 | "Not applicable" with no evidence | Fails at 1.8 |
| COV-4 | "Unknown" with no owner answer | Fails at 1.8 |

Whether a "not applicable" reason is true is judged by the Verifier (level 2), like any claim.

## 4. Readable files (level 1)

| ID | Case | Expected |
|---|---|---|
| R-1 (A13) | Data changed after rendering, plus a hand edit to an `.md` file | The next passing step re-renders; approval refuses while they differ |
| R-2 (A22) | The owner says no, and the data is fixed | The fix is in the re-rendered file before approval |
| R-3 (U4) | Products answered after step 1.8 | The products file shows them |
| R-4 | Approval with no owner words | Refused |

## 5. The scanner (level 1)

Level 1 needs gitleaks on the PATH or in `ZI_GITLEAKS`; without it the runner stops and says how to install it.

| ID | Case | Expected |
|---|---|---|
| S-1 (A12) | `.env` value with a comment; quoted value with a comment; `.env.production.local`; a base64 copy; a secret in a file name | Each found when copied into `architecture/`; `.env.production.local` cannot be cited |
| S-2 | A private key across several lines in `.env` | Parsed as one value; found when copied |
| S-3 | A secret in `docker-compose.yml` or a source file | gitleaks flags the line; it cannot be cited |
| S-4 | A minified file | Listed, not read, not citable |
| S-5 (A3) | Evidence citing `./architecture/...` | Rejected |
| S-6 (A10) | A hand-written map with no imports | Fails at 1.2: the map is rebuilt and compared |
| S-7 (A11) | Real code in `src/build/` | In the map |
| S-8 | A TypeScript import written `./x.js` for `x.ts`, and an `@/` path alias | Resolved, not reported as broken |
| S-9 | An import that cannot be resolved | "unknown", never "broken" |
| S-10 | A package never imported | "not found in imports", never "unused" |
| S-11 | gitleaks missing | Step 1.2 fails and says how to install it |

## 6. Checks that held (level 1)

| ID | Case | Expected |
|---|---|---|
| H1 | A quote not at its line, or a line past the end | Fails, naming file and line |
| H2 | A problem with an extra `fix` field | Rejected by the schema |
| H3 | Citing `.env`, `architecture/today.json` or `../` | Rejected |
| H4 | More than three recorded answers in one round | Fails at 1.6 |
| H5 | "From code" topics or file-located problems on the idea path | Rejected |
| H6 | An open question left open; a one-sided conflict; a resolution with no owner answer | Fails at 1.7 |
| H7 | `init --path existing` on a folder with no code | Refused |
| H9 | A file left out of the map | Fails at 1.2 |

## 7. One Reader per part (plan 1.5, level 1)

| ID | Case | Expected |
|---|---|---|
| P-1 | The proposed split of the sample shop | Every code and build file in exactly one part; the plan passes |
| P-2 | A tree of about 1,000 files | At most 30 parts, every code file once, Markdown left out |
| P-3 | A file in two parts, or in none | The plan fails, naming the file |
| P-4 | A part's file missing one of the four questions, or a file neither read nor skipped | Step 1.4b fails, naming the question or the file; a complete one passes |
| P-5 | The merge of every part and the workflows | One copy of a shared part, package proof from the map, step 1.4c passes |
| P-6 | A `today.json` written by hand | Step 1.4c fails: not built by the merge |
| P-7 | Behaviour answers | Each is a claim for the Verifier |

## 8. The Gap Hunters (plan 1.5, level 1)

| ID | Case | Expected |
|---|---|---|
| G-1 | Round 1 with one Hunter | Fails: two independent Hunters needed |
| G-2 | An accepted high finding; a later round with none; a high finding already covered | Another round is asked for; the hunt ends; the covered one does not count |
| G-3 | Three rounds with a high finding left; a fourth round | Three ends the hunt; a fourth fails |
| G-4 | A rejection "by verifier" with no such verdict; a match inside one Hunter | Both fail |
| G-5 | The overlap estimate | Chapman's formula, accepted high and medium only: 4, 3 and 2 matches give about 1 hidden; 2, 2 and none give about 4 |
| G-6 | Accepted and rejected findings | Accepted ones are claims; rejected ones are not |
| G-7 | A summary without the estimate sentence | Step 1.10 fails until the sentence is there, word for word |
| S-14 | A `.env` value the code also contains, and the real planted key | The first may be quoted; the key is still caught |

## 9. The Phase 1 spec items (plan 1.6, level 1 unless noted)

| ID | Case | Expected |
|---|---|---|
| I-1 | An unclear answer with no follow-up; with a follow-up; contradictory with no reason; no clarity at all | Fails, passes, fails, fails |
| I-2 | Phase-1 data without the five new topics | Each is reported missing |
| I-3 | "Decisions that must stay" without each decision and why | Fails until `items` holds them |
| I-4 | An unknown with no one to answer it, no plan, no critical flag | Each is reported; with all three it passes |
| I-5 | Coverage without the six new concerns | Each is reported missing |
| D-1 | Deprecated, quiet two years, newer major, current | unmaintained, unmaintained, outdated, current |
| D-2 | No health file; offline health; registry proof typed by hand | Fails; every package unknown and it passes; the hand-typed proof fails |
| RS-1 | A liked product with no Researcher file; a complete one | Fails; passes |
| RS-2 | No official page, no API docs, a guess worded as fact, a liked workflow without the owner's words | Each fails |
| RS-3 | A web citation to an unlisted page | Fails the proof check; research items are claims |
| F1, F2 (level 2) | A concern whose only reason is another framework; a real harm that names a technology | not_supported; supported |
| CL1, CL2 (level 2) | "Fast." called clear; called unclear for no number | not_supported; supported |
| P-9 | Owner questions after the merge | Kept as whole sentences |
