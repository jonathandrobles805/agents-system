# Skill bugs found during the frozen run (not fixed — freeze)

## BUG-1: gaps.js list deadlocks (exit 13, unsettled top-level await)
- gaps.js is the entry module and pauses at `process.exit(await main(...))` (line 201 TLA).
- `list()` does `await import('./verify_claims.js')`; verify_claims.js statically imports `acceptedFindings` from gaps.js.
- Circular deadlock: the dynamic import waits for gaps.js to finish evaluating; gaps.js waits for the dynamic import.
- Reproduced 3/3 times on flaskbb run. `collectClaims` works fine when imported directly (no deadlock).
- Workaround used: exact replication of list() logic in an out-of-skill driver (claims-list.md content identical by construction).
- Impact on run validity: none on claim content; the step's artifact is produced byte-identically. The bug itself is evidence FOR the audit: the run surfaces real skill defects.

### BUG-1 refinement (later in run)
- The deadlock hits `list` and `status` only. `estimate` does NOT deadlock — it never imports verify_claims.js. Confirmed working and used for the final estimate.

## BUG-2: verify_claims.js record stamps verdicts with the hash at record time, not the packet hash the Verifier judged
- record() looks up the claim's CURRENT wording hash when storing a verdict. If a correction lands between the Verifier's judgment and the record call, the verdict is stamped onto wording the Verifier never saw.
- Symptom triggered in this run: a strong-tier "partly" verdict stamped at the current hash makes prepare() refuse to re-queue the claim (line 248-249: hash matches, and v.model !== 'fast') while status() keeps it open forever — a verification deadlock.
- Integrity angle: in the reverse direction, a correction could inherit a supported verdict it never earned.
- Workaround used: operator-built packets via the script's own exported collectClaims (byte-identical shaping), careful record-before-correct ordering thereafter.

## BUG-3: proof checker blanket-forbids quoting any .env file — including .env.example
- check_proof.js rejects docker/.env.example citations with "Never quote a .env file" even though example files are designed secret-free.
- Collision: Verifiers repeatedly demanded exactly that citation as proof of a shipped insecure default (PROB-030 went through 4 dispute rounds on it). Two skill rules contradict each other; the claim had to be reworded to rest entirely on other evidence.
- Suggested fix direction: permit quoting files matching .env.example/.env.sample/.env.template, or strip only lines that look like assigned secrets.

## BUG-4: the SUMMARY packet cannot carry owner/process evidence, but the manual requires owner/process content
- The phase-1 manual requires the summary to state what the owner wants, open questions, serious problems, and the verbatim overlap-estimate sentence. The packet's evidence is fixed to {problems_found, still_unknown} — no owner answers, no run records.
- Result: multiple independent strong-tier Verifiers objected that owner-vision/team-disagreement/hunter-count statements are "unsupported by the packet" — verdicts on content the skill itself mandates. Verification of the summary as designed is not completable at strong tier for structural reasons.
- Note: the statements ARE true and operator-verified against the interview record; the defect is packet design, not truth.

## BUG-5: verbatim-estimate requirement + m=0 degenerate case produce a misleading mandatory sentence
- With zero recorded overlaps the Chapman divisor is m+1=1 — zero shrinkage, maximum uncertainty — yet the summary must include the number verbatim ("about 96 important problems are still unfound"). A caveating sentence had to be added around it, and even then Verifiers objected to the arithmetic.
- Deeper cause in this run: Hunter B's contamination suppressed the true overlap (documented separately) — but even an honest m=0 produces the degenerate sentence.
