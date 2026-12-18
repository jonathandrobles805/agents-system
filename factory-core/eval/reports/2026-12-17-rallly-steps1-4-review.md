# Independent review: factory Steps 1-4 on Rallly (6 items)

**Verdict: Step 1 (intake) is usable. Step 2 (triage) gets the lanes right but its risk tags are mostly noise. Steps 3 and 4 are not yet good enough for a builder to work from.** Locate's strict recall is 21/70 (0.30) against a 0.9 gate. Its line ranges hit about 13/69 real hunks. Every one of its 28 Regenerate entries is a hand-written file. As a result, 4 of 6 plans leave out real work or give it to no agent.

Recall counts code and config files only, without tests or docs. "Strict" means Must, Should or Regenerate. "Any" means any class except No impact.

## Per item

| id | intake (real decisions) | lane | locate recall strict / any | plan ok | key problem |
|---|---|---|---|---|---|
| 0603fdeab | 3/4; d3 (Pro needed to turn sharing on) missed | 3, right | 7/30 / 27/30 | no | Settings switch, dashboard and list pages, and migration.sql have no task. 12 UI files are Regenerate with no owner. |
| 1c6f5da32 | 3/4 (d1 settled from the request and code); d4 (instance logo in the empty slot) missed | 2, right | 5/13 / 12/13 | partly | branding/data.ts (the gate) and branding/client.tsx are left out. Primary-colour rejection is in G2 but has no AC. |
| a3ec09443 | 4/4 (d1 settled from code, `poll.muted`) | 2, right | 6/18 / 12/18 | no | The new route, page, token signer and utils have no task. Should lists the emails the goal excludes. |
| 24ec40373 | clear, 0 questions, exact | 2, wrong (1) | 1/1 / 1/1 | over-built | 5 tasks for a one-file fix, including landing legal pages and comments-sheet as "Regenerate". |
| 062a2b63e | clear, 1 optional question | 2, right | 1/4 / 2/4 | no | layout.tsx and billing/client.tsx are No impact. Client gating sits in an owner-less Regenerate task. |
| 0bd821298 | clear, 2 questions, one answerable from code | 2, right | 1/4 / 2/4 | partly | Property named `domainChanged`; the repo uses snake_case and the real one is `domain_changed`. AC1 and AC2 are not on the auth.ts task. |

## Findings

| # | sev | step | finding | evidence | suggested general fix |
|---|---|---|---|---|---|
| 1 | high | 3 | Regenerate holds 28 hand-written files and 0 generated ones, all marked "never edit it". | 24ec: comments-sheet.tsx, invite page.tsx. 062a: duplicate-dialog.tsx, poll-admin-menu.tsx, a `.spec.ts`. | Mark a file generated only from a header marker or a generator config, never from a tRPC/import edge. |
| 2 | high | 3 | Strict recall is 0.30. Real files sit in Verify only, which covers 60-85% of the repo, including `.agents/skills/*.md`. That inflates "any" recall. | 0603: 20 changed files Verify only. Verify-only counts: 618, 486, 431. | Promote files that use the changed symbol or route. Leave non-code files out of Verify. Report "any" recall only with the Verify size next to it. |
| 3 | high | 3/4 | New files (routes, pages, migrations, helpers) can never appear, so plans have no task for them. | a3ec: 6 new files. 0603: migration.sql, collaboration-section.tsx, tenant-scope.ts. | Let the goal's Implementation and ACs give new-file tasks in a named directory. Make a schema change add a migration entry. |
| 4 | high | 3 | Must line ranges are empty or cover the whole file. | 0603 and a3ec Must files have `lines: []` (0/50 hunks). Others are 27-246, 140-1701, 348-508. | Fall back to symbol-definition ranges. Flag a range wider than N lines as unlocated. |
| 5 | med | 2 | The auth risk tag fires on rows that say auth is untouched. 062a is missing the payments tag it really has. | 24ec: "auth: no risk tag on the reached section" leads to "names an auth change". The same happens on the 1c6f and 0bd8 rows. | Parse the security row's verdict. A verified "not touched" row must not add a tag. Take tags from the goal's rows as well as from cards. |
| 6 | med | 4 | ACs sit only on the tests task or on owner-less tasks, not on the task that does the work. | 0603: every AC is on tests/quality. 062a: AC2 is on regenerate/ui (owner null). 0bd8: AC1 and AC2 are on tests. | Give each AC to the task whose files its Covers names. Refuse an AC on an owner-less task. |
| 7 | med | 4 | Order gaps. | 0603: backend depends on contract/api but not on contract/data (schema). 24ec: consumers/ui has `depends_on: []`. | A layer waits for every earlier-layer task in the same contract. |
| 8 | med | 4 | Done-checks are whole-package unit runs. Every real PR added a Playwright e2e spec. | The plans' commands are only `test:unit`. The PRs added tests/*.spec.ts. | Put each AC's named test in the done-check, and include the e2e runner when cards list one. |
| 9 | med | 3 | Should is not focused: it includes files the goal excludes, plus unrelated barrels. | a3ec: finalized-participant.tsx. 24ec: landing dpa page. 0bd8: cache/index.ts, rate-limit/index.ts. | Filter out files the goal's "Not in this goal" excludes. Drop re-export barrels unless a symbol is added. |
| 10 | med | 1 | It asked a naming question the code could answer, and the answer it got was wrong. | 0bd8 Q2: existing props are `member_count`, `space_id`, `hide_attribution`. | Look up naming conventions from neighbouring code before asking. |
| 11 | low | 1 | Delegated answers say they apply the recommendation but pick "conservative". | a3ec D4: the question recommended (a) "yes", but the goal recorded "no". | When the owner delegates, record the option that was marked recommended. |
| 12 | low | 1 | Edge decisions are missed, and a contract name was invented. | 0603: d3 Pro gate, name `teamCollaboration` (real: `shared`). 1c6f: d4. | Checklist items: plan gating for a new setting, and what replaces removed UI. A new name stays [open] unless an answer names it. |

---

# v2 re-review (after the fixes to findings 1-12)

Locate, triage and plan were re-run (`res/`) and compared with v1 (`res-v1/`) against the PR diffs. The goals were not re-run, so findings 10-12 are judged from `kit/skills/zi-start/SKILL.md` (commit e0a25ee) alone.

**Your numbers check out.** Strict recall is 32/70 by my count (0.46); you have 32/67, and the 3-file gap is only which config and locale files count. Any-class recall is 58/70 (0.83). Must + Should is 139 entries, up from 53 in v1: 86 more entries for 11 more real files. Of the 8 new files, `unsubscribe/[token]/page.tsx` is listed by its exact path and the migration as the placeholder `<new migration>`. The other 6 are absent. Must-file hunk hits fell from 13/69 to 6/70, and 9 of 17 Must entries have no lines.

| # | status | evidence |
|---|---|---|
| 1 Regenerate | fixed | 0 Regenerate entries on every item; the hand-written files moved to Should or Verify. |
| 2 recall / Verify bloat | partly | Strict recall 0.30 → 0.46. Verify-only is down to 75-534 entries, but still holds Dockerfile, pnpm-lock.yaml, CI and docker-compose files. 8 changed 0603 dashboard or settings files are still Verify only. |
| 3 new files | partly | A route named in the goal (`/unsubscribe/<token>`) and a schema migration now get entries. collaboration-section, tenant-scope, mute-poll-form, `api/unsubscribe` route, notifications/utils and lib/signature are still absent. |
| 4 lines | partly | Ranges wider than 150 lines are now marked "not located" instead of claiming a whole-file hit, but nothing replaces them. Hunk hits fell to 6/70. 24ec's `[86,86]` covers only the declaration line, so it misses the real hunk at line 100. |
| 5 risk tags | partly | 24ec is now lane 1 with no tag, and 062a now carries payments. On 1c6f, 0bd8 and a3ec, the section cards still force auth and payments over rows verified "not touched", and that creates `backend/security` tasks holding an irrelevant lib/auth.ts. |
| 6 AC owner | partly | Fixed on 24ec, 0bd8 and 062a. On a3ec every AC is still on tests/quality. On 0603 all 6 ACs sit on the schema task (data-agent), because their Covers name only the schema field. On 1c6f one AC sits on 4 tasks. |
| 7 order | fixed | 0603 backend now waits for contract/data and data/data; no task depends on a later layer. |
| 8 done-checks | partly | Playwright is now in the commands, but `tests: []` is empty in every task, so no AC has a named test. tests/quality has no e2e run. |
| 9 Should focus | not fixed, worse | Barrels and legal pages are gone. a3ec now lists register.tsx, reset-password.tsx and license-key.tsx, which are auth emails the goal excludes. Median Must+Should is about 3× the real file count, and 4-6× on small changes. |
| 10 naming | fixed in text, not measured | The skill now says to follow neighbouring names, but its example (`member_count`, `space_id`) comes from this eval item. That contaminates any re-run on 0bd8. |
| 11 delegation | fixed in text, not measured | A delegated answer now records the option marked recommended. |
| 12 edge decisions / names | fixed in text, not measured | Adds checklist items for gating and for removed UI. A new name must stay [open], which adds a naming question to feature goals and pushes against the over-asking gate. |

**New problems caused by the fixes**

| # | sev | finding | evidence |
|---|---|---|---|
| N1 | med | The Should budget grows with the number of ACs, not with real fan-out. Each item has a floor of 10, or 5 in lane 1. | 0603 got 33 slots for 11 hits. 062a got 18 for 2 real files. |
| N2 | med | "Named in the goal as evidence" copies the goal's Consumers list, which is the impact dump, into Should. | a3ec: 13 entries, 0 of them changed. 0603: 9. |
| N3 | low | The noisy auth tag now creates whole specialist tasks. | 1c6f and 0603 each get a `backend/security` task with only lib/auth.ts. |

**Can strict recall reach 0.9 from a goal alone?** No, not with a script. There are 38 misses:

- **7 new files.** Nothing in the code points to them, so only a path written into the goal can reach them.
- **5 locale or config files.** About 4 can be reached with a rule: UI text added means `locales/en/*.json` changes.
- **2 landing legal pages.** They come from a decision intake missed.
- **About 24 existing files** (23 left in Verify only, plus branding/client.tsx, which impact never reached). Whether they change depends on choices the implementer made while coding: threading a scope through every reader, or nesting a TierProvider.

Even if every real file inside the impact graph were promoted, the ceiling is about 0.86. In practice v1 measured 0.85 only at 20× list size. The realistic split:

- the script aims for any-class recall of at least 0.95, with a capped Verify list, and strict recall of about 0.6 at no more than 3×;
- the 0.9 strict gate is measured on the list after the agent adds files (`locate --check` keeps every script entry);
- the gate's scope check on the real diff catches the rest.

**Verdicts**

| step | verdict |
|---|---|
| 1 Intake | Ready with recorded limits. Decision recall on the vague items is 10/12, and the new skill text is not measured. |
| 2 Triage | Ready with recorded limits. Lanes are 6/6 right; card-derived tags are still noise on 3 of 6. |
| 3 Locate | Not ready against its own 0.9 gate. The gate should be restated to post-agent recall. |
| 4 Plan | Ready with recorded limits. Order and owners work; named tests are empty, and the 0603, a3ec and 062a plans still lack tasks for real work they inherit from locate. |
