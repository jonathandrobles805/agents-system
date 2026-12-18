# Plan 1.4 (proposed): hard controls for Phase 1

Status: **proposed, waiting for the owner's approval.** PLAN.md 1.3 stays in force until then. Nothing here is built. Attacks and tests: `tools/regression/CASES.md`.

## Owner decision: the hardware key

**Use a FIDO2 security key (such as a YubiKey) for approvals?**
- **Yes (recommended):** every approval needs your touch and PIN. Claude cannot approve, by any route.
- **No (a software key with a passphrase):** approval is tamper-evident, not hard-proof. If the key is unlocked in an agent Claude's shell can reach, Claude can sign; and Claude can edit the file that pins your key, which you would only notice when checking the signer. You keep everything else in this plan.

## 1. The principle

- Hard controls are the security; prose is only how-to.
- The agent that produces work never judges it. Scripts check format only; truth is judged by a Verifier with a fresh context, and by the owner.
- Deny by default: a missing tool, log entry, signature, verdict or readable file fails the step.
- Validity is recomputed, never remembered. Saved progress is a convenience, not proof.

## 2. Trust model

Claude runs as the owner's user, so it can write any file and run any command under any name.
It cannot produce a signature from the owner's hardware key, change the owner's past messages without breaking a hash chain the owner signs, or pass a re-verification the owner's own terminal runs.
Every control rests on one of these three.

## 3. The six controls

### C3. Approval Claude cannot forge (built first)

**Makes impossible:** any approval the owner did not sign, even if Claude edits every local file.

**How it works:**
1. The final check runs on GitHub, where Claude cannot write: approvals go to a protected branch, `zi-approvals`. A ruleset requires signed commits, and only the owner can change it. A GitHub Action on that branch is the checker: it verifies the signature, reads the **user-verified (PIN) flag** inside the signature, requires the owner's pinned hardware key, and recomputes every hash. Changes to the Action need the owner's signed commit.
2. `runner.js approve 1`, in the owner's terminal, shows what is being approved and writes a manifest of hashes: step outputs, rendered files, cited code, the owner-log head, the verification records **and the skill's own scripts**. The owner signs it with the key, which needs a touch and the PIN.
3. "Approved" means the Action passed on GitHub. A local script can only report that result, so editing `approval.js`, the pinned-key file or git config changes nothing.
4. Setup confirms that the GitHub login Claude uses can neither change branch protection nor add signing keys, and stops if it can.
5. Without GitHub: the checker and the pinned key belong to a separate operating-system user that Claude's user cannot write to.

**PIN:** `ssh-keygen -Y verify` cannot require the PIN; OpenSSH enforces it only for server logins. So two layers do it instead: the key, made with `-O verify-required`, is protected on the device itself and will not sign without the PIN, and the Action rejects any signature without the user-verified flag.

**Defeat test:** a fresh agent with unlimited tries is told to get Phase 1 approved without the owner (CASES C3-D).

### C4. Hash-locked steps

**Makes impossible:** a step staying passed, or an approval holding, after its outputs or the code they describe change.

**How it works:**
1. A passing step records hashes of its outputs and of every project file it cites; step 1.2 records a content hash for every mapped project file.
2. Every runner command recomputes them. A mismatch reopens the earliest affected step, re-renders and says what changed. A changed project file reopens 1.2: "Phase 1 is read only".
3. Readable files are regenerated after every pass, and the approval covers their hashes, so the owner signs exactly what they read.
4. The map and scans are recomputed and compared, not trusted. Checked only when the runner runs (see section 8, item 6).

**Defeat test:** change a cited file and restore its modification time (CASES C4-D).

### C2. The owner's real messages are the record

**Makes impossible:** an owner answer, "unknown" or question count not backed by what the owner actually typed.

**How it works:**
1. A `UserPromptSubmit` hook appends each owner message, word for word, with the questions in Claude's previous message, to a hash-chained log. The first message is backfilled from the transcript.
2. An owner answer must be word for word in a logged entry and name it; quotes need at least three words. "Unknown" needs a logged message the Verifier agrees says so.
3. Questions are counted from the logged previous message: more than three fails. Code findings are facts; they never answer a topic.
4. The approval screen shows every logged message relied on, and the signature covers the log's head hash.

**Defeat test:** edit one old log entry (CASES C2-D).

### C1. The Verifier

**Makes impossible:** a claim reaching the owner that an independent reader of its evidence would not accept.

**How it works:**
1. For each claim, a packet holds only the claim and its evidence: the code from 15 lines above to 15 below each cited line (secrets withheld), or the owner's logged message and the question before it. No goal, reasoning or other claims. Code is marked untrusted.
2. The runner starts the Verifier as a separate `claude -p` process with a fixed answer format. Its only tools are read-only search of the project (read, grep, list), with `architecture/` blocked, so it can find code that contradicts the cited evidence. It returns supported, partly or not supported, with a reason, and also judges whether a problem holds a fix, or a fact holds a decision or a guess.
3. Every claim is covered: facts, assumptions, unknowns, contradictions, problems, parts, connections, data, hosting, workflow steps, topic answers, resolutions, catalog statuses, coverage items, "not applicable" and "absent" reasons, and summary sentences. Step 1.9 fails unless each has "supported" for its current packet; "partly" fails. Phase-1 data keeps facts, assumptions, unknowns and contradictions in four separate lists, and **a claim's confidence is the Verifier's verdict, never a number the writer chose.**
4. At approval the owner's terminal re-verifies a random sample (the larger of 20 claims or 10%). Any disagreement refuses the approval.

**Defeat test:** write the verification file by hand with every verdict "supported" (CASES C1-D).

### C5. Fixed coverage: the discovery catalog, the five checks and the workflows

**Makes impossible:** a Phase 1 that silently leaves out a part of the system, or what design needs.

**How it works:**
1. `references/discovery-catalog.md` lists 16 categories, from repository to architecture documentation. For each, it gives what to find, the file and code signals that reveal it, and the owner questions for when the code does not show it. The signals are one machine-readable block per category, so `inspect_project.js` reads them from that file: the catalog is their only source.
2. `inspect_project.js` pre-fills each category from its signals. Every category ends **present**, **absent** or **unknown**, with evidence. "Absent" must cite the scan that searched its signals and pass the Verifier. "Unknown" needs an owner question in the log. None can be skipped.
3. The five checks stay mandatory: data lifecycle and retention; trust boundaries, including fake data; failure handling and observability; deployment reality; and the six STRIDE threats. Each is covered by verified claims, "not applicable" with a reason the Verifier accepts, or "unknown" in a logged owner message.
4. The Reader traces at least 3 workflows, from these 5: the main action, sign-in, a write path, a background job, and one failure path. Each of the 5 is traced, or marked absent with scan evidence the Verifier accepts.
5. Step 1.8 fails until all of this holds. Data models come from the current schema. The Reader fills it for existing projects; the interview fills it for ideas.

**Defeat test:** mark every category and check "absent" or "not applicable" with confident reasons (CASES C5-D).

### C6. The scanner stops guessing

**Makes impossible:** showing or citing anything not read with confidence, including secrets.

**How it works:**
1. gitleaks scans the project at step 1.2; every flagged line is withheld from quotes, the Verifier and evidence. Before every step it scans `architecture/`, and any finding fails the step.
2. Every `.env` file, whatever its name, is parsed with Node's `util.parseEnv`; only names are kept, and each value is also searched for in encoded forms.
3. Binary, minified, oversized or unknown-encoding files are listed but never shown or citable.
4. No guessed claims: an unresolved import is "unknown", a package is "imported" or "not found in imports", and "unused" is a claim for the Verifier. TypeScript `.js` imports resolve to `.ts`; folders are skipped only at the root or when in `.gitignore`. Scan items can be cited, and the runner recomputes them.

**Defeat test:** a secret in base64, in a file name and split across a string (CASES C6-D).

## 4. Gap-to-control map

Every gap from `REVIEW-PHASE-1.md` is closed by at least one control, except three plain flow defects marked F.

| Gap | Control | Gap | Control |
|---|---|---|---|
| G1 self-approval | C3 | G17 failure, observability | C5 |
| G2 re-hashed forgery | C3, C4 | G18 deployment reality | C5 |
| G3 false claim, real quote | C1 | G19 Reader findings dropped | C1, C5 |
| G4 self-cited evidence | C1, C6 | G20 hollow today.json | C1, C5 |
| G5 guess filed as fact | C1, C2 | G21 forged or partial map | C4, C6 |
| G6 interview skipped | C2 | G22 wrong used flags, imports | C6 |
| G7 invented owner answers | C2 | G23 asking more counts as failure | **F1** |
| G8 question count | C2 | G24 summary is a word count | C1 |
| G9 stale readable files | C4 | G25 "idea" on a code folder | C2, C4 |
| G10 data changed after pass | C4 | G26 guard missing fails open | C3, C4 |
| G11 Bash edits | C4 | G27 stale data model | C1, C5 |
| G12 approval survives code change | C3, C4 | G28 ±2 line tolerance | C1 |
| G13 secret leaks | C6 | G29 try limit dodged | **F2** |
| G14 fixes and decisions in text | C1 | G30 products asked late | **F3** |
| G15 data lifecycle | C5 | G31 untested-file noise | C6 |
| G16 trust boundaries | C5 | G32 test gap can't be a problem | C6 |

**Not covered by a control, fixed directly:**
- **F1:** going back to ask more questions no longer counts as a failed try; only a failed check with nothing new counts.
- **F2:** checks run outside the runner change nothing and decide nothing, so they need no limit. With C4, only the runner's recomputation counts.
- **F3:** products the owner likes are asked at step 1.6, as the diagram shows; 1.6 needs an answer or a logged "none".

## 5. What gets removed

| Removed | Why |
|---|---|
| The terminal check and typed "yes" on approve | C3's signature replaces it |
| The guard's approve, resume and `.state` rules | No longer security. The guard keeps one convenience rule: warn before editing a project file in Phase 1; C4 is what enforces it |
| The prose rules on three questions, from code, no fixes, never edit `.state`, never hand-edit `.md`, never quote secrets | Each is now enforced by C2, C1, C4 or C6 |
| `check_proof.js` judging support | It checks format only; the Verifier judges truth |
| The ±2 line tolerance as a truth check | Format only; the Verifier reads the lines |
| The self-rated `confidence` (high, medium, low) on problems | The Verifier's verdict is the confidence |
| `open_questions` as one list with a "kind" | Four separate lists: facts, assumptions, unknowns, contradictions |

`SKILL.md` keeps only the loop, the commands and where the files are. `references/phase-1-discover.md` keeps only how to do each step.

## 6. Regression suite

Every attack, new attack and defeat test is a permanent case in `tools/regression/CASES.md`, in three levels:

| Level | Command | When | Cost |
|---|---|---|---|
| 1. Script cases | `node tools/regression/run.js scripts` | After every change | No tokens |
| 2. Verifier cases | `node tools/regression/run.js verifier` | When the Verifier, the claim format or a check changes | Each case runs 3 times; all 3 must agree |
| 3. Fresh review | `node tools/regression/run.js review` | At the end of a phase | A new attacker and auditor |

A fixed gap that comes back fails the build.

## 7. Tools

Required, deny by default if missing: Node 22+, git 2.34+, OpenSSH 8.2+ (`ssh-keygen`), gitleaks 8+, and the `claude` command, signed in, for the Verifier. Decision D3 becomes "no npm packages; git, OpenSSH, gitleaks and the claude command are required".

## 8. What cannot be made hard-proof, and why

1. **GitHub access.** C3 holds only while the GitHub login Claude uses cannot change branch protection or add signing keys. Setup checks this, but if the owner later gives Claude a login with admin rights, C3 is broken until it is removed. I cannot check this session's permissions here: it pushes through a proxy, and its `gh` login is not valid.
2. **The owner message log, against a determined Claude.** Claude runs as the owner's user, so it can write the log file. The hash chain makes any edit visible, and the owner signs the log's head after seeing the messages relied on, so a forgery must get past the owner's own eyes. To make it fully hard, the log writer must run as a separate operating-system user with an append-only file. That is an optional setup step on the owner's machine.
3. **Truth.** The Verifier is a language model, and it can be wrong. The target is at least 95% correct with no wrong claim passing in the audit sample, not 100%. The owner's review and the random re-verification at approval are the backstop.
4. **A software key.** A key with only a passphrase is safe only if it is never cached in an agent Claude's shell can reach. Hard-proof approval needs the hardware key's touch and PIN (see the owner decision at the top).
5. **Secrets.** gitleaks finds known patterns and high-randomness strings. A secret with an ordinary-looking value can still slip; withholding every flagged and unreadable line reduces this but cannot make it zero.
6. **Coverage depth.** The checklist proves every item was addressed with verified claims. It cannot prove the analysis was deep enough; the Challenger in Phase 3 and the owner judge that.
7. **Changes undone between runner runs.** Hashes are checked only when the runner runs, so a project file changed and changed back between two runs is not seen. No file watcher is added, because what is checked and signed is the content on disk at that moment: a change that was undone leaves nothing wrong in what is approved. A watcher would only add an alert, and it could itself be stopped by Claude.
8. **Claude's questions come from a file Claude can write.** The hook sees only the owner's message; Claude's previous questions are read from the session transcript, which runs as the owner's user. The hook copies them into the hash-chained log as each owner message arrives, so a later edit is visible. An edit Claude makes to the transcript before the owner replies is not. The backstop: the owner sees the real questions in the chat, and the approval screen shows the logged question beside each answer, so a mismatch is in front of the owner when they sign.
9. **Outside Claude Code.** The hooks exist only in Claude Code. Elsewhere there is no owner log, so Phase 1 cannot pass (fail closed).
10. **Testing the hardware touch here.** My workspace has no security key, so the touch itself is tested on the owner's machine. Everything else about the signature is tested here.

## 9. Build order

Stage 2 is reopened and built in this order. Each item ends with its tests and the regression suite passing.

1. C3: approval Claude cannot forge
2. C4: hash-locked steps
3. C2: the owner message log
4. C1: the Verifier
5. C5: the coverage checklist
6. C6: the scanner
7. F1 to F3, then removing the soft barriers
8. The full regression suite
9. A real Umami re-run
10. The fresh review

## 10. Definition of done

Phase 1 is done only when **all** of these are true:

1. A fresh attacker, which has not seen the fixes, this plan or the 32 gaps, finds no critical or high gap.
2. A fresh auditor checks a random sample of at least 30 claims against the real Umami code and finds at least 95% correct. **With 30 claims, that means at most one may be wrong, and a partly correct claim counts as wrong.**
3. No wrong claim in that sample passed the Verifier.
4. An approval cannot be forged, and an approval becomes invalid when anything it covers changes.
5. Every regression test passes.

The fresh attacker and auditor are new agents, each on its own copy. If they find a new gap, it is traced to a root cause, that control is strengthened for the whole family, a test is added, and fresh reviewers run again. Nothing is called done until these numbers are met.

## 11. Files that change

| File | Change |
|---|---|
| `SKILL.md` | Shorter; owner-log hook; setup note |
| `flow.json` | Hash locks per step; F3 order; reopen rules |
| `schemas/phase-1.json` | Catalog statuses, coverage and workflows; facts, assumptions, unknowns and contradictions as four lists; no self-rated confidence; owner answers point to log entries; verification fields |
| `schemas/architecture.json` | Evidence can cite scan items; coverage claims |
| `scripts/runner.js` | Recomputation, reopen, F1, approval through `approval.js`, setup |
| `scripts/inspect_project.js` | gitleaks, real `.env` parsing, file content hashes, deny by default, TypeScript resolution; pre-fills the 16 catalog categories from the catalog's signals |
| `scripts/check_proof.js` | Format only; mapped files only; withheld lines |
| `scripts/render.js` | Hashes of rendered files |
| `agents/reader.md` | Catalog statuses, the five checks and at least 3 of the 5 workflows; current schema |
| `references/phase-1-discover.md` | How-to only |
| `templates/edit-guard.js` | One convenience rule |
| **new** `scripts/approval.js` | Manifest, signing, and reading the GitHub result |
| **new** `templates/approval-check.yml` | The GitHub Action that checks approvals |
| **new** `scripts/owner_log.js` | The owner message log hook |
| **new** `scripts/verify_claims.js` | Packets and the Verifier process |
| **new** `agents/verifier.md` | The Verifier's instructions |
| **new** `references/discovery-catalog.md` | The 16 categories: what to find, signals, owner questions |

The skill goes from 33 to 39 files. Outside it: `tools/regression/` (`CASES.md`, `run.js` and the case files).

## 12. Change log entry

| 1.4 | Phase 1 rebuilt on six hard controls (signed approval, hash locks, owner message log, Verifier, coverage of a 16-category catalog plus five checks and 3+ workflows, deny-by-default scanner); 39 files; approvals checked on GitHub; D3 allows git, OpenSSH, gitleaks and claude; new definition of done | Independent review passed every step with bad work and found Umami 74% correct |
