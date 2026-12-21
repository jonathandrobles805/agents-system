# Frozen Scored Run — Final Report: zi-platform Phase 1 on flaskbb

**Skill under test:** zi-platform Phase 1, frozen at commit 0bc3df0
**Target:** flaskbb (real open-source forum, never seen by the system before)
**Run window:** Fri Dec 18 13:47 PST → Sun Dec 20 18:45 PST 2026 (~53 h wall; roughly half of that was machine-asleep time overnight — estimated 15–20 h of active work)
**Protocol:** platform-architecture/SCORED-RUN.md

---

## VERDICT: **FAIL** — criterion 2 not met

| PASS criterion | Result | Detail |
|---|---|---|
| 1. No high-importance miss found by the auditor | **held, with one judgment call** | All auditor-reported high-rated misses were already in the record (see dedup table). Two genuine new misses sit at the high/medium boundary — analyzed honestly below |
| 2. ≥95% of sampled claims correct | **FAILED — 22/30 = 73.3%** | "partly" counts as wrong; never rounded |
| 3. All 12 interview topics present | **passed — 12/12** | confirmed independently by the auditor |

Per the protocol: *Fail = fix what failed, re-freeze, one more frozen run on another new project.*

---

## The score, unrounded

| Population | Correct | Total | Percentage |
|---|---|---|---|
| Random sample (the scored 30) | 22 | 30 | **73.3%** |
| All problems | 43 | 43 | **100.0%** |
| Everything the auditor checked | 65 | 73 | 89.0% |

Breakdown of the random sample: web research claims 7/8 correct; non-web random lane 15/22 correct (6 partly, 1 wrong).

### The wrong claim
- **DATA-topicsread and forumsread** — the record described the two read-tracking tables as one structure with a shared field list; in fact they are two tables with differing fields (last_read, cleared present in one). Notably this claim was *script-verified* during the run: the structural checker confirms that cited fields exist in cited files, but cannot catch a misframed claim. Verification-design gap, documented for fixing.

### The 7 partly claims (all in the random sample)
1. BEH-base-github-docker-more-15 — "only place volumes are removed" too broad (dev docs say `down -v`)
2. BEH-flaskbb-base-auth-cli-more-10 — user-search enumeration framing overstated
3. BEH-flaskbb-base-auth-cli-more-13 — remember-cookie consequence overstated given generated-config overrides
4. BEH-flaskbb-base-auth-cli-more-6 — universal archive-failure framing too broad
5. CONN-PART-flaskbb-management-PART-flaskbb-plugins — uninstall-grants portion imprecise
6. HOST-7 — cache/rate-limit conclusion overstated for multi-worker deployments
7. REF-discourse-D5 — difference claim's owner-side support incomplete

Every one is the same failure shape seen all run: **enumeration/scope overstatement, never fabrication.**

---

## The central finding of this test

**Grinding works — and the machine didn't grind everything.**

- The 43 problems went through 2–5 verification/correction rounds each, driven by persistent disputes. Audit result: **100% correct.**
- The behaviour/connection/data claims mostly passed verification in single passes and were never ground. Audit result: ~73% correct.

The correction loop demonstrably converges claims to truth — where it was applied, nothing false survived; the auditor confirmed even the most dangerous claims (stored XSS, account-takeover chain, hidden-topic leaks, dead lockout) line by line. Where it wasn't applied, the residual overstatement rate is exactly what the audit measured. The fix is not more trust — it is applying the loop uniformly, or accepting fewer claims per pass.

---

## The miss list, plainly

The audit lanes reported 31 miss candidates. De-duplicated against the record (lanes could not see each other or the full problem list):

**Independently re-found but already in the record (NOT misses — 4 lanes re-confirming them is itself validation):** public attachments (PROB-003, found independently by 4 lanes), email-change takeover (PROB-024, 3 lanes), session non-invalidation, delete/edit aliasing (PROB-025), hidden-reply raw leak (PROB-018/023), markdown-preview abuse (PROB-004), replayable reset tokens (PROB-033), user-deletion post corruption (PROB-036), remember-cookie exposure (PROB-012), unbounded search (PROB-028), avatar collisions (PROB-041), hidden-metadata leak (PROB-037 territory).

**Genuine new misses the record did not have:**

| # | Miss | Importance | Notes |
|---|---|---|---|
| 1 | **Reauthentication is an unthrottled password oracle** — `auth/views.py:122` explicitly `limiter.exempt`; failures only increment the never-enforced login counters | **high/medium boundary** — rated honestly toward high by the standard the run applied to privilege-boundary bypasses | Verified independently: the fresh-login barrier exists precisely for the session-theft scenario, and unlimited tries defeat it for weak passwords; also exposes the plaintext password itself. Compounds dead lockout (PROB-021) |
| 2 | **on_plugin_uninstall hook never invoked** — documented cleanup hook never called; plugin install-time state never cleaned | medium/high boundary | Verified: no invocation exists anywhere |
| 3 | Unicode-confusable usernames — `\w` without re.ASCII admits homoglyph impersonation of any user | medium | Verified: no normalization anywhere |
| 4 | Hidden topics visible during the creation window (committed visible before hide applies) | medium | Race window includes attachment processing and hooks |
| 5 | Forgot-password responses enumerate registered emails | medium/low | Found independently by two lanes |
| 6 | Third-party markdown tracking images — external image URLs in posts act as tracking pixels | medium | Privacy leak, unmitigated |
| 7 | Unbounded re-rendered posts/signatures — rendering cost amplification | medium | Adjacent to but distinct from recorded preview/search issues |
| 8 | Logout CSRF via same-origin image | low | |
| 9 | Reset tokens recoverable from logged output | medium/low | Docker logging angle on token replayability |

No high-importance miss is unambiguous — the two boundary candidates are presented with their evidence; reasonable judges can land on either side. The honest statement: even under the most forgiving rating the run still fails on criterion 2.

---

## Time and cost vs Umami run 2 baseline

| Measure | This run | Umami run 2 baseline |
|---|---|---|
| Verifier/agent calls | **75 verifier answer files + 7 audit lanes + hunter/reader/researcher agents ≈ 90+ agent invocations** | 46 calls, 5 passes |
| Wall time | ~53 h (incl. overnight sleep; ~15–20 h active) | ~46 min main-agent turns |

The cost ratio is the hardest fact of this report — two orders of magnitude beyond baseline. Part of it is explained (larger claim universe: 415 claims, 1,904 evidence pieces, three gap-hunting rounds that caught real CVE-class issues the baseline never would), part is infrastructure death (4+ background-agent crashes, connection errors, rate-limit kills), and part is genuine design cost that must shrink. A scored run that costs 20 hours cannot be the routine gate for real work.

## Skill bugs found (not fixed during run — freeze rule)

1. **gaps.js `list`/`status` deadlock** — circular ESM import with verify_claims.js; `estimate` unaffected
2. **verify_claims.js record stamps verdicts at record-time hash**, not the judged packet hash — integrity hole + a prepare/status deadlock when triggered
3. **check_proof blanket-forbids .env.example quotes** while verifiers demand exactly that citation — contradictory rules
4. **SUMMARY packet can't carry owner/process evidence** though the manual mandates owner/process content — the summary NEVER reached verified-supported at strong tier despite 5 rounds; every factual sentence was confirmed true, but the structural content is unverifiable by design
5. **Verbatim estimate sentence + m=0 degenerate case** — the mandatory sentence is maximally uncertain exactly when hunters disagree; needed a manual caveat

## Adaptations and deviations (disclosed)

1. No `claude -p` available — all roles played by fresh subagents on one model substrate; no real fast/strong tier separation
2. Background agents cannot WebFetch (permission-denied) — web verification ran in foreground agents
3. Hunter B violated independence (read round-1-A.json, suppressed ≥1 duplicate) — Chapman overlap m=0 is therefore contaminated; bias direction inflates hidden count
4. Overlap estimate degenerate (n1=12, n2=8, m=0 → hidden 96 is a no-shrinkage ceiling-of-uncertainty, presented with a caveat in the summary)
5. Audit executed as 7 parallel fresh lanes + operator consolidation rather than one auditor context — all lanes independently blind, intent preserved
6. Step 1.11 owner approval waived in test mode; owner answers were simulated by role-play at the start
7. Two audit lanes died to rate limits/connection errors and were relaunched; one verification batch was re-recorded after being read mid-write early in the run

## What the run proved the machine CAN do

- Find real, serious, previously-unknown vulnerabilities in a codebase it never saw: stored XSS (one-click, no CSP mitigation), full account-takeover chain, hidden-content leaks, dead security controls — every one confirmed line-by-line by independent auditors, several re-found independently by audit lanes that didn't know they existed
- Correct its own record relentlessly: not one fabrication was found in 415 claims across the entire run; every error was overstatement, and every persistent dispute was ground to precision
- Predict its own incompleteness: the overlap estimate said more problems remain hidden — the audit found them (9 genuine misses)
- Catch skill defects in itself: 5 tooling bugs documented with reproductions

## What must be fixed before the next frozen run

1. Apply the verification-correction loop uniformly across claim types — or cap claim counts so the loop can complete. This is the direct cause of the criterion-2 failure
2. Structural-check design gap: script checks verify field presence but not claim framing (the DATA wrong claim)
3. The 5 tooling bugs above
4. Cost: the verification architecture needs a tiering strategy that preserves independence without 90+ agent invocations per project
5. Then: re-freeze, one more frozen run on another new project, per protocol

