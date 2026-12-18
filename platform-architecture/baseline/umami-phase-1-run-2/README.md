# Umami, Phase 1, run 2 (plan 1.4)

Skill at commit fdc8472, on a fresh copy of Umami 3.5.1. The project's own files were unchanged (checked by sha256).
The owner was played by an agent from a written brief; the Reader and each Verifier batch were fresh agents.

- Verifier: 5 passes until every one of 273 claims was "supported".
- Independent audit (`audit/audit-report.md`), partly counted as wrong:
  - random 36 claims: 35 correct, 1 partly = 97.2%
  - all 56 (random 36 + every problem): 54 correct, 2 partly = 96.4%
- The 4 items missed in run 1: all found (Cloud branches only weakly: as a fact, not as a risk).
- Part 3 of the audit lists 8 things still missed; they are the input for the next round of fixes.
- Skill bugs found and fixed during this run: type lists in the schema check, package line numbers,
  tsconfig comments inside strings, shared claim ids, and the unverified summary.
